// Taking a deleted trip off this phone. It can be brought back for 30 days, and edits that wait here are nowhere else. So
// they stay that long, and a week more, since this phone may hear of it late. Which trips those are, and since when: a small
// database of its own.
import { del, entries, get, set, type UseStore } from "idb-keyval";
import { copyDb, editsDb, forget, known } from "./here";
import { storeOf } from "./idb";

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
const WIPING = "tm.wiping";
/** The deleted trips whose copy is not all gone yet. */
function beingWiped(): string[] {
  try {
    return JSON.parse(localStorage.getItem(WIPING) || "[]");
  } catch {
    return [];
  }
}
/** Add a trip to them, or take it off. */
function noteWiping(id: string, still: boolean) {
  const others = beingWiped().filter((other) => other !== id);
  try {
    localStorage.setItem(WIPING, JSON.stringify(still ? [...others, id] : others));
  } catch {}
}
/** The server says that this trip was deleted: everything goes but edits that wait.
 *  Tabs that have its databases open let go of them (idb.ts). One that doesn't, with an older version of the app, keeps them
 *  until it closes, and until then nobody can open them. So don't make anyone wait for this. */
export async function wipeDeleted(id: string) {
  noteWiping(id, true); // the app may be closed before the end: the next start goes on (dropOldEdits)
  await forget(id);
  try {
    const drop = (name: string) =>
      new Promise((yes) => {
        indexedDB.deleteDatabase(name).onsuccess = yes;
      });
    const copy = drop(copyDb(id));
    const done = () => noteWiping(id, false);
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
  if (beingWiped().includes(id)) noteWiping(id, false);
  try {
    if (await anyGone()) await del(id, goneTrips());
  } catch {}
};
/** At the app's start: what is left of a deleted trip because the app was closed, and the edits of trips that can't come back any more. */
export async function dropOldEdits(now = Date.now()) {
  for (const id of beingWiped()) if (!known()[id]) await wipeDeleted(id); // (known: it was brought back, and opened here again)
  if (!(await anyGone())) return;
  for (const [id, since] of await entries<string, number>(goneTrips())) {
    if (now - since < KEEP_EDITS) continue;
    indexedDB.deleteDatabase(editsDb(id));
    await del(id, goneTrips());
    dropNotes(id);
  }
}
