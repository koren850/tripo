// The Worker's front door. It only routes, checks cheaply and forwards the request unread (10 ms of CPU on the free
// plan): everything about a trip happens in that trip's object, everything about the host in the Registry.
// Pages and code files never come here (wrangler.jsonc: assets). The routes: docs/API.md.
import { SLUG, cookieName, fail, parseToken } from "../lib/schema.js";
import { renewCookie } from "./auth.js";
import { secure } from "./headers.js";
import { answer } from "./routes/people.js";
import { readCookie, sameSite } from "./tokens.js";

export { Trip } from "./trip/object.js";
export { Registry } from "./registry.js";

/** What Cloudflare gives the Worker: wrangler.jsonc, and the variables in docs/OPERATIONS.md, "Settings of the Worker".
 *  @typedef {{TRIP: DurableObjectNamespace<import("./trip/object.js").Trip>, REGISTRY: DurableObjectNamespace<import("./registry.js").Registry>, ASSETS: Fetcher, SETUP_SECRET?: string, PHOTO_HOSTS?: string}} Env */

const MAX_BODY = 12_000_000; // the largest is a batch of an import, about 4 MB
const MAX_TRIPS = 40; // trips of one device to look at in one request (the free plan allows 50 calls to other parts)

/** @param {Env} env @param {string} tripId */
const tripOf = (env, tripId) => env.TRIP.get(env.TRIP.idFromName(tripId));
/** @param {Env} env */
const registry = (env) => env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
const no = (error, message) => answer(fail(error, message));
const go = (path) => new Response(null, { status: 302, headers: { Location: path } });
/** Whether the request carries something that looks like a key to this trip. Without one there is no need to wake it. */
const hasKey = (req, tripId) =>
  req.headers.has("Authorization") || parseToken(readCookie(req, cookieName(tripId)))?.tripId === tripId;

/** The trips this device has a cookie for (whether it still works is for each trip to say). @param {Request} req */
function cookieTrips(req) {
  const ids = (req.headers.get("Cookie") || "").split(";").map((c) => /^\s*__Host-tm_([a-z0-9]+)=/.exec(c)?.[1]);
  return [...new Set(ids)].filter((id) => id && hasKey(req, id)).slice(0, MAX_TRIPS);
}

/** What a trip says about itself to this device, with its address and, when it is time, the cookie to send again. null:
 *  the cookie doesn't work there. @param {Request} req @param {Env} env @param {string} id @param {string | null} [slug] */
async function look(req, env, id, slug) {
  /** @type {import("./trip/object.js").Card | null} */ const card = await /** @type {any} */ (tripOf(env, id)).card(
    req.headers.get("Cookie") || "",
  );
  if (!card) return null;
  const { renew, ...rest } = card;
  const gone = card.status === "deleted";
  return {
    ...rest,
    slug: gone ? null : slug === undefined ? ((await registry(env).trip(id))?.slug ?? null) : slug,
    cookie: renew ? renewCookie(req, id) : null,
  };
}
/** @param {Response} res @param {({cookie: string | null} | null)[]} found */
function withCookies(res, found) {
  for (const f of found) if (f?.cookie) res.headers.append("Set-Cookie", f.cookie);
  return res;
}

/** @param {Request} req @param {Env} env @returns {Promise<Response>} */
async function route(req, env) {
  const { pathname: path } = new URL(req.url);
  const get = req.method === "GET" || req.method === "HEAD";
  const [, top, second, ...rest] = path.split("/");
  if (Number(req.headers.get("Content-Length") || 0) > MAX_BODY) return no("too_large");

  if (top === "mcp") {
    // a token, never a cookie: other sites can't misuse it
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") || "")?.[1] || second?.replace(/%7e/i, "~");
    const t = parseToken(token);
    return t ? tripOf(env, t.tripId).fetch(req) : no("unauthorized");
  }
  // Whatever changes something, and the live socket, must come from this site's own pages.
  if ((!(get || req.method === "OPTIONS") || req.headers.has("Upgrade")) && !sameSite(req)) return no("bad_origin");

  if (top === "join") {
    // a malformed link answers like one that doesn't work: any trip that doesn't exist says so
    const t = second && !rest.join("") ? parseToken(second.replace(/%7e/i, "~")) : null; // some apps write ~ as %7E
    return tripOf(env, t ? t.tripId : "nosuchtrip").fetch(req);
  }
  if (top === "t") {
    const known = second && hasKey(req, second);
    if (known && rest.join("")) return tripOf(env, second).fetch(req);
    if (rest.join("")) return no("unauthorized");
    // the trip's fixed address, and where /join sends people
    const at = get && known ? await look(req, env, second) : null;
    return withCookies(go(at?.slug && at.status !== "deleted" ? `/${at.slug}/` : "/"), [at]);
  }
  if (path === "/api/me/trips" && get) {
    // Anyone can invent cookies, and every trip asked is a request of the daily limit: only those that exist are.
    const mine = cookieTrips(req);
    const slugs = mine.length ? await registry(env).addresses(mine) : {};
    const ids = mine.filter((id) => Object.hasOwn(slugs, id));
    // One trip that fails must not hide the others. It is listed as "unavailable", so that the app doesn't take it for a
    // lost sign-in. Without its address: the cookie was not checked.
    const failed = (id) => (e) => {
      console.error(`trip ${id}`, e);
      return { id, status: "unavailable", cookie: null };
    };
    const found = (await Promise.all(ids.map((id) => look(req, env, id, slugs[id]).catch(failed(id))))).filter(
      (t) => t !== null,
    );
    return withCookies(answer({ trips: found.map(({ cookie, ...t }) => t) }), found);
  }
  if (top === "api" && second === "at" && get && rest.length === 1) {
    // Only trips of this device are looked at, so a stranger gets one answer for every address.
    const mine = cookieTrips(req);
    const row = mine.length && SLUG.test(rest[0]) ? await registry(env).find(rest[0]) : null;
    const at = row && mine.includes(row.id) ? await look(req, env, row.id, row.slug) : null;
    if (!at) return no("not_found");
    return at.status === "deleted"
      ? no("trip_deleted")
      : withCookies(answer({ id: at.id, slug: at.slug, name: at.name }), [at]);
  }
  if (top === "api" || path === "/setup") return registry(env).fetch(req);
  return no("not_found");
}

export default {
  /** @param {Request} req @param {Env} env */
  async fetch(req, env) {
    try {
      return secure(await route(req, env));
    } catch (e) {
      // An object that is overloaded, restarting or over a daily limit. The app keeps the edit and tries again.
      console.error(e);
      return secure(Response.json({ error: "unavailable" }, { status: 503, headers: { "Retry-After": "5" } }));
    }
  },
};
