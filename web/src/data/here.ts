// Which trip this page shows. The page address holds its readable name (/lisbon-2027/); everything else goes by its id:
// the API, the saved copy, the waiting edits, the photos and this phone's settings. So many trips can share one site, and
// a new address loses nothing.
import { SLUG } from "../../../lib/schema.js";
import { reloadWouldLoseWork } from "../lib/editing";

/** The open trip (set once, before the app starts). */
export const HERE = { id: "", slug: "" };
/** A path of this trip's API. */
export const api = (path: string) => `/t/${HERE.id}/api/${path}`;

/* What this trip keeps in the browser, by name. The Not saved list and the waiting edits have a database of their own, so
   that signing out (which drops the copy of the trip) keeps them. */
export const copyDb = (id = HERE.id) => `tm-${id}`;
/** The database of edits that wait or were refused (outbox.ts). */
export const editsDb = (id = HERE.id) => `tm-edits-${id}`;
/** The cache of the trip's photos. (web/sw.template.js uses the same name.) */
export const photoCache = (id = HERE.id) => `tm-media-${id}`;
/** The cache of the map saved for offline use (web/src/map/offline.ts). */
export const mapCache = (id = HERE.id) => `tm-map-${id}`;
/** The trip's files on this phone go: its photos and the saved map. */
export const dropFiles = (id = HERE.id) =>
  Promise.all([photoCache(id), mapCache(id)].map((name) => caches.delete(name))).catch(() => {});

/** Small settings of this trip on this phone (localStorage tm.<id>.<key>). */
export const local = {
  get: (k: string) => {
    try {
      return localStorage.getItem(`tm.${HERE.id}.${k}`);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(`tm.${HERE.id}.${k}`, v);
    } catch {}
  },
};

/* The last sign-in that was ended here by the person: the trip's other tabs then don't say that somebody removed them. (Not
   one of the trip's settings, which go at once.) */
const LEFT = "tm.left";
export const noteLeaving = (session: string | null) => {
  try {
    if (session) localStorage.setItem(LEFT, session);
    else localStorage.removeItem(LEFT);
  } catch {}
};
export const leftHere = (session: string | null) => {
  try {
    return !!session && localStorage.getItem(LEFT) === session;
  } catch {
    return false;
  }
};

/* The name of the trip that was signed out of a moment ago: the home page, where the person comes next, says it once. */
const LEFT_TRIP = "tm.leftTrip";
export const noteLeftTrip = (name: string) => {
  if (!name) return;
  try {
    sessionStorage.setItem(LEFT_TRIP, name);
  } catch {}
};
export const takeLeftTrip = () => {
  try {
    const name = sessionStorage.getItem(LEFT_TRIP);
    sessionStorage.removeItem(LEFT_TRIP);
    return name;
  } catch {
    return null;
  }
};

/* ---------- the trips this phone knows: their addresses, for a start without a connection ---------- */
// old: earlier addresses. They keep leading to the trip, also offline, until another trip takes them.
// out: the server doesn't list it for this device any more, so the home page doesn't show it before it has asked.
type Known = Record<string, { slug: string; name?: string; old?: string[]; out?: boolean }>;
const KNOWN = "tm.trips";
/** The trips this phone knows, by id. */
export function known(): Known {
  try {
    const trips = JSON.parse(localStorage.getItem(KNOWN) || "{}");
    return trips && typeof trips === "object" ? trips : {};
  } catch {
    return {};
  }
}
const saveKnown = (trips: Known) => {
  try {
    localStorage.setItem(KNOWN, JSON.stringify(trips));
  } catch {}
};
/** An address leads to one trip: another that had it before loses it. */
export function remember(id: string, slug: string, name?: string) {
  const trips = known();
  const was = trips[id];
  if (was?.slug === slug && !was.out && (!name || was.name === name)) return;
  const others = (slugs: string[]) => slugs.filter((x) => x && x !== slug);
  for (const [other, trip] of Object.entries(trips))
    if (other !== id)
      trips[other] = { ...trip, slug: trip.slug === slug ? "" : trip.slug, old: trip.old && others(trip.old) };
  trips[id] = {
    slug,
    name: name || was?.name,
    old: others([...new Set([...(was?.old || []), was?.slug || ""])]).slice(-5),
  };
  saveKnown(trips);
}
/** These are the trips the server lists for this device: the others that it knows are marked. */
export function markOut(listed: string[]) {
  const trips = known();
  const others = Object.keys(trips).filter((id) => !trips[id].out && !listed.includes(id));
  if (!others.length) return;
  for (const id of others) trips[id].out = true;
  saveKnown(trips);
}

