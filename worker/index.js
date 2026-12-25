// The Worker's front door. It only routes, checks cheaply and forwards the request unread (10 ms of CPU on the free
// plan): everything about a trip happens in that trip's object, everything about the host in the Registry. route() says
// who answers; the Worker itself starts at the end of this file.
// Trip pages and code files never come here (wrangler.jsonc: assets). The routes: docs/API.md.
import { parseSiteToken, parseToken } from "../lib/schema.js";
import { secure } from "./headers.js";
import { homePage } from "./home-page.js";
import { refuse } from "./http.js";
import { cardOf, hasKey, myTrips, tripAt, withCookies } from "./my-trips.js";
import { registryObject, tripObject } from "./router.js";
import { bearerOf, sameSite, tokenInPath } from "./tokens.js";

export { Trip } from "./trip/object.js";
export { Registry } from "./registry.js";

/** What Cloudflare gives the Worker: wrangler.jsonc, and the variables in docs/OPERATIONS.md, "Settings of the Worker".
 *  @typedef {{TRIP: DurableObjectNamespace<import("./trip/object.js").Trip>, REGISTRY: DurableObjectNamespace<import("./registry.js").Registry>, ASSETS: Fetcher, SETUP_SECRET?: string, PHOTO_HOSTS?: string, PHOTON_URL?: string, PUBLIC_HOME?: string}} Env */

const MAX_BODY = 12_000_000; // the largest is a batch of an import, about 4 MB

const redirect = (path) => new Response(null, { status: 302, headers: { Location: path } });

/**
 * Who answers this request.
 * @param {Request} req @param {Env} env
 * @returns {Promise<Response>}
 */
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
    const sent = bearerOf(req) || tokenInPath(second);
    if (parseSiteToken(sent)) return registryObject(env).fetch(req); // an assistant of the whole site
    const token = parseToken(sent);
    return token ? tripObject(env, token.tripId).fetch(req) : refuse("unauthorized");
  }
  // Whatever changes something, and the live socket, must come from this site's own pages.
  const changes = !(isGet || req.method === "OPTIONS");
  if ((changes || req.headers.has("Upgrade")) && !sameSite(req)) return refuse("bad_origin");

  if (top === "join") {
    // a malformed link answers like one that doesn't work: any trip that doesn't exist says so
    const token = second && !hasMore ? parseToken(tokenInPath(second)) : null;
    return tripObject(env, token ? token.tripId : "nosuchtrip").fetch(req);
  }
  if (top === "t") {
    const isKnown = second && hasKey(req, second);
    if (hasMore) return isKnown ? tripObject(env, second).fetch(req) : refuse("unauthorized");
    // the trip's fixed address, and where /join sends people
    const trip = isGet && isKnown ? await cardOf(req, env, second) : null;
    const page = trip?.slug && trip.status !== "deleted" ? `/${trip.slug}/` : "/";
    return withCookies(redirect(page), [trip]);
  }
  if (path === "/api/me/trips" && isGet) return myTrips(req, env);
  if (top === "api" && second === "at" && isGet && rest.length === 1) return tripAt(req, env, rest[0]);
  if (top === "api" || path === "/setup") return registryObject(env).fetch(req);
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
