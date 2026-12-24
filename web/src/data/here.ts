// Which trip this page shows. The page address holds its readable name (/lisbon-2027/); everything else goes by its id:
// the API, the saved copy, the waiting edits, the photos and this phone's settings. So many trips can share one site, and
// a new address loses nothing.
import { del, entries, get, set, type UseStore } from "idb-keyval";
import { SLUG } from "../../../lib/schema.js";
import { editing } from "../lib/editing";
import { storeOf } from "./idb";

/** The open trip (set once, before the app starts). */
export const HERE = { id: "", slug: "" };
/** A path of this trip's API. */
export const api = (path: string) => `/t/${HERE.id}/api/${path}`;

/* What this trip keeps in the browser, by name. The Not saved list and the waiting edits have a database of their own, so
   that signing out (which drops the copy of the trip) keeps them. */
export const copyDb = (id = HERE.id) => `tm-${id}`;
/** The database of edits that wait or were refused (outbox.ts). */
export const editsDb = (id = HERE.id) => `tm-edits-${id}`;
export const photoCache = (id = HERE.id) => `tm-media-${id}`; // web/sw.template.js uses the same name
/** The trip's files on this phone: its photos, and the map saved for offline use (web/src/map/offline.ts). */
export const dropFiles = (id = HERE.id) =>
  Promise.all([photoCache(id), `tm-map-${id}`].map((name) => caches.delete(name))).catch(() => {});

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

/* ---------- the trips this phone knows: their addresses, for a start without a connection ---------- */
// old: earlier addresses. They keep leading to the trip, also offline, until another trip takes them.
type Known = Record<string, { slug: string; name?: string; old?: string[] }>;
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
  if (was?.slug === slug && (!name || was.name === name)) return;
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

/* A deleted trip can be brought back for 30 days, and edits that wait here are nowhere else. So they stay that long, and a
   week more, since this phone may hear of it late. Which trips those are, and since when: a small database of its own. */
const KEEP_EDITS = 37 * 86_400_000;
let store: UseStore | undefined;
const goneTrips = () => (store ??= storeOf("tm-gone", "trips"));
/** Whether this phone has such notes: most never do, and asking must not make the database. */
const anyGone = async () => (await indexedDB.databases()).some((d) => d.name === "tm-gone");
/** Whether anything waits in this trip's edits database (which is not made by asking). When that can't be read, also not
 *  within 5 seconds (a tab with an older version of the app may hold on to it while it is being deleted): yes. */
const editsWait = (id: string) =>
  new Promise<boolean>((yes) => {
    setTimeout(() => yes(true), 5000);
    const q = indexedDB.open(editsDb(id));
    let none = false;
    q.onupgradeneeded = () => {
      none = true;
      q.transaction!.abort();
    };
    q.onerror = () => yes(!none);
    q.onsuccess = () => {
      const db = q.result;
      const end = (r: boolean) => {
        db.close();
        yes(r);
      };
      if (!db.objectStoreNames.contains("ops")) return end(false);
      const n = db.transaction("ops").objectStore("ops").count();
      n.onsuccess = () => end(n.result > 0);
      n.onerror = () => end(true);
    };
  });
/** The notes of a trip's edits in localStorage (outbox.ts). */
const isNoteOf = (id: string) => (key: string) => key.startsWith(`${editsDb(id)}:`);
const dropNotes = (id: string) => {
  try {
    for (const key of Object.keys(localStorage).filter(isNoteOf(id))) localStorage.removeItem(key);
  } catch {}
};
/** The deleted trips whose copy is not all gone yet. ids: the new list. */
function wiping(ids?: string[]): string[] {
  try {
    if (ids) localStorage.setItem("tm.wiping", JSON.stringify(ids));
    return JSON.parse(localStorage.getItem("tm.wiping") || "[]");
  } catch {
    return [];
  }
}
/** The server says that this trip was deleted: everything goes but edits that wait.
 *  Tabs that have its databases open let go of them (idb.ts). One that doesn't, with an older version of the app, keeps them
 *  until it closes, and until then nobody can open them. So don't make anyone wait for this. */
export async function wipeDeleted(id: string) {
  wiping([...wiping().filter((x) => x !== id), id]); // the app may be closed before the end: the next start goes on (dropOldEdits)
  await forget(id);
  try {
    const drop = (name: string) =>
      new Promise((yes) => {
        indexedDB.deleteDatabase(name).onsuccess = yes;
      });
    const copy = drop(copyDb(id));
    const done = () => wiping(wiping().filter((x) => x !== id));
    const waits = Object.keys(localStorage).some(isNoteOf(id)) || (await editsWait(id));
    if (!waits) {
      Promise.all([copy, drop(editsDb(id))]).then(done);
      return;
    }
    if (!(await get(id, goneTrips()))) await set(id, Date.now(), goneTrips());
    copy.then(done);
  } catch {}
}
/** It is open here again. */
export const notGone = async (id: string) => {
  if (wiping().includes(id)) wiping(wiping().filter((x) => x !== id));
  try {
    if (await anyGone()) await del(id, goneTrips());
  } catch {}
};
/** At the app's start: what is left of a deleted trip because the app was closed, and the edits of trips that can't come back any more. */
export async function dropOldEdits(now = Date.now()) {
  for (const id of wiping()) if (!known()[id]) await wipeDeleted(id); // (known: it was brought back, and opened here again)
  if (!(await anyGone())) return;
  for (const [id, since] of await entries<string, number>(goneTrips())) {
    if (now - since < KEEP_EDITS) continue;
    indexedDB.deleteDatabase(editsDb(id));
    await del(id, goneTrips());
    dropNotes(id);
  }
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
};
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
  else if (!editing()) location.reload(); // not while something is being typed: next time then
}
