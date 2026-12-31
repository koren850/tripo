// The sync engine: a copy of every document on this phone (instant start, works offline), live updates over a WebSocket,
// catch-up by sequence number after any gap, and an offline outbox for edits. Field-level PATCHes, so two people editing
// different fields of the same place never overwrite each other.
//
// The life of an edit:
//   1. A screen calls db.patchPlace(…) or a function like it (edits.ts). publish() shows the edit at once (publish.ts).
//   2. outbox.ts stores it on the phone, where it survives a closed app.
//   3. flush() sends what waits, oldest first, as soon as there is a connection (send.ts).
//   4. The server answers with the document as it is now. That goes into memory (apply) and into the copy on this phone
//      (persistDoc), and only then the edit leaves the outbox. A refused edit moves to the "Not saved" list instead.
//   5. The other phones hear of the change over their live connection (live.ts), or with their next catch-up (pull).
//
// Sequence numbers: every change of a document gets the trip's next `seq`. memory.seq only advances when we are sure we
// have everything up to it (a completed pull, or a live message that directly follows the last one). Any gap triggers a
// catch-up pull, so a missed message can never be skipped for good. They count within one `epoch`: when the whole trip was
// imported or put back, it has another one, and the copy here is replaced.
//
// This file: the documents and their copy on the phone, who is signed in, the catch-up, and the start. Beside it: the
// person's language (language.ts), the end of the trip here (end.ts), and what the phone does meanwhile (wake.ts).
// Everything belongs to the one trip of this page (here.ts). The files of the engine import each other in a ring: that
// works because they call each other only once all are loaded.
import { get, set, type UseStore } from "idb-keyval";
import { lang, t, tk } from "../i18n";
import { checkSecurity } from "./calls";
import { loadCopy, openCopy, saveCopy, saveDoc, type Copy, type Data, type Doc } from "./copy";
import { notGone } from "./deleted-trips";
import { endsTrip, tripDeleted } from "./end";
import { api, copyDb, HERE, isVisitHere, local } from "./here";
import { isVisitor } from "../lib/roster";
import { storeOf } from "./idb";
import { followLang, tellLang } from "./language";
import { connect } from "./live";
import { docOf, memory, pathOf, same } from "./memory";
import { publish } from "./publish";
import { flush, openOutbox, readOutbox } from "./send";
import { startNews } from "../lib/news";
import { useApp, type Member } from "./store";
import { followThePhone } from "./wake";
// What the screens use of the engine, they import from here.
export * from "./calls";
export { closedNow, db, rawTripConfig, rawTripDoc, saySaved } from "./edits";
export { endsTrip, leftTrip, signedOut, tripDeleted } from "./end";
export { chooseLang } from "./language";
export { uploadPhoto } from "./media";

let idb: UseStore; // the copy of the trip, and the record ME
const ME = "me";
type Me = { id: string; name: string; role: string; passkey?: "create" | "confirm"; was?: string }; // also the saved record ME

/* ---------- documents ---------- */
/** Only the viewer's language of each translation is kept (the server sends just that one; live messages carry all). */
function trimTr(data: Data | null) {
  if (!data || !data.tr) return data;
  const { tr, ...rest } = data as Data & { tr: Record<string, Data> };
  const code = lang();
  return tr && Object.hasOwn(tr, code) ? { ...rest, tr: { [code]: tr[code] } } : rest;
}
let came: Doc[] = []; // since the running catch-up was asked for: what its answer may not have yet
/** Takes in a document as the server has it. false: this one or a newer one is here already. A forced (full) pull may
 *  replace the same version, never a newer one that arrived meanwhile. */
export function apply(doc: Doc, force = false): boolean {
  const had = docOf(doc.col, doc.id);
  if (had && (force ? had.seq > doc.seq : had.seq >= doc.seq)) return false;
  const kept = { ...doc, data: trimTr(doc.data) };
  memory.docs.set(pathOf(doc.col, doc.id), kept);
  if (memory.pulling) came.push(kept);
  return true;
}

/* ---------- the copy on this phone ---------- */
let copyLang = ""; // the language of the translations in it
let hasCopy = false;
let unsaved = false; // something has changed since the copy was saved
let saveTimer: number | undefined;
/** While others keep changing things, the copy is written this often: it is the whole trip, a megabyte or two for a large one.
 *  (What is missing in it comes with the next catch-up; an own edit is kept at once, see persistDoc.) */