/** Remove what a trip keeps on this phone besides its two databases: name, address, settings, photos and map. */
export async function forget(id = HERE.id) {
  const trips = known();
  delete trips[id];
  saveKnown(trips);
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`tm.${id}.`)) localStorage.removeItem(key);
  } catch {}
  if ("caches" in globalThis) await dropFiles(id);
}

/* ---------- from the address to the trip ---------- */
type At = { id: string; slug: string; name?: string };
/** Which trip has this address, as the server says to this device. "not_found": no trip, or none this device may open.
 *  "offline": no answer, or not from our server (a hotel's sign-in page). */
async function ask(slug: string): Promise<At | "not_found" | "trip_deleted" | "offline"> {
  try {
    const r = await fetch(`/api/at/${slug}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const j = await r.json();
    if (r.ok && j.id && j.slug) return j;
    return j.error === "not_found" || j.error === "trip_deleted" ? j.error : "offline";
  } catch {
    return "offline";
  }
}
/** status "unavailable": it can't answer now (then there is nothing but the id). */
export type MyTrip = {
  id: string;
  slug: string | null;
  name?: string;
  status: string;
  city?: string;
  start?: string;
  end?: string;
  color?: string;
  preset?: string;
  local?: Record<string, { title?: string; city?: string }>;
  role?: string;
  person?: string;
  visiting?: boolean; // the host looks at it, and isn't one of its people
};
/** Whether the host only looks at the trip on screen, as this device noted it (noteVisit in ui/home/api.ts). */
export function isVisitHere(): boolean {
  try {
    return !!JSON.parse(local.get("card") || "{}").visiting;
  } catch {
    return false;
  }
}
/** The trips this device is signed in to; null without a connection. */
export async function myTrips(): Promise<MyTrip[] | null> {
  try {
    const r = await fetch("/api/me/trips", {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const { trips } = await r.json();
    return r.ok && Array.isArray(trips) ? trips : null;
  } catch {
    return null;
  }
}

/** Keep the address bar on the trip's current address (and the rest of the address as it is). */
export function show(slug: string) {
  HERE.slug = slug;
  const rest = location.pathname.split("/").slice(2).join("/");
  const want = `/${slug}/${rest}`;
  if (location.pathname !== want) history.replaceState(history.state, "", want + location.search + location.hash);
}

/** Open the trip of the page's address. "home": the address names none. A trip this phone knows opens at once, also
 *  offline; the server's answer is awaited only for an address that is new here. */
export async function findTrip(): Promise<"open" | "home" | "not_found" | "trip_deleted" | "offline"> {
  const slug = (location.pathname.split("/")[1] || "").toLowerCase();
  if (!slug) return "home";
  if (!SLUG.test(slug)) return "not_found";
  let at: At;
  const mine = Object.entries(known());
  const [id, trip] =
    mine.find(([, { slug: now }]) => now === slug) || mine.find(([, { old }]) => old?.includes(slug)) || [];
  if (id && trip) {
    at = { id, slug: trip.slug || slug };
    checkAddress(at, slug);
  } else {
    const found = await ask(slug);
    if (typeof found === "string") return found;
    at = found;
    remember(at.id, at.slug, at.name);
  }
  HERE.id = at.id;
  show(at.slug);
  return "open";
}
/** A trip opened from memory, by this address: it may have changed since, or belong to another trip now. */
async function checkAddress(open: At, slug: string) {
  let now = await ask(slug);
  if (now === "not_found") {
    // the address went to a trip this device can't open (or it is signed out: sync.ts finds that)
    const mine = (await myTrips())?.find((trip) => trip.id === open.id);
    if (!mine?.slug) return;
    now = { id: mine.id, slug: mine.slug, name: mine.name };
  }
  if (typeof now === "string") return;
  remember(now.id, now.slug, now.name);
  if (now.id === open.id) show(now.slug);
  else if (!reloadWouldLoseWork()) location.reload(); // not while something is being typed: next time then
}
