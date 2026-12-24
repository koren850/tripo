// The offline outbox: edits waiting to be sent, one IndexedDB record each, and the edits the server refused (kept until
// the person retries or discards them). Each trip has a database, locks and a tab channel of its own, so an edit can never
// be sent to another trip, and signing out (which drops the copy of the trip) keeps them.
// Every read-and-write runs under a Web Lock, so two tabs (or a tab and the installed app) never overwrite each other.
import { entries, set, del, type UseStore } from "idb-keyval";
import { storeOf } from "./idb";
import { applyPatch, touches, type Patch } from "../../../lib/merge.js";

type Data = Record<string, unknown>;
/** One edit that waits to be sent. */
export type Op = {
  key: string;
  kind: "create" | "set" | "patch" | "delete" | "restore";
  col: string;
  id: string;
  body?: Data;
  at: number; // restore: takes back the delete before it; body: the place as this phone had it, only to show it meanwhile
  op: string; // x-op-id: the server does an edit once, however often it is sent
  who?: string; // the id of the person who made it: never sent under someone else's name
  base?: number; // the version its text started from (guarded texts only; 0: there was none yet), or CHANGED
  sent?: boolean; // a request for it has started: later edits no longer merge into it
  name?: string; // of its place, for the list "Not saved": the place may be deleted before this is sent
};
/** error: the server's, or "other_person" (another person is signed in on this device now), or "never_saved" (the place
 *  was never on the server). theirs, now: after a conflict, the text that is there and its version. */
export type Rejected = Op & { status: number; error: string; message?: string; theirs?: Data; now?: number };
/** As the base of an edit: someone else has changed its text since, so it is a conflict. */
export const CHANGED = -1;
const changed = (o: Pick<Op, "base" | "col">) => o.base === CHANGED || (o.base === 0 && o.col !== "trip"); // (0: from an earlier version of the app; a place starts at 1)
type NewOp = Omit<Op, "key" | "op" | "sent"> & { op?: string };

let names = { db: "", lock: "", send: "" };
let store: UseStore;
const open = () => storeOf(names.db, "ops");
/** Before anything else here: which database. Its name also names the locks and the channel. */
export function openBox(db: string) {
  names = { db, lock: `${db}.edit`, send: `${db}.send` };
  store = open();
  navigator.locks?.request(tabLock(TAB), () => new Promise(() => {})).catch(() => {}); // as long as this tab is open
}
const TAB = Math.random().toString(36).slice(2, 8);
const tabLock = (tab: string) => `${names.db}.tab.${tab}`;
const PENDING = "op:";
const REFUSED = "no:";
/** A copy of the records, for when the browser can't read them. */
const mem = new Map<string, Op>();
/** Writes (a record) and deletes (null) that storage refused (private mode, full disk, a dropped connection): kept
 *  here, laid over what is stored, and tried again at every operation. */
const unsaved = new Map<string, Op | null>();
/** A failed connection is not used again (Safari can close one without saying so). */
const failed = () => {
  store = open();
};

/** Write out what is still unsaved, oldest first. */
async function settle() {
  for (const [k, v] of unsaved) {
    try {
      await (v ? set(k, v, store) : del(k, store));
    } catch {
      failed();
      break;
    }
    unsaved.delete(k);
  }
  keepRest();
}
/** What the database still refuses goes to localStorage, so that it outlives the app: always all of `unsaved`, in one record. */
let resting = false;
let safe = true;
function keepRest() {
  if (unsaved.size || resting)
    try {
      unsaved.size ? localStorage.setItem(restKey(), JSON.stringify([...unsaved])) : localStorage.removeItem(restKey());
      resting = !!unsaved.size;
      safe = true;
    } catch {
      safe = false;
    }
  else safe = true;
  sweep();
}
const restKey = () => `${names.db}:0-${TAB}`; // "0-": sorts before the notes of new edits (below)
const overlay = (k: string, v: Op | null) => {
  v ? mem.set(k, v) : mem.delete(k);
};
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
  chains.set(
    name,
    run.catch(() => {}),
  );
  return run;
}
const locked = <T>(fn: () => Promise<T>) => lock(names.lock, fn);
/** One sender at a time, across tabs: edits reach the server in the order they were made. */
export const sending = (fn: () => Promise<void>) => lock(names.send, fn);