const SAVE_EVERY = 15_000;
let savedAt = 0;
/** Saves the copy of the trip on this phone, a second after the last change; the first one at once: until then the trip can't be opened offline. */
export function persist() {
  if (memory.over) return; // an answer that arrives after signing out must not bring the trip back onto the phone
  saveIn(hasCopy ? Math.max(1000, savedAt + SAVE_EVERY - Date.now()) : 0);
}
function saveIn(ms: number) {
  unsaved = true;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(persistNow, ms);
}
/** Saves the copy at once, if something waits to be saved: for when the app is put away. */
export async function persistNow() {
  if (!unsaved) return;
  clearTimeout(saveTimer);
  unsaved = false;
  const { docs, seq, epoch } = memory;
  if (memory.over || !epoch) return;
  savedAt = Date.now();
  await saveCopy({ docs: [...docs.values()], seq, epoch, roster: useApp.getState().roster, lang: copyLang }).then(
    () => {
      hasCopy = true;
    },
    () => {
      if (!unsaved && !memory.over) saveIn(60_000); // the storage may be full only now
    },
  );
}
/** The trip is over here: nothing is saved any more. */
export const stopSaving = () => clearTimeout(saveTimer);
/** Before an edit leaves the outbox: what it became is kept. Without this the phone could open offline with the text from
 *  before its own edit, and the next one would clash with it. The document alone, because everything takes long (copy.ts). */
export async function persistDoc(col: string, id: string) {
  const doc = docOf(col, id);
  if (memory.over || !memory.epoch || !doc) return;
  if (await saveDoc(memory.epoch, doc).catch(() => false)) return;
  unsaved = true;
  await persistNow();
}

/* ---------- who this device is: from a catch-up or the live connection's hello ---------- */
type WhoAmI = { me: Me; sid?: string; lang?: string; status?: string; importing?: boolean };
/** Id, name, role and language of the signed-in person. Returns true when their language changed on another device (this
 *  one then switches and fetches the texts in it). */
export function whoAmI({ me, sid, lang: theirLang, status, importing }: WhoAmI): boolean {
  const first = !memory.meConfirmed;
  const was = useApp.getState();
  memory.meConfirmed = true;
  const someoneElse = was.meId !== me.id || was.me !== me.name;
  const rightsChanged =
    was.role !== me.role ||
    was.passkey !== (me.passkey || null) ||
    (was.importing && !importing) ||
    (was.status === "archived") !== (status === "archived");
  useApp.setState({
    meId: me.id,
    me: me.name,
    role: me.role,
    passkey: me.passkey || null,
    was: me.was || null,
    ...(sid ? { mySession: sid } : {}),
    status: status === "archived" ? "archived" : "active",
    importing: !!importing,
  });
  if (me.role === "owner" && was.role !== "owner") checkSecurity();
  set(ME, { id: me.id, name: me.name, role: me.role, passkey: me.passkey, was: me.was } satisfies Me, idb).catch(
    () => {},
  );
  if (!first || was.role) tellRights(was.meId === me.id ? was : null, me);
  if (someoneElse) publish();
  if (someoneElse || rightsChanged || first) flush(); // edits may have been waiting to know who is signed in, or see held()
  if (tellLang(me.id)) return false;
  return followLang(theirLang);
}

/** Someone changed what this person may do: say so, or they only find buttons gone, or never look for new ones. was: as it
 *  was known here, also from the last time. (An owner whose passkey is asked for acts as a viewer: nobody did that.) */
function tellRights(was: { role: string; passkey: unknown } | null, me: Me) {
  if (!was?.role || was.role === me.role || was.passkey || me.passkey || isVisitor(me.id)) return;
  const said: Record<string, string> = {
    owner: tk("You’re an owner of this trip now."),
    editor: tk("You can add and change places now."),
    member: tk("What you may do was changed: you can mark places and write comments, but not add or change places."),
    viewer: tk("What you may do was changed: you can look at this trip, but not change it."),
  };
  if (Object.hasOwn(said, me.role)) useApp.getState().toast(t(said[me.role]));
}

let recheckedFor: string | undefined;
/** May an edit made under a name be judged now? Not before the server has said who is signed in; and when another tab
 *  has since saved a different name, ask the server again first. */
export async function sureWhoAmI(): Promise<boolean> {
  const saved = ((await get(ME, idb).catch(() => undefined)) as { id?: string } | undefined)?.id;
  if (saved === useApp.getState().meId) recheckedFor = undefined;
  else if (memory.meConfirmed && saved && saved !== recheckedFor) {
    recheckedFor = saved; // (once per name, so failing storage can't make a loop)
    memory.meConfirmed = false;
    refresh();
  }
  return memory.meConfirmed;
}

