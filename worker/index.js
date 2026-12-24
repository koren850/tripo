// The Worker's front door. It only routes, checks cheaply and forwards the request unread (10 ms of CPU on the free
// plan): everything about a trip happens in that trip's object, everything about the host in the Registry.
// Trip pages and code files never come here (wrangler.jsonc: assets). The routes: docs/API.md.
import { SLUG, cookieName, parseToken } from "../lib/schema.js";
import { renewCookie } from "./auth.js";
import { secure } from "./headers.js";
import { homePage } from "./home-page.js";
import { answer, refuse } from "./http.js";
import { bearerOf, readCookie, sameSite } from "./tokens.js";

export { Trip } from "./trip/object.js";
export { Registry } from "./registry.js";

/** What Cloudflare gives the Worker: wrangler.jsonc, and the variables in docs/OPERATIONS.md, "Settings of the Worker".
 *  @typedef {{TRIP: DurableObjectNamespace<import("./trip/object.js").Trip>, REGISTRY: DurableObjectNamespace<import("./registry.js").Registry>, ASSETS: Fetcher, SETUP_SECRET?: string, PHOTO_HOSTS?: string, PUBLIC_HOME?: string}} Env */

const MAX_BODY = 12_000_000; // the largest is a batch of an import, about 4 MB
const MAX_TRIPS = 40; // trips of one device to look at in one request (the free plan allows 50 calls to other parts)

/** The object of a trip. @param {Env} env @param {string} tripId */
const tripOf = (env, tripId) => env.TRIP.get(env.TRIP.idFromName(tripId));
/** The one object that knows all trips. @param {Env} env */
const registry = (env) => env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
const redirect = (path) => new Response(null, { status: 302, headers: { Location: path } });
/** Whether the request carries something that looks like a key to this trip. Without one there is no need to wake it. */
const hasKey = (req, tripId) =>
  req.headers.has("Authorization") || parseToken(readCookie(req, cookieName(tripId)))?.tripId === tripId;

/** The secret after /join/ or /mcp/ in an address. Some apps write ~ as %7E. @param {string} [part] */
const tokenIn = (part) => part?.replace(/%7e/i, "~");

/** The trips this device has a cookie for (whether it still works is for each trip to say). @param {Request} req */
function cookieTrips(req) {
  const cookies = (req.headers.get("Cookie") || "").split(";");
  const ids = cookies.map((cookie) => /^\s*__Host-tm_([a-z0-9]+)=/.exec(cookie)?.[1]);
  return [...new Set(ids)].filter((id) => id && hasKey(req, id)).slice(0, MAX_TRIPS);
}

/** What a trip says about itself to this device, with its address and, when it is time, the cookie to send again. null:
 *  the cookie doesn't work there. @param {Request} req @param {Env} env @param {string} id @param {string | null} [slug] */
async function look(req, env, id, slug) {
  const cookies = req.headers.get("Cookie") || "";
  /** @type {import("./trip/object.js").Card | null} */
  const card = await /** @type {any} */ (tripOf(env, id)).card(cookies);
  if (!card) return null;
  const { renew, ...rest } = card;
  const cookie = renew ? renewCookie(req, id) : null;
  if (card.status === "deleted") return { ...rest, slug: null, cookie };
  const current = slug === undefined ? ((await registry(env).trip(id))?.slug ?? null) : slug;
  return { ...rest, slug: current, cookie };
}
/** Send the cookies again that are due. @param {Response} res @param {({cookie: string | null} | null)[]} looks what look() returned */
function withCookies(res, looks) {
  for (const seen of looks) if (seen?.cookie) res.headers.append("Set-Cookie", seen.cookie);
  return res;
}

/** GET /api/me/trips: the trips of this device. @param {Request} req @param {Env} env */
async function myTrips(req, env) {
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
  const looks = await Promise.all(ids.map((id) => look(req, env, id, slugs[id]).catch(failed(id))));
  const found = looks.filter((trip) => trip !== null);
  return withCookies(answer({ trips: found.map(({ cookie, ...trip }) => trip) }), found);
}

/** GET /api/at/<slug>: the trip at a page address. Only trips of this device are looked at, so a stranger gets one answer
 *  for every address. @param {Request} req @param {Env} env @param {string} slug */
async function tripAt(req, env, slug) {
  const mine = cookieTrips(req);
  const row = mine.length && SLUG.test(slug) ? await registry(env).find(slug) : null;
  const trip = row && mine.includes(row.id) ? await look(req, env, row.id, row.slug) : null;
  if (!trip) return refuse("not_found");
  if (trip.status === "deleted") return refuse("trip_deleted");
  return withCookies(answer({ id: trip.id, slug: trip.slug, name: trip.name }), [trip]);
}

/** Who answers this request. @param {Request} req @param {Env} env @returns {Promise<Response>} */
async function route(req, env) {
  const { pathname: path } = new URL(req.url);
  const isGet = req.method === "GET" || req.method === "HEAD";
  const [, top, second, ...rest] = path.split("/");
  const hasMore = rest.join("") !== "";
  if (Number(req.headers.get("Content-Length") || 0) > MAX_BODY) return refuse("too_large");

  const home = isGet && !second ? await homePage(req, env) : null;
  if (home) return home;
  if (top === "mcp") {
    // a token, never a cookie: other sites can't misuse it
    const bearer = bearerOf(req);
    const token = parseToken(bearer || tokenIn(second));
    return token ? tripOf(env, token.tripId).fetch(req) : refuse("unauthorized");
  }
  // Whatever changes something, and the live socket, must come from this site's own pages.
  const changes = !(isGet || req.method === "OPTIONS");
  if ((changes || req.headers.has("Upgrade")) && !sameSite(req)) return refuse("bad_origin");

  if (top === "join") {
    // a malformed link answers like one that doesn't work: any trip that doesn't exist says so
    const token = second && !hasMore ? parseToken(tokenIn(second)) : null;
    return tripOf(env, token ? token.tripId : "nosuchtrip").fetch(req);
  }
  if (top === "t") {
    const isKnown = second && hasKey(req, second);
    if (hasMore) return isKnown ? tripOf(env, second).fetch(req) : refuse("unauthorized");
    // the trip's fixed address, and where /join sends people
    const trip = isGet && isKnown ? await look(req, env, second) : null;
    const page = trip?.slug && trip.status !== "deleted" ? `/${trip.slug}/` : "/";
    return withCookies(redirect(page), [trip]);
  }
  if (path === "/api/me/trips" && isGet) return myTrips(req, env);
  if (top === "api" && second === "at" && isGet && rest.length === 1) return tripAt(req, env, rest[0]);
  if (top === "api" || path === "/setup") return registry(env).fetch(req);
  return refuse("not_found");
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
