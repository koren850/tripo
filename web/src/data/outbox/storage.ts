// Where the outbox is stored: a database of its own, and the locks that let one tab at a time use it. A write that the
// database refuses is not lost: it is remembered here, kept in the journal, and tried again.
import { del, entries, promisifyRequest, set, type UseStore } from "idb-keyval";
import { storeOf } from "../idb";
import { keepUnwritten, openJournal, TAB } from "./journal";
import type { Op, Rejected } from "./op";

let names = { db: "", lock: "", send: "" };
let store: UseStore;
const open = () => storeOf(names.db, "ops");
/** Before anything else here: which database. Its name also names the locks and the channel. */
export function openBox(db: string) {
  names = { db, lock: `${db}.edit`, send: `${db}.send` };
  store = open();
  openJournal(db);
  navigator.locks?.request(tabLock(TAB), () => new Promise(() => {})).catch(() => {}); // as long as this tab is open
}

/* ---------- locks ---------- */
/** The lock that a tab holds while it is open. */
export const tabLock = (tab: string) => `${names.db}.tab.${tab}`;
// Without Web Locks (an insecure address, a very old browser): one at a time within this tab.
const chains = new Map<string, Promise<unknown>>();
/** Run fn while nobody else holds the lock of this name. */
function lock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(name, fn) as Promise<T>;
  const run = (chains.get(name) || Promise.resolve()).then(fn, fn);
  chains.set(
    name,
    run.catch(() => {}),
  );
  return run;
}
/** One reader and writer at a time, across tabs. */
export const locked = <T>(fn: () => Promise<T>) => lock(names.lock, fn);
/** One sender at a time, across tabs: edits reach the server in the order they were made. */
export const sending = <T>(fn: () => Promise<T>) => lock(names.send, fn);

/* ---------- records ---------- */
/** The keys of the records begin with what they are: an edit that waits, or a refused one. */
export const PENDING = "op:";
/** See PENDING. */
export const REFUSED = "no:";
/** A copy of the records, for when the browser can't read them. */
const records = new Map<string, Op>();
/** Writes (a record) and deletes (null) that storage refused (private mode, full disk, a dropped connection): kept
 *  here, laid over what is stored, and tried again at every operation. */
const unwritten = new Map<string, Op | null>();
/** A failed connection is not used again (Safari can close one without saying so). */
const openAgain = () => {
  store = open();
};
/** Write out what is still unwritten, oldest first. */
async function writeOut() {
  for (const [key, record] of unwritten) {
    try {
      await (record ? set(key, record, store) : del(key, store));
    } catch {
      openAgain();
      break;
    }
    unwritten.delete(key);
  }
  keepUnwritten(unwritten);
}
const inCopy = (key: string, record: Op | null) => {
  if (record) records.set(key, record);
  else records.delete(key);
};
/** Write a record, or delete it (null). */
export async function write(key: string, record: Op | null) {
  inCopy(key, record);
  unwritten.delete(key); // to the end: a refused edit is written before it leaves the queue
  unwritten.set(key, record);
  await writeOut();
}

/** The oldest edit that waits. Without reading all of them: a long queue is asked for it after every edit. */
export async function readFirst(): Promise<Op | undefined> {
  await writeOut();
  if (!unwritten.size)
    try {
      const all = IDBKeyRange.bound(PENDING, `${PENDING}\uffff`);
      const [first] = await store("readonly", (s) => promisifyRequest<Op[]>(s.getAll(all, 1)));
      return first;
    } catch {
      openAgain();
    }
  return (await read()).ops[0];
}
/** Everything here, oldest first: what waits, and what was refused. */
export async function read() {
  await writeOut();
  try {
    const all = await entries<string, Op>(store);
    records.clear();
    for (const [key, record] of all) records.set(key, record);
  } catch {
    openAgain();
  }
  for (const [key, record] of unwritten) inCopy(key, record);
  const sorted = [...records].sort(([a], [b]) => (a < b ? -1 : 1));
  const of = (prefix: string) => sorted.filter(([key]) => key.startsWith(prefix)).map(([, record]) => record);
  return { ops: of(PENDING), rejected: of(REFUSED) as Rejected[] };
}