/* ---------- catch-up over HTTP ---------- */
let pullAgain = false; // another one was asked for while one was running
let needFull = false; // a full catch-up is owed (asked for, and not done yet)
let retryWait = 0; // > 0: the last catch-up failed and will be tried again after so long
// Changes of people don't move seq, and only screens that show people hear of them. So the names here, and what is asked
// of an owner, are fetched once at every start, and again when the app comes back or reconnects after this long.
const STALE = 30 * 60_000;
let pulledAt = 0;
/** Whether the last catch-up was long ago. */
export const stale = () => Date.now() - pulledAt > STALE;

/** Whether one should be made now: the last failed, or was long ago. */
export const needsCatchUp = () => retryWait > 0 || stale();
let retryTimer: number | undefined;
/** The trip is over here: no further try. */
export const stopCatchingUp = () => clearTimeout(retryTimer);

/** A failed catch-up is repeated until one works; while the app is hidden or offline it waits for the app to come back. */
const retryPull = () => {
  if (navigator.onLine && document.visibilityState === "visible") refresh();
};
/** Fetch what changed since the last time. full: fetch everything again (after a language change, to get that language's
 *  translations). One at a time: asked for while one is running, another follows it. */
export function pull(full = false): Promise<void> {
  if (memory.over) return Promise.resolve();
  needFull ||= full;
  if (memory.pulling) {
    pullAgain = true;
    return memory.pulling;
  }
  const everything = needFull;
  needFull = false;
  came = [];
  memory.pulling = catchUp(everything)
    .then(
      () => {
        retryWait = 0;
        clearTimeout(retryTimer);
        pulledAt = Date.now();
      },
      (e) => {
        needFull ||= everything;
        retryWait = Math.min(retryWait * 2 || 2000, 60_000);
        clearTimeout(retryTimer);
        retryTimer = window.setTimeout(retryPull, retryWait);
        throw e;
      },
    )
    .finally(() => {
      memory.pulling = null;
      if (pullAgain) {
        pullAgain = false;
        refresh();
      }
    });
  return memory.pulling;
}

/** pull(), for whoever doesn't wait for it: when it fails it is tried again anyway. Also when what the person may do may
 *  have changed (a passkey made or checked, a role). */
export const refresh = () => {
  pull().catch(() => {});
};
/** So long the live connection may take to open. After that a catch-up over HTTP goes ahead of it. */
export const LIVE_WITHIN = 8000;
/** A catch-up in place of the live connection, when that didn't come (and none was made meanwhile). */
export function refreshUnlessLive() {
  const justDone = Date.now() - pulledAt < LIVE_WITHIN;
  if (!useApp.getState().live && !memory.pulling && !justDone && navigator.onLine) refresh();
}

type Answer = WhoAmI & { docs: Doc[]; seq: number; epoch: string; roster: Member[]; assistant?: boolean };
/** Ask for what changed since the last time, or for everything, and take it in. Throws when the server can't answer now. */
async function catchUp(everything: boolean) {
  const since = everything ? 0 : memory.seq;
  const { epoch } = memory;
  const language = lang(); // the one these texts come in
  // A request stuck on bad mobile internet mustn't block every later catch-up: give up and try again later.
  const response = await fetch(api(`docs?since=${since}&epoch=${encodeURIComponent(epoch)}&lang=${language}`), {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(since ? 20_000 : 60_000),
  });
  const answer = await response.json().catch(() => null);
  if (memory.over || (await endsTrip(response, answer))) return;
  if (response.status === 404 && answer?.error === "not_found") {
    await tripDeleted();
    return;
  }
  if (!response.ok || !Array.isArray(answer?.docs) || !answer.me) throw new Error("unavailable");
  if (memory.epoch !== epoch) {
    pullAgain = true; // the trip was replaced while this was on its way
    return;
  }
  const replaced = answer.epoch !== epoch; // the server then sent everything
  const docsChanged = takeDocs(answer, everything, replaced);
  const rosterChanged = takePeople(answer);
  if (everything || replaced) copyLang = language;
  if (answer.seq > memory.seq) memory.seq = answer.seq;
  notGone(HERE.id);
  whoAmI(answer); // after the docs: a new language's dictionary may have just arrived with them
  persist();
  if (docsChanged || rosterChanged) publish();
  useApp.setState({ loaded: true, error: null, lastSync: Date.now() }); // after publish: "loaded" means the places are there
  startNews();
}
/** The documents of an answer. Answers whether anything is new. */
function takeDocs({ docs, seq, epoch }: Answer, everything: boolean, replaced: boolean): boolean {
  let changed = replaced;
  if (replaced) {
    const later = came.filter((doc) => doc.seq > seq); // (an own edit, saved after this answer was written)
    memory.docs.clear();
    memory.seq = 0;
    memory.epoch = epoch;
    for (const doc of later) apply(doc);
  }
  for (const doc of docs) if (apply(doc, everything)) changed = true;
  return changed;
}
/** The names of the people, and whether an assistant is connected. Answers whether the names are new. */
function takePeople(answer: Answer): boolean {
  const { roster } = answer;
  const changed = !same(useApp.getState().roster, roster);
  if (changed) useApp.setState({ roster });
  const assistant = !!answer.assistant;
  if (useApp.getState().assistant !== assistant) {
    useApp.setState({ assistant });
    local.set("assistant", assistant ? "1" : "0");
  }
  return changed;
}

