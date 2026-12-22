// The offline outbox: edits waiting to be sent, one IndexedDB record each, and the edits the server refused (kept until
// the person retries or discards them). Its own database, so signing out (which drops the copy of the trip) keeps them.
// Every read-and-write runs under a Web Lock, so two tabs (or a tab and the installed app) never overwrite each other.
import { createStore, entries, set, del } from "idb-keyval";

export type Op = {
  key: string; kind: "patch" | "set" | "delete"; col: string; id: string; body?: Record<string, unknown>; at: number;
  who?: string;   // who was signed in when it was made: never sent under someone else's name
  sent?: boolean; // a request for it has started: later edits no longer merge into it
};
/** error: the server's, or "other_person" (another person is signed in on this device now). */
export type Rejected = Op & { status: number; error: string; message?: string; name?: string };

const open = () => createStore("trip-map-outbox", "ops");
let store = open();
const PENDING = "op:", REFUSED = "no:";
/** A copy of the records, for when the browser can't read them. */
const mem = new Map<string, Op>();
/** Writes (a record) and deletes (null) that storage refused (private mode, full disk, a dropped connection): kept
 *  here, laid over what is stored, and tried again at every operation. */
const unsaved = new Map<string, Op | null>();
/** A failed connection is not used again (Safari can close one without saying so). */
const failed = () => { store = open(); };

/** Write out what is still unsaved, oldest first. */
async function settle() {
  for (const [k, v] of unsaved) {
    try { await (v ? set(k, v, store) : del(k, store)); } catch { failed(); return; }
    unsaved.delete(k);
  }
}
const overlay = (k: string, v: Op | null) => { v ? mem.set(k, v) : mem.delete(k); };
async function write(k: string, v: Op | null) {
  overlay(k, v);
  unsaved.delete(k); // to the end: a refused edit is written before it leaves the queue
  unsaved.set(k, v);
  await settle();
}
const put = (k: string, v: Op) => write(k, v);
const drop = (k: string) => write(k, null);

// Without Web Locks (an insecure address, a very old browser): one at a time within this tab.
const chains = new Map<string, Promise<unknown>>();
function lock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(name, fn) as Promise<T>;
  const run = (chains.get(name) || Promise.resolve()).then(fn, fn);
  chains.set(name, run.catch(() => {}));
  return run;
}
const locked = <T>(fn: () => Promise<T>) => lock("tm-outbox", fn);
/** One sender at a time, across tabs: edits reach the server in the order they were made. */
export const sending = (fn: () => Promise<void>) => lock("tm-send", fn);

async function read() {
  await settle();
  try {
    const all = await entries<string, Op>(store);
    mem.clear();
    for (const [k, v] of all) mem.set(k, v);
  } catch { failed(); }
  for (const [k, v] of unsaved) overlay(k, v);
  const sorted = [...mem].sort(([a], [b]) => (a < b ? -1 : 1));
  const of = (prefix: string) => sorted.filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
  return { ops: of(PENDING), rejected: of(REFUSED) as Rejected[] };
}
/** Keys sort in the order the edits were made. */
const pad = (n: number, len: number) => String(n).padStart(len, "0");
const rand = () => Math.random().toString(36).slice(2, 8);
async function append(op: Omit<Op, "key" | "sent">, ops: Op[]) {
  const last = ops[ops.length - 1];
  const key = `${pad((last ? parseInt(last.key, 10) : 0) + 1, 12)}-${rand()}`;
  await put(PENDING + key, { ...op, key });
}

export const snapshot = () => locked(read);

/** Queue an edit. Repeated patches to the same doc become one while they wait. `merge` joins the two bodies. */
export const add = (op: Omit<Op, "key" | "sent">, merge: (a: Op["body"], b: Op["body"]) => Op["body"]) => locked(async () => {
  const { ops } = await read();
  const last = ops[ops.length - 1];
  if (last && !last.sent && op.kind === "patch" && last.kind === "patch" && last.col === op.col && last.id === op.id && last.who === op.who)
    await put(PENDING + last.key, { ...last, body: merge(last.body, op.body) });
  else await append(op, ops);
});

/** The next edit to send, marked as on its way. */
export const claim = () => locked(async () => {
  const op = (await read()).ops[0];
  if (op && !op.sent) await put(PENDING + op.key, { ...op, sent: true });
  return op || null;
});

export const sent = (key: string) => locked(() => drop(PENDING + key));

export const reject = (op: Op, why: Pick<Rejected, "status" | "error" | "message" | "name">) => locked(async () => {
  await put(REFUSED + op.key, { ...op, ...why } as Rejected);
  await drop(PENDING + op.key);
});

export const discard = (key: string) => locked(() => drop(REFUSED + key));

/** Queue a refused edit again (at the end), as the person signed in now. */
export const retry = (key: string, who: string | undefined) => locked(async () => {
  const { ops, rejected } = await read();
  const r = rejected.find((x) => x.key === key);
  if (!r) return;
  await append({ kind: r.kind, col: r.col, id: r.id, body: r.body, at: r.at, who }, ops);
  await drop(REFUSED + key);
});

/** The queue of earlier versions (one array): each edit becomes a record, ahead of newer ones. Running it twice (two
 *  tabs) writes the same records. */
export const adopt = (old: Op[]) => locked(async () => {
  await read();
  const keys = old.map((o, i) => `${pad(0, 12)}-${pad(i, 6)}-${o.key}`);
  for (const [i, o] of old.entries()) await put(PENDING + keys[i], { ...o, key: keys[i] });
  return !keys.some((k) => unsaved.has(PENDING + k)); // false: not all stored, keep the old array
});