async function read() {
  await settle();
  try {
    const all = await entries<string, Op>(store);
    mem.clear();
    for (const [k, v] of all) mem.set(k, v);
  } catch {
    failed();
  }
  for (const [k, v] of unsaved) overlay(k, v);
  const sorted = [...mem].sort(([a], [b]) => (a < b ? -1 : 1));
  const of = (prefix: string) => sorted.filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
  return { ops: of(PENDING), rejected: of(REFUSED) as Rejected[] };
}
/** Keys sort in the order the edits were made. */
const pad = (n: number, len: number) => String(n).padStart(len, "0");
const rand = () => Math.random().toString(36).slice(2, 8);
async function append(op: NewOp, ops: Op[]) {
  const last = ops[ops.length - 1];
  const key = `${pad((last ? parseInt(last.key, 10) : 0) + 1, 12)}-${rand()}`;
  const all: Op = { ...op, key, op: op.op ?? crypto.randomUUID() };
  await put(PENDING + key, all);
  return all;
}

/* ---------- texts two people may both be changing (GUARDED in lib/schema.js): a place's notes and the trip's brief ---------- */
const guarded = (col: string, id: string) =>
  col === "places" ? "notes" : col === "trip" && id === "brief" ? "text" : "";
type Tr = Record<string, Data | null> | null | undefined;
/** The guarded texts an edit is checked for: "" is the original, a language code its translation. */
export function guards(op: Pick<Op, "kind" | "col" | "id" | "body">): string[] {
  const f = guarded(op.col, op.id);
  if (!f || op.kind !== "patch" || !op.body || !touches(op.body as Patch, f)) return [];
  return [
    ...(Object.hasOwn(op.body, f) ? [""] : []),
    ...Object.entries((op.body.tr as Tr) || {})
      .filter(([, v]) => v && Object.hasOwn(v, f))
      .map(([l]) => l),
  ];
}
/** One of these texts in a document. */
export const guardedText = (op: Pick<Op, "col" | "id">, doc: Data | null | undefined, l: string) => {
  const f = guarded(op.col, op.id);
  const v = l ? (doc?.tr as Tr)?.[l]?.[f] : doc?.[f];
  return typeof v === "string" ? v : "";
};
/** Whether `a` writes this text (a new original drops its translations; a new or restored place writes everything). */
const writes = (a: Op, l: string) =>
  a.kind === "create" || a.kind === "restore" || guards(a).some((x) => x === "" || x === l);
const sameDoc = (a: Pick<Op, "col" | "id" | "who">, b: Pick<Op, "col" | "id" | "who">) =>
  a.col === b.col && a.id === b.id && a.who === b.who;

const plain = (o: unknown): o is Data => !!o && typeof o === "object" && !Array.isArray(o);
/** Two waiting patches of one document as one, or null when one patch can't say the same as the two. */
export function join(a: Data = {}, b: Data = {}): Data | null {
  if ([a, b].some((x) => "$add" in x || "$remove" in x)) return null;
  const out: Data = { ...a, ...b };
  if ("extra" in a && "extra" in b) {
    if (!plain(a.extra) || !plain(b.extra)) return null;
    out.extra = { ...a.extra, ...b.extra };
  }
  if ("tr" in a) {
    if (!plain(a.tr) || ("tr" in b && !plain(b.tr))) return null;
    const mine = Object.values(a.tr);
    const theirs = Object.values((b.tr as Data) || {});
    if (![...mine, ...theirs].every(plain)) return null;
    // a new original text drops the translations written before it
    if (mine.some((v) => Object.keys(v as Data).some((f) => f in b))) return null;
    const tr: Record<string, Data> = {};
    for (const [l, v] of [...Object.entries(a.tr), ...Object.entries((b.tr as Data) || {})])
      tr[l] = { ...tr[l], ...(v as Data) };
    out.tr = tr;
  }
  return out;
}