/* ---------- start ---------- */
/** Wait for this, but not for ever: a tab that sleeps can hold the lock or the database it needs, and then the app would stay
 *  empty for as long as that one sleeps. What comes later is still used. */
const inTime = (p: Promise<unknown>) =>
  Promise.race([
    p.catch(() => {}),
    new Promise((go) => {
      window.setTimeout(go, 3000);
    }),
  ]);
/** The trip on screen, if there is anything of it. */
function showLoaded() {
  if (!memory.docs.size) return;
  publish();
  useApp.setState({ loaded: true });
  startNews();
}
/** The copy on this phone, and who was signed in last time. */
function takeCopy({ copy, rest }: { copy: Copy | null; rest: Map<IDBValidKey, unknown> }) {
  if (memory.over || memory.epoch) return; // it came so late that the trip is here from the server
  if (copy) {
    for (const doc of copy.docs) {
      const newer = (docOf(doc.col, doc.id)?.seq ?? 0) > doc.seq; // (another tab may have told of it by now)
      if (!newer) memory.docs.set(pathOf(doc.col, doc.id), doc);
    }
    memory.seq = copy.seq;
    memory.epoch = copy.epoch;
    copyLang = copy.lang;
    hasCopy = true;
    useApp.setState({ roster: copy.roster || [] });
    if (copyLang !== lang()) needFull = true; // it has another language's translations
  }
  const me = rest.get(ME) as Me | undefined;
  const hasJoined = isVisitor(me?.id) && !isVisitHere(); // the host, who only looked last time and is one of its people now
  if (me?.id && !memory.meConfirmed && !hasJoined)
    useApp.setState({ meId: me.id, me: me.name, role: me.role, passkey: me.passkey || null, was: me.was || null });
  if (memory.copyRead) showLoaded(); // late, but there was nothing else to show
}
/** The first catch-up, when this phone has no copy that can be shown as it is. */
async function firstPull() {
  try {
    await pull();
  } catch {
    if (memory.docs.size) return;
    useApp.setState({
      error: navigator.onLine
        ? t("Can’t reach the map right now. Retrying…")
        : t("You’re offline and this device has no saved copy yet."),
    });
  }
}
/** Once, after here.ts has found the trip of this page. onRead: the copy on this phone was looked for, and what there is of
 *  it is in the store. */
export async function start(onRead = () => {}) {
  idb = storeOf(copyDb(), "kv");
  openCopy(idb);
  openOutbox();
  // Ask the browser not to throw away this site's storage (the saved trip and unsent edits) when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  // The edits before the copy: one that another tab saves in this moment is in the copy before it leaves the outbox.
  await inTime(readOutbox());
  await inTime(loadCopy().then(takeCopy)); // (it fails in private mode etc.: run from the network only)
  memory.copyRead = true;
  showLoaded();
  onRead();

  if (memory.docs.size && !needFull && memory.seq > 0) {
    // A saved copy is on screen already: open the live connection, whose "hello" says whether anything changed
    // (and one catch-up brings the names of the people). If it can't connect, catch up over HTTP.
    connect();
    window.setTimeout(refreshUnlessLive, LIVE_WITHIN);
  } else {
    await firstPull();
    connect();
  }
  flush();
  followThePhone();
}
