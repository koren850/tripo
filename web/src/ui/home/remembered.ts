// What this device remembers of the last visit to the home page, so that the right screen is there at once and not after
// two answers of the server: whether the site's host is signed in here, and the list of the site's trips they saw. (The
// trips of the device itself are in tm.trips and their cards: data/here.ts, tripsHere in api.ts.) It is only a hint for
// what to draw first. What anyone may see or do, the server decides, and its answer replaces this.
import { copyDb, forget, HERE, known } from "../../data/here";
import type { SiteTrip } from "./api";
import { tripToOpen } from "./when";

const KEY = "tm.home";
/** trips: the host's list of all trips, once it has come. */
type Remembered = { host: boolean; trips?: SiteTrip[] };

const keep = (what: Remembered) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(what));
  } catch {}
};
/** Not known any more: the next visit asks before it draws anything. (static/setup.js does the same.) */
const drop = () => {
  try {
    localStorage.removeItem(KEY);
  } catch {}
};

/** Whoever wants to know in this tab that the host is out (whenHostLeaves). */
const leaving = new Set<() => void>();
/** The host is out: what they only looked at goes from this device too. (Edits not sent yet have a database of their own.) */
function hostIsOut() {
  const was = localHost();
  keep({ host: false });
  for (const id of Object.keys(known()).filter(isVisit)) {
    forget(id).catch(() => {});
    try {
      indexedDB.deleteDatabase(copyDb(id));
    } catch {}
  }
  if (was) for (const left of leaving) left(); // (once: asking the server again then says the same)
}
/** Whether the host was signed in here, as it is written down. */
function localHost() {
  try {
    return !!JSON.parse(localStorage.getItem(KEY) || "null")?.host;
  } catch {
    return false;
  }
}

/** The page came from the server with the words for strangers (worker/home-page.ts): then this browser has no sign-in of
 *  this site at all. True until the app's first render takes their place. */
export const isStranger = () => !!document.getElementById("before-app");

/** null: nothing is known. */
export function recall(): Remembered | null {
  if (isStranger()) hostIsOut(); // whatever was here is over
  try {
    const was = JSON.parse(localStorage.getItem(KEY) || "null");
    if (typeof was?.host !== "boolean") return null;
    return { host: was.host, ...(was.host && Array.isArray(was.trips) ? { trips: was.trips } : {}) };
  } catch {
    return null;
  }
}

/** Every answer about the host goes through here (call in ui/people/api.ts), so that no way out is forgotten: when the
 *  host's session has ended, nothing of the site's trips stays on this device. */
export function heardOfHost(method: string, path: string, ok: boolean, answer: any) {
  const isHosts = /^\/api\/(host|trips)(\/|$)/.test(path);
  if (!ok) {
    if (isHosts && answer?.error === "unauthorized") hostIsOut();
  } else if (method === "DELETE" && path === "/api/host") hostIsOut();
  else if (method === "GET" && path === "/api/host") {
    if (answer.passkey)
      drop(); // signed in half: what is shown then isn't the list
    else keep({ ...recall(), host: true });
  } else if (method === "GET" && path === "/api/trips") {
    // (an answer from before the sign-out must not bring them back)
    if (!recall()?.host || !Array.isArray(answer.trips)) return;
    const shown = (answer.trips as SiteTrip[]).map((trip) => {
      const { id, slug, name, status, deleted_at, city, start, end, color, preset, local } = trip;
      return { id, slug, name, status, deleted_at, city, start, end, color, preset, local };
    });
    keep({ host: true, trips: shown });
  } else if (method === "POST" && path === "/api/passkey" && answer.host) drop(); // the host now: ask what there is
}

/** Calls back when the host is signed out, here or in another tab of this browser. Returns how to stop that. */
export function whenHostLeaves(left: () => void) {
  const heard = (e: StorageEvent) => {
    if (e.key === KEY && !recall()?.host) left();
  };
  addEventListener("storage", heard);
  leaving.add(left);
  return () => {
    removeEventListener("storage", heard);
    leaving.delete(left);
  };
}

/** What this device noted of a trip at the last visit to the home page (CARD in api.ts). null: nothing yet. */
function cardOf(id: string): { visiting?: boolean; start?: string; end?: string; status?: string } | null {
  try {
    const card = JSON.parse(localStorage.getItem(`tm.${id}.card`) || "null");
    return card && typeof card === "object" ? card : null;
  } catch {
    return null;
  }
}
/** The host only looked at this trip here: it is not one of their own (noteVisit in api.ts). */
const isVisit = (id: string) => !!cardOf(id)?.visiting;
/** The person's own trips on this device, with their days as they were noted. */
const mine = () =>
  Object.entries(known())
    .filter(([id, trip]) => trip.slug && !trip.out && !isVisit(id))
    .map(([id, trip]) => ({ id, slug: trip.slug, card: cardOf(id) }));
/** Whether the list on the home page has something to show on this device besides the trip that is open. */
export const hasTrips = () => mine().some((trip) => trip.id !== HERE.id) || !!recall()?.host;
/** Whether the days of all these trips are known: else the home page asks before it chooses or sorts. */
export const knowsDays = () => mine().every((trip) => trip.card);
/** For someone who isn't the host, "/" may be a trip itself (tripToOpen in when.ts): its address, or null.
 *  "/#trips" is always the list. */
export function onlyTrip(): string | null {
  if (location.pathname !== "/" || location.hash || isStranger() || recall()?.host !== false || !knowsDays())
    return null;
  return tripToOpen(mine().map(({ slug, card }) => ({ ...card, slug })))?.slug ?? null;
}