/* ---------- the journal ---------- */
// Writing to the database takes a moment, and an app that is closed in that moment would lose the edit, although the screen
// says that it waits. localStorage writes at once: every new edit is noted there first, and struck out once it is stored.
// Its notes are a tab's own while it is open, which a lock shows: they must not be queued by it and by another tab.
let notes = 0;
const jot = (list: NewOp[]) => {
  const key = `${names.db}:${pad(Date.now(), 15)}-${pad(notes++, 6)}-${TAB}`;
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* full, or not allowed: then only the database has it */
  }
  return key;
};
/** Notes that are not needed any more. While nothing else outlives the app (`safe`), they stay a little longer. */
const struck = new Set<string>();
const sweep = () => {
  if (safe)
    for (const key of struck)
      try {
        localStorage.removeItem(key);
        struck.delete(key);
      } catch {
        /* as above */
      }
};
const strike = (key: string) => {
  struck.add(key);
  sweep();
};
/** With its id from the start, so that the same edit is never queued twice. */
const named = (op: NewOp): NewOp => ({ ...op, op: op.op ?? crypto.randomUUID() });
const queuedAlready = (op: NewOp, there: Op[]) => there.some((o) => o.op === op.op);

/** At the app's start: queue the edits that were noted but not stored when the app was closed. Those of a tab that is open
 *  now (or still closing) are looked at when it is gone; then `later` is called. */
export async function recover(later = () => {}) {
  const held =
    (await navigator.locks?.query())?.held
      ?.map((l) => l.name!)
      .filter((n) => n.startsWith(tabLock("")) && n !== tabLock(TAB)) || [];
  await take((tab) => tab !== TAB && !held.includes(tabLock(tab)));
  for (const n of held)
    if (!watched.has(n)) {
      watched.add(n);
      navigator.locks
        .request(n, () => take((tab) => tabLock(tab) === n))
        .then(later)
        .catch(() => {});
    }
}
const watched = new Set<string>();
const take = (from: (tab: string) => boolean) =>
  locked(async () => {
    let keys: string[] = [];
    try {
      keys = Object.keys(localStorage)
        .filter((k) => k.startsWith(`${names.db}:`) && from(k.slice(k.lastIndexOf("-") + 1)))
        .sort();
    } catch {
      return;
    }
    for (const key of keys) {
      let list = [];
      try {
        list = JSON.parse(localStorage.getItem(key) || "[]");
      } catch {
        /* cut off: nothing to save */
      }
      if (key.startsWith(`${names.db}:0-`)) for (const [k, v] of list as [string, Op | null][]) await write(k, v);
      else for (const op of list as NewOp[]) await insert(op);
      strike(key);
    }
  });

/* ---------- the queue ---------- */
/** What waits, and what was refused, oldest first. */
export const snapshot = () => locked(read);

/** Repeated patches to the same document become one while they wait. */
async function insert(op: NewOp) {
  const { ops, rejected } = await read();
  if (queuedAlready(op, [...ops, ...rejected])) return;
  // A place that was refused is not on the server: its later edits belong to it, and go along when it is sent again.
  const refused =
    op.kind === "patch" || op.kind === "delete"
      ? rejected.find((r) => r.kind === "create" && sameDoc(r, op))
      : undefined;
  if (refused && !ops.some((o) => o.kind === "create" && sameDoc(o, op))) {
    const all = fold(refused, op);
    return all ? put(REFUSED + refused.key, all) : drop(REFUSED + refused.key);
  }
  const before = guards(op).flatMap((l) => ops.filter((o) => sameDoc(o, op) && writes(o, l)));
  // What is on screen comes from the edits still waiting, so this one starts where the last of those did.
  const from = before[before.length - 1];
  if (from && !changed(op)) op = { ...op, base: from.base };
  const last = ops[ops.length - 1];
  // Two that are checked for different texts stay two: one version can't be the start of both once an edit before them is saved.
  const [was, now] = last ? [guards(last), guards(op)] : [[], []];
  const apart = !!was.length && !!now.length && was.join() !== now.join();
  const both =
    last && !last.sent && !apart && op.kind === "patch" && last.kind === "patch" && sameDoc(last, op)
      ? join(last.body, op.body)
      : null;
  if (both)
    await put(PENDING + last.key, { ...last, body: both, base: changed(op) ? CHANGED : (last.base ?? op.base) });
  else await append(op, ops);
}
/** Queue an edit. */
export const add = (op: NewOp) => {
  const all = named(op);
  const note = jot([all]);
  return locked(async () => {
    await insert(all);
    strike(note);
  });
};
/** Many new places, or many deletions, in one go: an import, and taking it back. A new place that never left this phone
 *  only leaves the queue again, with its edits; nobody has to hear of it. */
