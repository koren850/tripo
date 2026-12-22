// The Worker's front door. It only routes, checks cheaply and forwards the request unread (10 ms of CPU on the free
// plan): everything about a trip happens in that trip's object, everything about the host in the Registry.
// Pages and code files never come here (wrangler.jsonc: assets). Contract: docs/CONTRACTS.md, "HTTP API".
import { SLUG, cookieName, fail, parseToken } from "../lib/schema.js";
import { secure } from "./headers.js";
import { answer } from "./routes/people.js";
import { readCookie, sameSite } from "./tokens.js";

export { Trip } from "./trip/object.js";
export { Registry } from "./registry.js";

/** @typedef {{TRIP: DurableObjectNamespace<import("./trip/object.js").Trip>, REGISTRY: DurableObjectNamespace<import("./registry.js").Registry>, ASSETS: Fetcher, SETUP_SECRET?: string}} Env */

const MAX_BODY = 12_000_000;  // the largest is a batch of an import, about 4 MB
const MAX_TRIPS = 40;         // trips of one device to look at in one request (the free plan allows 50 calls)

/** @param {Env} env @param {string} tripId */
const tripOf = (env, tripId) => env.TRIP.get(env.TRIP.idFromName(tripId));
/** @param {Env} env */
const registry = (env) => env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
const no = (error, message) => answer(fail(error, message));
const go = (path) => new Response(null, { status: 302, headers: { Location: path } });
/** Whether the request carries something that looks like a key to this trip. Without one there is no need to wake it. */
const hasKey = (req, tripId) => req.headers.has("Authorization") || parseToken(readCookie(req, cookieName(tripId)))?.tripId === tripId;

/** The trips this device has a cookie for (whether it still works is for each trip to say). @param {Request} req */
function cookieTrips(req) {
  const ids = (req.headers.get("Cookie") || "").split(";").map((c) => /^\s*__Host-tm_([a-z0-9]+)=/.exec(c)?.[1]);
  return [...new Set(ids)].filter((id) => id && hasKey(req, id)).slice(0, MAX_TRIPS);
}

/** @param {Request} req @param {Env} env @returns {Promise<Response>} */
async function route(req, env) {
  const { pathname: path } = new URL(req.url), get = req.method === "GET" || req.method === "HEAD";
  const [, top, second, ...rest] = path.split("/");
  if (Number(req.headers.get("Content-Length") || 0) > MAX_BODY) return no("too_large");

  if (top === "mcp") { // a token, never a cookie: other sites can't misuse it
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") || "")?.[1] || second;
    const t = parseToken(token);
    return t ? tripOf(env, t.tripId).fetch(req) : no("unauthorized");
  }
  // Whatever changes something, and the live socket, must come from this site's own pages.
  if ((!(get || req.method === "OPTIONS") || req.headers.has("Upgrade")) && !sameSite(req)) return no("bad_origin");

  if (top === "join") { // a malformed link answers like one that doesn't work: any trip that doesn't exist says so
    const t = second && !rest.join("") ? parseToken(second) : null;
    return tripOf(env, t ? t.tripId : "nosuchtrip").fetch(req);
  }
  if (top === "t") {
    const known = second && hasKey(req, second);
    if (!rest.join("")) { // the trip's old kind of address, and where /join sends people
      const me = get && known ? await tripOf(env, second).card(req.headers.get("Cookie") || "") : null;
      const at = me && me.status !== "deleted" ? await registry(env).trip(second) : null;
      return go(at ? `/${at.slug}/` : "/");
    }
    return known ? tripOf(env, second).fetch(req) : no("unauthorized");
  }
  if (path === "/api/me/trips" && get) {
    const trips = await Promise.all(cookieTrips(req).map(async (id) => {
      const card = await tripOf(env, id).card(req.headers.get("Cookie") || "");
      return card && { ...card, slug: card.status === "deleted" ? null : (await registry(env).trip(id))?.slug ?? null };
    }));
    return answer({ trips: trips.filter(Boolean) });
  }
  if (top === "api" && second === "at" && get && rest.length === 1) {
    // Only trips of this device are looked at, so a stranger gets one answer for every address.
    const mine = cookieTrips(req), at = mine.length && SLUG.test(rest[0]) ? await registry(env).find(rest[0]) : null;
    const card = at && mine.includes(at.id) ? await tripOf(env, at.id).card(req.headers.get("Cookie") || "") : null;
    if (!card) return no("not_found");
    return card.status === "deleted" ? no("trip_deleted") : answer({ id: at.id, slug: at.slug, name: card.name });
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
