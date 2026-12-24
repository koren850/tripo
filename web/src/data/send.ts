// Sending: the edits that wait in outbox.ts go to the server, oldest first and one at a time. flush() starts it, whenever
// something may have changed: a new edit, a connection, who is signed in. send() decides about each edit: it was saved,
// it was refused (then it moves to the "Not saved" list), or it stays and is tried again later.
import { t, tk } from "../i18n";
import type { Entry } from "./calls";
import type { Data, Doc } from "./copy";
import { api, editsDb } from "./here";
import { docOf, memory } from "./memory";
import * as box from "./outbox";
import type { Op } from "./outbox";
import { publishSoon } from "./publish";
import { useApp } from "./store";
import { apply, endsTrip, persist, persistDoc, pull, sureWhoAmI } from "./sync";

/* ---------- the outbox on screen, and other tabs ---------- */
// Other tabs share the outbox: tell them when it changes. An answer goes to them first ({doc}): when the edit leaves the
// outbox it leaves their screens too, and without the answer they would show the text from before it.
let tabs: BroadcastChannel | null = null;
async function reloadOutbox() {
  const { ops, rejected } = await box.snapshot();
  if (memory.over) return;
  memory.waiting = [...ops, ...memory.adding];
  useApp.setState({ pending: memory.waiting.length, rejected });
  publishSoon();
}
/** The outbox was changed here: show it, in the other tabs too. */
export const boxChanged = () => {
  tabs?.postMessage(1);
  return reloadOutbox();
};
/** Take over what a closed tab left: at the start, and of the tabs open now when they close. */
const recoverBox = () =>
  box
    .recover(() => {
      boxChanged()
        .then(flush)
        .catch(() => {});
    })
    .catch(() => {});
/** At the start, before anything else here. */
export function openOutbox() {
  box.openBox(editsDb());
  if (!("BroadcastChannel" in window)) return;
  tabs = new BroadcastChannel(editsDb());
  tabs.onmessage = ({ data }) => {
    if (data?.doc && !memory.over && apply(data.doc)) persist();
    if (data?.opened) recoverBox();
    reloadOutbox()
      .then(flush)
      .catch(() => {});
  };
}
/** At the start: the edits that wait since last time, and those that closed tabs left. */
export const readOutbox = () =>
  recoverBox().then(() => {
    tabs?.postMessage({ opened: true });
    return reloadOutbox();
  });

/* ---------- refused edits ---------- */
/** The name of an edit's place on this phone, if it has one. */
export function nameOf(op: Pick<Op, "col" | "id" | "body">): string | undefined {
  const name = op.body?.name ?? docOf(op.col, op.id)?.data?.name;
  return typeof name === "string" ? name : undefined;
}
/** Move a refused edit to the "Not saved" list, with the place's name, which a place that was deleted meanwhile doesn't have any more. */
function refuse(op: Op, why: { status: number; error: string; message?: string; theirs?: Data; now?: number }) {
  return box.reject(op, { ...why, name: nameOf(op) ?? op.name });
}
/** What the person is told at once, by the error of the refusal. */
const WHY: Record<string, string> = {
  not_found: tk("That place was deleted on another phone, so your change wasn’t saved."),
  read_only: tk("You can only view this map, so your change wasn’t saved."),
  archived: tk("This trip is archived, so nothing can be changed."),
  conflict: tk("Someone else changed the same text. Yours is under “not saved”."),
};
/** The error a refusal is kept under: the server's, or what this phone knows better. */
function errorOf(op: Op, status: number, answer: Answer): string {
  // A place this phone never got from the server was not deleted by anyone: it was never saved.
  if (status === 404 && !docOf(op.col, op.id)) return "never_saved";
  if (status === 403 && useApp.getState().status === "archived") return "archived";
  return String(answer.error);
}
/** What the server has in the places where this edit has its text. */
function theirText(op: Op, data: Data | null): Data {
  const field = op.col === "places" ? "notes" : "text";
  const out: Data = {};
  const tr: Data = {};
  for (const code of box.guards(op))
    if (code) tr[code] = { [field]: box.guardedText(op, data, code) };
    else out[field] = box.guardedText(op, data, code);
  return { ...out, tr };
}