export const addAll = (list: NewOp[]) => {
  const all = list.map(named);
  const note = jot(all);
  return locked(async () => {
    await insertAll(all);
    strike(note);
  });
};
async function insertAll(list: NewOp[]) {
  const { ops, rejected } = await read();
  for (const op of list) {
    if (queuedAlready(op, ops)) continue;
    const mine = op.kind === "delete" ? ops.filter((o) => sameDoc(o, op)) : [];
    const refused = op.kind === "delete" ? rejected.filter((r) => r.kind === "create" && sameDoc(r, op)) : [];
    if (refused.length || mine.some((o) => o.kind === "create" && !o.sent)) {
      for (const o of mine) await drop(PENDING + o.key);
      for (const r of refused) await drop(REFUSED + r.key);
    } else ops.push(await append(op, ops));
  }
}
/** A refused new place with a later edit of it; null: deleted. */
const fold = <T extends Op>(create: T, op: Pick<Op, "kind" | "body">): T | null =>
  op.kind === "delete" ? null : { ...create, body: applyPatch(create.body, (op.body || {}) as Patch) };

/** The next edit to send, marked as on its way. */
export const claim = () =>
  locked(async () => {
    const op = (await read()).ops[0];
    if (op && !op.sent) await put(PENDING + op.key, { ...op, sent: true });
    return op || null;
  });

/** The server has it. Later edits of the same text started from this one, so from its version. */
export const sent = (key: string, res?: { version?: number; replayed?: boolean; data?: Data | null }) =>
  locked(async () => {
    const { ops } = await read();
    const done = ops.find((o) => o.key === key);
    if (done && res?.version)
      for (const o of ops) {
        const texts = o.key > key && sameDoc(o, done) && !changed(o) ? guards(o) : [];
        if (!texts.length || !texts.every((l) => writes(done, l))) continue;
        // Sent before, without an answer: the version is today's, and may hold someone else's text by now.
        if (res.replayed && !texts.every((l) => guardedText(done, res.data, l) === guardedText(done, done.body, l)))
          continue;
        await put(PENDING + o.key, { ...o, base: res.version });
      }
    await drop(PENDING + key);
  });

/** Answers false when there is nothing to keep: a delete that was refused, and had been taken back anyway. */
export const reject = (op: Op, why: Pick<Rejected, "status" | "error" | "message" | "name" | "theirs" | "now">) =>
  locked(async () => {
    const undo =
      op.kind === "delete" && (await read()).ops.find((o) => o.kind === "restore" && o.key > op.key && sameDoc(o, op));
    if (undo) {
      for (const { key } of [op, undo]) await drop(PENDING + key);
      return false;
    }
    let refused: Rejected | null = { ...op, ...why };
    const along: string[] = [];
    // The edits made to a new place meanwhile are part of it now; sent alone they would be about a place nobody has.
    if (op.kind === "create")
      for (const o of (await read()).ops) {
        if (o.key === op.key || !sameDoc(o, op) || (o.kind !== "patch" && o.kind !== "delete")) continue;
        refused = refused && fold(refused, o);
        along.push(o.key);
      }
    if (refused) await put(REFUSED + op.key, refused);
    for (const key of [op.key, ...along]) await drop(PENDING + key);
    return true;
  });

/** Take back a delete that has not gone out yet. false: a request for it has started, or it is not waiting here. */
export const cancelDelete = (col: string, id: string) =>
  locked(async () => {
    const op = (await read()).ops.filter((o) => o.kind === "delete" && o.col === col && o.id === id).at(-1);
    if (!op || op.sent) return false;
    await drop(PENDING + op.key);
    return true;
  });

/** Throw a refused edit away. */
export const discard = (key: string) => locked(() => drop(REFUSED + key));

/** Queue a refused edit again (at the end), as the person signed in now. After a conflict they have seen the other text.
 *  body: in place of what was refused. */
export const retry = (key: string, who: string | undefined, body?: Data) =>
  locked(async () => {
    const { ops, rejected } = await read();
    const r = rejected.find((x) => x.key === key);
    if (!r) return;
    await append(
      { kind: r.kind, col: r.col, id: r.id, body: body ?? r.body, at: r.at, who, base: r.now ?? r.base },
      ops,
    );
    await drop(REFUSED + key);
  });
