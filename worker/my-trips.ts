// The trips of a device, for the front door (index.ts): the list on the home page, and the trip at a page address. The
// device has a cookie for each of its trips; whether a cookie still works is for the trip's object to say.
import type { Env } from "./index.ts";
import type { Card } from "./trip/object.ts";
import { SLUG, cookieName, parseToken } from "../lib/schema.ts";
import { renewCookie } from "./auth.ts";
import { answer, refuse } from "./http.ts";
import { registryObject, tripObject } from "./router.ts";
import { readCookie } from "./tokens.ts";

/** Trips of one device to look at in one request (the free plan allows 50 calls to other parts). */
const MAX_TRIPS = 40;
/** Cookies of one request that are looked up in the list of trips (a statement takes 100 values). */
const MAX_COOKIES = 100;

/** Whether the request carries something that looks like a key to this trip. Without one there is no need to wake
 *  it. */
export const hasKey = (req: Request, tripId: string) => req.headers.has("Authorization") || hasCookie(req, tripId);
const hasCookie = (req: Request, tripId: string) => parseToken(readCookie(req, cookieName(tripId)))?.tripId === tripId;
/** The trips this device has a cookie for (whether it still works is for each trip to say). */
function cookieTrips(req: Request) {
  const cookies = (req.headers.get("Cookie") || "").split(";");
  const ids = cookies.map((cookie) => /^\s*__Host-tm_([a-z0-9]+)=/.exec(cookie)?.[1]);
  return [...new Set(ids)].filter((id) => id && hasKey(req, id)).slice(0, MAX_COOKIES) as string[];
}

/**
 * What a trip says about itself to this device, with its address and, when it is time, the cookie to send again. null:
 * the cookie doesn't work there.
 * @param slug its address, when it is known
 */
export async function cardOf(req: Request, env: Env, id: string, slug?: string | null) {
  const cookies = req.headers.get("Cookie") || "";
  const card: Card | null = await (tripObject(env, id) as any).card(cookies);
  if (!card) return null;
  const { renew, ...rest } = card;
  const cookie = renew ? renewCookie(req, id) : null;
  if (card.status === "deleted") return { ...rest, slug: null, cookie };
  const current = slug === undefined ? ((await registryObject(env).trip(id))?.slug ?? null) : slug;
  return { ...rest, slug: current, cookie };
}
/**
 * Send the cookies again that are due.
 * @param cards what cardOf() returned
 */
export function withCookies(res: Response, cards: ({ cookie: string | null } | null)[]) {
  for (const card of cards) if (card?.cookie) res.headers.append("Set-Cookie", card.cookie);
  return res;
}

/** GET /api/me/trips: the trips of this device. */
export async function myTrips(req: Request, env: Env) {
  // Anyone can invent cookies, and every trip asked is a request of the daily limit: only those that exist are.
  const mine = cookieTrips(req);
  const slugs: Record<string, string> = mine.length ? await registryObject(env).addresses(mine) : {};
  const ids = mine.filter((id) => Object.hasOwn(slugs, id)).slice(0, MAX_TRIPS);
  // One trip that fails must not hide the others. It is listed as "unavailable", so that the app doesn't take it for a
  // lost sign-in. Without its address: the cookie was not checked.
  const failed = (id: string) => (e: unknown) => {
    console.error(`trip ${id}`, e);
    return { id, status: "unavailable", cookie: null };
  };
  const cards = await Promise.all(ids.map((id) => cardOf(req, env, id, slugs[id]).catch(failed(id))));
  const found = cards.filter((trip) => trip !== null);
  return withCookies(answer({ trips: found.map(({ cookie, ...trip }) => trip) }), found);
}

/**
 * GET /api/at/<slug>: the trip at a page address. Only trips of this device are looked at, so a stranger gets one
 * answer for every address.
 */
export async function tripAt(req: Request, env: Env, slug: string) {
  const isKnown = cookieTrips(req).length > 0;
  const row = isKnown && SLUG.test(slug) ? await registryObject(env).find(slug) : null;
  const trip = row && hasCookie(req, row.id) ? await cardOf(req, env, row.id, row.slug) : null;
  if (!trip) return refuse("not_found");
  if (trip.status === "deleted") return refuse("trip_deleted");
  return withCookies(answer({ id: trip.id, slug: trip.slug, name: trip.name }), [trip]);
}
