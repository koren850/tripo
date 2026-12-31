// Sending: the edits that wait in outbox.ts go to the server, oldest first and one at a time. flush() starts it, whenever
// something may have changed: a new edit, a connection, who is signed in. send() decides about each edit: it was saved,
// it was refused (then it moves to the "Not saved" list), or it stays and is tried again later.
import { t, tk } from "../i18n";
import type { Entry } from "./calls";
import type { Data, Doc } from "./copy";
import { endsTrip } from "./end";
import { holdDraft } from "../lib/editing";
import { api, editsDb } from "./here";
import { docOf, memory } from "./memory";
import * as box from "./outbox";
import type { Op } from "./outbox";
import { publishSoon } from "./publish";
import { useApp } from "./store";
import { apply, persist, persistDoc, pull, refresh, sureWhoAmI } from "./sync";

/* ---------- the outbox on screen, and other tabs ---------- */
// Other tabs share the outbox: tell them when it changes. An answer goes to them first ({doc}): when the edit leaves the
// outbox it leaves their screens too, and without the answer they would show the text from before it.
let tabs: BroadcastChannel | null = null;
let release: (() => void) | null = null;
/** Edits that this phone could not store are only in this page: it must not be loaded again, or closed without a warning. */
function holdPage(yes: boolean) {
  if (yes) release ??= holdDraft();
  else {
    release?.();
    release = null;
  }
}
const warn = (e: BeforeUnloadEvent) => {
  if (!release || memory.over) return;
  e.preventDefault();
  e.returnValue = ""; // (older browsers)
};
async function reloadOutbox() {
  const { ops, rejected } = await box.snapshot();
  if (memory.over) return;
  memory.waiting = [...ops, ...memory.adding];
  const unkept = !box.isKept() && memory.waiting.length > 0;
  holdPage(unkept);
  useApp.setState({ pending: memory.waiting.length, unkept, rejected });
  publishSoon();
}
/** The outbox was changed here: show it, in the other tabs too. */
export const boxChanged = () => {
  tabs?.postMessage(1);
  return reloadOutbox();
};
/** Tell the other tabs what a document is now. */
const tellTabs = (doc: Doc | null) => {
  if (doc) tabs?.postMessage({ doc, epoch: memory.epoch });
};
/** Another tab has a document from the server. If the two don't know the same life of the trip (`epoch`), it was replaced and
 *  this tab may be the one that hasn't heard: what it has must not go over the newer copy on this phone. */
function takeFromTab({ doc, epoch }: { doc: Doc; epoch?: string }) {
  const isBehind = !!memory.epoch && epoch !== memory.epoch;
  if (isBehind) memory.epoch = "";
  if (apply(doc)) persist();
  if (isBehind) refresh();
}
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
  addEventListener("beforeunload", warn);
  if (!("BroadcastChannel" in window)) return;
  tabs = new BroadcastChannel(editsDb());
  tabs.onmessage = ({ data }) => {
    if (data?.doc && !memory.over) takeFromTab(data);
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
export function placeNameOf(op: Pick<Op, "col" | "id" | "body">): string | undefined {
  const name = op.body?.name ?? docOf(op.col, op.id)?.data?.name;
  return typeof name === "string" ? name : undefined;
}
/** Move a refused edit to the "Not saved" list, with the place's name, which a place that was deleted meanwhile doesn't have any more. */
function refuse(op: Op, why: { status: number; error: string; message?: string; theirs?: Data; now?: number }) {
  return box.reject(op, { ...why, name: placeNameOf(op) ?? op.name });
}
/** What the person is told at once, by the error of the refusal. */
const WHY: Record<string, string> = {
  not_found: tk("That place was deleted on another phone, so your change wasn’t saved."),
  read_only: tk("You can only view this map, so your change wasn’t saved."),
  archived: tk("This trip is archived, so nothing can be changed."),
  conflict: tk("The same text was changed meanwhile. Yours is under “not saved”."),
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
/** done: it was saved or refused, and has left the queue. later: it stays, and is tried again (or the trip is over here). */
type Outcome = "done" | "later";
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
    return;
  }
  await pull();
  const now = docOf(op.col, op.id);
  await persistDoc(op.col, op.id);
  tellTabs(now ?? null);
  await box.sent(op.key, now && { version: now.version, data: now.data, replayed: true });
}
/** What to send for an edit; or how it ended, when there is nothing to send. */
async function bodyOf(op: Op): Promise<Data | undefined | Outcome> {
  if (op.kind !== "restore") return op.body;
  const entry = await deletedBy(op);
  if (entry === null) return "later";
  if (typeof entry === "number") return { entry };
  await nothingToRestore(op, entry);
  return "done";
}

const METHOD = { create: "PUT", set: "PUT", patch: "PATCH", delete: "DELETE", restore: "POST" };
/** Send one edit. Its id lets the server count it once, however often it is sent; the base version lets it notice that
 *  someone else changed the same text. */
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
export function isAnswer({ ok, status }: Response, answer: Answer | null): answer is Answer {
  if (ok) return !!answer?.ok;
  if (!answer?.error) return false;
  if (status === 401 || status === 410 || status === 429) return false;
  // A full trip (507) is an answer: waiting would hold back the edits behind it, deletes among them.
  return status < 500 || answer.error === "quota";
}