/* ---------- one edit ---------- */
/** The document as the server has it now. */
type Current = { data: Data | null; version: number; seq: number };
/** The body of an answer: what was saved, or an error and what is there instead. */
type Answer = Partial<Current> & {
  ok?: boolean;
  replayed?: boolean;
  error?: unknown;
  message?: unknown;
  current?: Current;
};

/** What takes this place's delete back: the number of its history row. "back": it isn't deleted (any more). "never": the
 *  history has nothing of it. null: no answer yet. */
async function deletedBy(op: Op): Promise<number | "back" | "never" | null> {
  const response = await fetch(api(`activity?doc=${encodeURIComponent(op.id)}&imports=1&limit=20`), {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const rows = await response.json().catch(() => null);
  if (memory.over || (await endsTrip(response, rows)) || !response.ok || !Array.isArray(rows)) return null;
  const last = (rows as Entry[]).find((row) => row.col === op.col);
  if (!last) return "never";
  return last.action === "delete" ? last.id : "back";
}
/** A delete that can't be taken back, or doesn't have to be: the edit is done with. */
async function nothingToRestore(op: Op, why: "back" | "never") {
  if (why === "never") {
    await refuse(op, { status: 404, error: "never_saved" });
    useApp.getState().toast(t("A change couldn’t be saved."));
    return;
  }
  await pull();
  const now = docOf(op.col, op.id);
  await persistDoc(op.col, op.id);
  await box.sent(op.key, now && { version: now.version, data: now.data, replayed: true });
}

const METHOD = { create: "PUT", set: "PUT", patch: "PATCH", delete: "DELETE", restore: "POST" };
function request(op: Op, body: Data | undefined): Promise<Response> {
  return fetch(api(op.kind === "restore" ? "restore" : `doc/${op.col}/${encodeURIComponent(op.id)}`), {
    method: METHOD[op.kind],
    credentials: "same-origin",
    headers: {
      "x-op-id": op.op,
      ...(body ? { "content-type": "application/json" } : {}),
      ...(op.kind === "create" ? { "if-none-match": "*" } : {}),
      ...(op.base === undefined ? {} : { "x-base-version": String(Math.max(op.base, 0)) }),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000), // a stuck request would hold back every edit behind it
  });
}

/** Whether this is our API's answer to the edit. It isn't when the server is busy, nor from a captive portal, a proxy or a
 *  firewall's page: then keep the edit and try again later. */
function isAnswer({ ok, status }: Response, answer: Answer | null): answer is Answer {
  if (ok) return !!answer?.ok;
  if (!answer?.error) return false;
  if (status === 401 || status === 410 || status === 429) return false;
  // A full trip (507) is an answer: waiting would hold back the edits behind it, deletes among them.
  return status < 500 || answer.error === "quota";
}

/** Whether this phone thinks that the person may edit now. */
function mayEdit() {
  const { role, status } = useApp.getState();
  return role !== "viewer" && status === "active";
}
/** A catch-up. false: it didn't work. */
const caughtUp = () =>
  pull().then(
    () => true,
    () => false,
  );
/** One that is asked for only now: one that is on its way already may be from before the change. */
async function caughtUpAnew() {
  await memory.pulling?.catch(() => {});
  return caughtUp();
}
/** The first catch-up after the whole trip was replaced. false: it didn't work. */
async function copyIsBack() {
  while (!memory.over && !memory.epoch) if (!(await caughtUp())) return false;
  return true;
}

/** What the answer says the document is now: into memory, the copy and the other tabs. */
function keepCurrent(op: Op, now: Partial<Current> | undefined) {
  if (!now?.seq || now.data === undefined) return;
  const { version, seq, data } = now as Current;
  const doc: Doc = { col: op.col, id: op.id, version, seq, deleted: !data, data };
  apply(doc);
  persist();
  tabs?.postMessage({ doc });
}

let doubted = ""; // the edit whose refusal was not believed yet
/** Send one waiting edit. false: try again later (or the end). After every wait the trip may be over: then nothing of it
 *  may be written any more. */
async function send(op: Op): Promise<boolean> {
  let response: Response;
  try {
    let body = op.body;
    if (op.kind === "restore") {
      const entry = await deletedBy(op);
      if (entry === null) return false;
      if (entry === "back" || entry === "never") {
        await nothingToRestore(op, entry);
        return true;
      }
      body = { entry };
    }
    response = await request(op, body);
  } catch {
    return false; // offline or flaky: keep it queued
  }
  const answer: Answer | null = await response.json().catch(() => null);
  if (memory.over || (await endsTrip(response, answer))) return false;
  if (!isAnswer(response, answer)) return false;
  const { ok, status } = response;

  // "Not found" is the place, or the whole trip: a catch-up tells which (and brings the deletion of the place).
  if (status === 404) {
    if (!(await caughtUp())) return false;
    if (memory.over) return false;
  }
  if (status === 403) {
    // Refused, though this phone thought it was allowed: something changed since it last heard, so ask. (Not when it is
    // known: every waiting edit would ask again.)
    if (mayEdit() && !useApp.getState().importing && !(await caughtUpAnew())) return false;
    // A passkey that has to be used first, or an import, is no reason to refuse the edit: then it waits.
    if (memory.over || held()) return false;
    // And when it is allowed by now, the refusal may be from the moment before: it is believed only the second time.
    if (mayEdit() && doubted !== op.op) {
      doubted = op.op;
      return false;
    }
  }

  const now = ok ? answer : answer.current;
  keepCurrent(op, now);
  // While the whole trip is on its way again, there is no copy to save the edit in: first that, else the edit is sent once more.
  if (ok && !(await copyIsBack())) return false;
  if (memory.over) return false;
  if (ok) {
    await persistDoc(op.col, op.id);
    await box.sent(op.key, answer);
    return true;
  }
  const error = errorOf(op, status, answer);
  const kept = await refuse(op, {
    status,
    error,
    message: typeof answer.message === "string" ? answer.message : undefined,
    ...(error === "conflict" && now ? { theirs: theirText(op, now.data ?? null), now: now.version } : {}),
  });
  if (kept || status === 404)
    useApp.getState().toast(t(Object.hasOwn(WHY, error) ? WHY[error] : tk("A change couldn’t be saved.")));
  return true;
}

/* ---------- all that wait ---------- */
/** An owner who still has to use their passkey is a viewer until then: their waiting edits would all be refused. (An
 *  editor who was offered to become an owner also has `passkey`, and goes on editing.) */
const waitsForPasskey = () => {
  const { role, passkey } = useApp.getState();
  return role === "viewer" && !!passkey;
};
/** Edits wait here for more than a connection: for the passkey, or for the end of an import. whoAmI() in sync.ts sends
 *  them after it. */
const held = () => waitsForPasskey() || useApp.getState().importing;

/** Sends one after the other until nothing is left or something has to wait. Answers whether to try again soon. */
async function sendWaiting(): Promise<boolean> {
  while (!memory.over && !held()) {
    const op = await box.claim();
    if (!op) return false;
    if (op.who && (!(await sureWhoAmI()) || held())) return false;
    if (memory.over) return false; // signed out during these waits: it stays for the next sign-in
    if (op.who && op.who !== useApp.getState().meId) await refuse(op, { status: 0, error: "other_person" });
    else if (!(await send(op))) return true;
    await boxChanged();
  }
  return false;
}

const FIRST_WAIT = 1000;
let retryWait = FIRST_WAIT; // how long after a failure the next try comes: longer each time
let retryTimer: number | undefined;
let flushing = false;
let flushAgain = false;
/** Send what waits. */
export async function flush() {
  if (flushing) {
    flushAgain = true; // the running one may already be past the last edit: look again after it
    return;
  }
  if (memory.over || !navigator.onLine) return;
  flushing = true;
  let retry = false;
  try {
    await box.sending(async () => {
      retry = await sendWaiting();
    });
    if (!retry) retryWait = FIRST_WAIT;
  } catch {
    retry = true;
  } finally {
    flushing = false;
    if (flushAgain) {
      flushAgain = false;
      flush();
    } else if (retry && !memory.over) {
      clearTimeout(retryTimer);
      retryTimer = window.setTimeout(flush, retryWait);
      retryWait = Math.min(retryWait * 2, 30_000);
    }
  }
}
/** The connection is back: after a failure try again soon, not after the long wait of before. */
export const forgetSendFailures = () => {
  retryWait = FIRST_WAIT;
};
/** The trip is over here: no further try. */
export const stopSending = () => clearTimeout(retryTimer);
