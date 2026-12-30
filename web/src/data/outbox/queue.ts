// The queue of the outbox: where a new edit goes, what is sent next, and what becomes of an edit after that.
import { applyPatch, type Patch } from "../../../../lib/merge.ts";
import { disputed, guardedText, guards, sameDoc, undisputed, writes } from "./guarded";
import { crossOut, noteDown, notesOf, pad, TAB } from "./journal";
import { CHANGED, changed, type Data, type NewOp, type Op, type Rejected } from "./op";
import { locked, PENDING, read, readFirst, REFUSED, tabLock, write } from "./storage";

const put = (key: string, op: Op) => write(key, op);
const drop = (key: string) => write(key, null);
const rand = () => Math.random().toString(36).slice(2, 8);
/** Put an edit at the end of the queue `ops`. */
async function append(op: NewOp, ops: Op[]) {
  const last = ops[ops.length - 1];
  const key = `${pad((last ? parseInt(last.key, 10) : 0) + 1, 12)}-${rand()}`;
  const all: Op = { ...op, key, op: op.op ?? crypto.randomUUID() };
  await put(PENDING + key, all);
  return all;
}
/** An edit with its id from the start, so that the same one is never queued twice. */
const named = (op: NewOp): NewOp => ({ ...op, op: op.op ?? crypto.randomUUID() });
const queuedAlready = (op: NewOp, there: Op[]) => there.some((o) => o.op === op.op);

/** What waits, and what was refused, oldest first. */
export const snapshot = () => locked(read);

/* ---------- where a new edit goes ---------- */
/** The refused new place that an edit belongs to. It is not on the server, so its later edits go along when it is sent
 *  again. (Unless it was made anew since, and that waits.) */
function refusedPlaceOf(op: NewOp, ops: Op[], rejected: Rejected[]) {
  if (op.kind !== "patch" && op.kind !== "delete") return undefined;
  if (ops.some((o) => o.kind === "create" && sameDoc(o, op))) return undefined;
  return rejected.find((r) => r.kind === "create" && sameDoc(r, op));
}
/** What is on screen comes from the edits still waiting, so an edit of a text starts where the last of those did. */
function withStart(op: NewOp, ops: Op[]): NewOp {
  const before = guards(op).flatMap((code) => ops.filter((o) => sameDoc(o, op) && writes(o, code)));
  const last = before[before.length - 1];
  return last && !changed(op) ? { ...op, base: last.base } : op;
}
const isPlain = (o: unknown): o is Data => !!o && typeof o === "object" && !Array.isArray(o);
/** Two waiting patches of one document as one, or null when one patch can't say the same as the two. */
export function join(earlier: Data = {}, later: Data = {}): Data | null {
  if ([earlier, later].some((patch) => "$add" in patch || "$remove" in patch)) return null;
  const both: Data = { ...earlier, ...later };
  if ("extra" in earlier && "extra" in later) {
    if (!isPlain(earlier.extra) || !isPlain(later.extra)) return null;
    both.extra = { ...earlier.extra, ...later.extra };
  }
  if ("tr" in earlier) {
    if (!isPlain(earlier.tr) || ("tr" in later && !isPlain(later.tr))) return null;
    const before = Object.entries(earlier.tr);
    const after = Object.entries((later.tr as Data) || {});
    if (![...before, ...after].every(([, texts]) => isPlain(texts))) return null;
    // a new original text drops the translations written before it
    if (before.some(([, texts]) => Object.keys(texts as Data).some((field) => field in later))) return null;
    const tr: Record<string, Data> = {};
    for (const [code, texts] of [...before, ...after]) tr[code] = { ...tr[code], ...(texts as Data) };
    both.tr = tr;
  }
  return both;
}
/** Repeated patches to the same document become one while they wait: the last one of the queue with this one in it, or
 *  null when they stay two. */
function joined(last: Op | undefined, op: NewOp): Op | null {
  if (!last || last.sent || last.kind !== "patch" || op.kind !== "patch" || !sameDoc(last, op)) return null;
  // Two that are checked for different texts stay two: one version can't be the start of both once an edit before them is saved.
  const [was, now] = [guards(last), guards(op)];
  if (was.length && now.length && was.join() !== now.join()) return null;
  const body = join(last.body, op.body);
  return body && { ...last, body, base: changed(op) ? CHANGED : (last.base ?? op.base) };
}