/** What the answer says the document is now: into memory, the copy and the other tabs. */
function keepCurrent(op: Op, now: Partial<Current> | undefined): Doc | null {
  if (!now?.seq || now.data === undefined) return null;
  const { version, seq, data } = now as Current;
  const doc: Doc = { col: op.col, id: op.id, version, seq, deleted: !data, data };
  apply(doc);
  persist();
  tellTabs(doc);
  return doc;
}

/** Whether this phone thinks that the person may edit now. */
function expectsToBeAllowed() {
  const { role, status } = useApp.getState();
  return role !== "viewer" && status === "active";
}
let doubted = ""; // the edit whose refusal was not believed yet
/** Whether a refusal is to be believed. If not, the edit stays and is sent again. */
async function refusalStands(op: Op, status: number): Promise<boolean> {
  if (status !== 404 && status !== 403) return true;
  try {
    if (status === 404)
      await pull(); // the place is not there, or the whole trip: this tells which (and brings the deletion of the place)
    else if (expectsToBeAllowed() && !useApp.getState().importing) {
      // Refused, though this phone thought it was allowed: something changed since it last heard, so ask (not a catch-up
      // that is on its way already, which may be from before the change; and not when it is known: every waiting edit
      // would ask again).
      await memory.pulling?.catch(() => {});
      await pull();
    }
  } catch {
    return false;
  }
  if (memory.over) return false;
  if (status === 404) return true;
  // A passkey that has to be used first, or an import, is no reason to refuse the edit: then it waits.
  if (held()) return false;
  // And when it is allowed by now, the refusal may be from the moment before: it is believed only the second time.
  if (!expectsToBeAllowed() || doubted === op.op) return true;
  doubted = op.op;
  return false;
}
/** The server has it. It leaves the queue once what it became is kept on this phone. */
async function finishSaved(op: Op, answer: Answer, doc: Doc | null): Promise<Outcome> {
  // While the whole trip is on its way again, there is no copy to save the edit in: first that, else it is sent once more.
  try {
    while (!memory.over && !memory.epoch) await pull();
  } catch {
    return "later";
  }
  if (memory.over) return "later";
  await persistDoc(op.col, op.id);
  tellTabs(doc); // once more: a tab that has opened meanwhile has it from here, or from the copy that it reads next
  await box.sent(op.key, answer);
  return "done";
}
/** The server refused it: to the "Not saved" list, and say so. */
async function finishRefused(op: Op, status: number, answer: Answer): Promise<Outcome> {
  const { message, current } = answer;
  const error = errorOf(op, status, answer);
  const kept = await refuse(op, {
    status,
    error,
    message: typeof message === "string" ? message : undefined,
    ...(error === "conflict" && current ? { theirs: theirText(op, current.data ?? null), now: current.version } : {}),
  });
  // A message only when it says more than the button "… not saved", which comes at the same moment (ui/frame/NotSaved.tsx).
  if ((kept || status === 404) && Object.hasOwn(WHY, error)) useApp.getState().toast(t(WHY[error]));
  else if (!kept && status === 404) useApp.getState().toast(t("A change couldn’t be saved."));
  return "done";
}

/** Send one waiting edit. After every wait the trip may be over: then nothing of it may be written any more. */
async function send(op: Op): Promise<Outcome> {
  let response: Response;
  try {
    const body = await bodyOf(op);
    if (body === "done" || body === "later") return body;
    response = await request(op, body);
  } catch {
    return "later"; // offline or flaky
  }
  const answer: Answer | null = await response.json().catch(() => null);
  if (memory.over || (await endsTrip(response, answer))) return "later";
  if (!isAnswer(response, answer)) return "later";
  const { ok, status } = response;
  if (!ok && !(await refusalStands(op, status))) return "later";
  const doc = keepCurrent(op, ok ? answer : answer.current);
  return ok ? finishSaved(op, answer, doc) : finishRefused(op, status, answer);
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

/** A long queue is drawn anew only so often while it is sent (each time all of it is read), in ms. */
const REDRAW_MS = 250;
const LONG = 20;
/** Sends one after the other until nothing is left or something has to wait. Answers whether to try again soon. */
async function sendWaiting(): Promise<boolean> {
  let drawn = 0;
  let isBehind = false;
  try {
    return await sendEach(async () => {
      isBehind = memory.waiting.length > LONG && Date.now() - drawn < REDRAW_MS;
      if (isBehind) return;
      await boxChanged();
      drawn = Date.now();
    });
  } finally {
    if (isBehind) await boxChanged();
  }
}
/** changed: called after each edit that has left the queue. */
async function sendEach(changed: () => Promise<void>): Promise<boolean> {
  while (!memory.over && !held()) {
    const op = await box.claim();
    if (!op) return false;
    if (op.who && (!(await sureWhoAmI()) || held())) return false;
    if (memory.over) return false; // signed out during these waits: it stays for the next sign-in
    if (op.who && op.who !== useApp.getState().meId) await refuse(op, { status: 0, error: "other_person" });
    else if ((await send(op)) === "later") return true;
    await changed();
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
    retry = await box.sending(sendWaiting);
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
