// The journal of the outbox: what has to outlive the app and is not in the database (yet), in localStorage.
//
// Writing to the database takes a moment, and an app that is closed in that moment would lose the edit, although the screen
// says that it waits. localStorage writes at once: every new edit is noted there first, and crossed out once it is stored.
// What the database refuses to write is kept here too, for as long as it does.
// The notes are a tab's own while it is open, which a lock shows (storage.ts): they must not be queued by it and by another
// tab. What a closed tab left is queued by recover() in queue.ts.
import type { NewOp, Op } from "./op";

/** This tab. Its name stands at the end of its notes, and in the lock that shows that it is open. */
export const TAB = Math.random().toString(36).slice(2, 8);
/** A number of so many digits, so that keys sort in the order the edits were made. */
export const pad = (n: number, digits: number) => String(n).padStart(digits, "0");

let db = ""; // the name of the outbox's database: every key here begins with it
/** Before anything else here. */
export const openJournal = (name: string) => {
  db = name;
};

/* ---------- what the database refuses ---------- */
const UNWRITTEN = "0-"; // sorts before the notes of new edits
/** Records by their key; null: to be deleted. */
type Unwritten = [string, Op | null][];
let hasUnwritten = false; // whether localStorage has such records of this tab
let allIsKept = true; // everything here outlives the app: it is in the database or in localStorage
/** Whether closing the app now would lose nothing. (The person is told when it would: `unkept` in store.ts.) */
export const isKept = () => allIsKept;
/** Keep what the database still refuses: always all of it, in one record. */
export function keepUnwritten(unwritten: ReadonlyMap<string, Op | null>) {
  allIsKept = true;
  if (unwritten.size || hasUnwritten) {
    const key = `${db}:${UNWRITTEN}${TAB}`;
    try {
      if (unwritten.size) localStorage.setItem(key, JSON.stringify([...unwritten]));
      else localStorage.removeItem(key);
      hasUnwritten = !!unwritten.size;
    } catch {
      allIsKept = false;
    }
  }
  removeCrossedOut();
}

/* ---------- new edits ---------- */
let notesMade = 0;
/** Note new edits. Answers the note's key, to cross it out once they are stored. */
export function noteDown(edits: NewOp[]): string {
  const key = `${db}:${pad(Date.now(), 15)}-${pad(notesMade++, 6)}-${TAB}`;
  try {
    localStorage.setItem(key, JSON.stringify(edits));
  } catch {
    /* full, or not allowed: then only the database has it */
  }
  return key;
}
/** Notes that are not needed any more. While something here would not outlive the app without them, they stay a little longer. */
const crossedOut = new Set<string>();
/** Remove them now, if everything here is safely stored. */
function removeCrossedOut() {
  if (!allIsKept) return;
  for (const key of crossedOut)
    try {
      localStorage.removeItem(key);
      crossedOut.delete(key);
    } catch {
      /* as above */
    }
}
/** The edits of this note are stored. */
export function crossOut(key: string) {
  crossedOut.add(key);
  removeCrossedOut();
}

/* ---------- what other tabs left ---------- */
/** A note: new edits, or records that the database refused. */
export type Note = { key: string } & ({ edits: NewOp[] } | { unwritten: Unwritten });
/** One note as it was left. Unreadable: an empty one. */
function read(key: string): Note {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    /* cut off: nothing to save */
  }
  return key.startsWith(`${db}:${UNWRITTEN}`) ? { key, unwritten: list } : { key, edits: list };
}
/** The notes of these tabs, oldest first. Each is read when it is its turn. */
export function* notesOf(isOne: (tab: string) => boolean): Generator<Note> {
  let keys: string[] = [];
  try {
    keys = Object.keys(localStorage)
      .filter((key) => key.startsWith(`${db}:`) && isOne(key.slice(key.lastIndexOf("-") + 1)))
      .sort();
  } catch {
    return;
  }
  for (const key of keys) yield read(key);
}