/* ---------- into the queue ---------- */
/** Put one edit where it belongs: into a refused new place, into the last edit of the queue, or at its end. */
async function insert(op: NewOp) {
  const { ops, rejected } = await read();
  if (queuedAlready(op, [...ops, ...rejected])) return;
  const refused = refusedPlaceOf(op, ops, rejected);
  if (refused) {
    const place = fold(refused, op);
    return place ? put(REFUSED + refused.key, place) : drop(REFUSED + refused.key);
  }
  const edit = withStart(op, ops);
  const both = joined(ops[ops.length - 1], edit);
  if (both) await put(PENDING + both.key, both);
  else await append(edit, ops);
}
/** Queue an edit. */
export const add = (op: NewOp) => {
  const all = named(op);
  const note = noteDown([all]);
  return locked(async () => {
    await insert(all);
    crossOut(note);
  });
};
/** Many new places, or many deletions, in one go: an import, and taking it back. A new place that never left this phone
 *  only leaves the queue again, with its edits; nobody has to hear of it. */
export const addAll = (list: NewOp[]) => {
  const all = list.map(named);
  const note = noteDown(all);
  return locked(async () => {
    await insertAll(all);
    crossOut(note);
  });
};
/** Put new edits into the queue, each only once. Deleting a place the server never got just drops its edits: there is
 *  nothing to tell the server. */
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

/* ---------- what closed tabs left ---------- */
const watched = new Set<string>(); // the locks of open tabs that are waited for
/** At the app's start: queue the edits that were noted but not stored when the app was closed. Those of a tab that is open
 *  now (or still closing) are looked at when it is gone; then `later` is called. */
export async function recover(later = () => {}) {
  const openTabs =
    (await navigator.locks?.query())?.held
      ?.map((held) => held.name!)
      .filter((name) => name.startsWith(tabLock("")) && name !== tabLock(TAB)) || [];
  await queueNotesOf((tab) => tab !== TAB && !openTabs.includes(tabLock(tab)));
  for (const name of openTabs) {
    if (watched.has(name)) continue;
    watched.add(name);
    navigator.locks
      .request(name, () => queueNotesOf((tab) => tabLock(tab) === name)) // it gets the lock when that tab is gone
      .then(later)
      .catch(() => {});
  }
}
/** Queue what these tabs noted, and cross it out. */
const queueNotesOf = (isOne: (tab: string) => boolean) =>
  locked(async () => {
    for (const note of notesOf(isOne)) {
      if ("unwritten" in note) for (const [key, record] of note.unwritten) await write(key, record);
      else for (const op of note.edits) await insert(op);
      crossOut(note.key);
    }
  });

/* ---------- for the sender (send.ts) ---------- */
/** The next edit to send, marked as on its way. */
export const claim = () =>
  locked(async () => {
    const op = await readFirst();
    if (op && !op.sent) await put(PENDING + op.key, { ...op, sent: true });
    return op || null;
  });

/** The server has it. Later edits of the same text started from this one, so from its version. */
export const sent = (key: string, res?: { version?: number; replayed?: boolean; data?: Data | null }) =>
  locked(async () => {
    const { ops } = await read();
    const done = ops.find((o) => o.key === key);
    if (done && res?.version) {
      const isMine = (code: string) => guardedText(done, res.data, code) === guardedText(done, done.body, code);
      for (const later of ops) {
        const texts = later.key > key && sameDoc(later, done) && !changed(later) ? guards(later) : [];
        if (!texts.length || !texts.every((code) => writes(done, code))) continue;
        // Sent before, without an answer: the version is today's, and may hold someone else's text by now.
        // (One that started from a new place has no version yet, so nothing else would tell the server.)
        const isTheirs = res.replayed && !texts.every(isMine);
        if (isTheirs && later.base !== undefined) continue;
        await put(PENDING + later.key, { ...later, base: isTheirs ? CHANGED : res.version });
      }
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
    // Only a text clashes with someone else's. What else the edit changes (the place is done) is sent by itself, in its turn.
    const rest = why.error === "conflict" ? undisputed(op) : null;
    if (rest) {
      const { base: _, sent: __, ...others } = op;
      refused.body = disputed(op);
      await put(`${PENDING}${op.key}-rest`, { ...others, key: `${op.key}-rest`, op: crypto.randomUUID(), body: rest });
    }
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

/* ---------- for the person ---------- */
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
    const refused = rejected.find((r) => r.key === key);
    if (!refused) return;
    const { kind, col, id, at, now, base } = refused;
    await append({ kind, col, id, body: body ?? refused.body, at, who, base: now ?? base }, ops);
    await drop(REFUSED + key);
  });
