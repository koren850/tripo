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
// This file: the documents and their copy on the phone, who is signed in, the end of a trip here, the catch-up, and the
// start. Everything belongs to the one trip of this page (here.ts). The files of the engine import each other in a ring:
// that works because they call each other only once all are loaded.
import { clear, get, set, type UseStore } from "idb-keyval";
import { isLang, lang, setLang, t } from "../i18n";
import { tripToday } from "../lib/places";
import { call, checkSecurity } from "./calls";
import { loadCopy, openCopy, saveCopy, saveDoc, type Copy, type Data, type Doc } from "./copy";
import { api, copyDb, forget, HERE, local, notGone, wipeDeleted } from "./here";
import { storeOf } from "./idb";
import { checkConnection, connect, disconnect, dropConnection, forgetFailures } from "./live";
import { docOf, memory, pathOf, same } from "./memory";
import { publish, publishInNewLanguage } from "./publish";
import { flush, forgetSendFailures, openOutbox, readOutbox, stopSending } from "./send";
import { useApp, type Member } from "./store";
export * from "./calls";
export { closedNow, db, rawTripConfig, rawTripDoc } from "./edits";
export { uploadPhoto } from "./media";

let idb: UseStore; // the copy of the trip, and the record ME
const ME = "me";
type Me = { id: string; name: string; role: string; passkey?: "create" | "confirm" }; // also the saved record ME

const timers: Partial<Record<"persist" | "pull", number>> = {};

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
/** Saves the copy of the trip on this phone, a second after the last change; the first one at once: until then the trip can't be opened offline. */
export function persist() {
  clearTimeout(timers.persist);
  if (memory.over) return; // an answer that arrives after signing out must not bring the trip back onto the phone
  timers.persist = window.setTimeout(persistNow, hasCopy ? 1000 : 0);
}
/** The same at once, when something waits to be saved: when the app is put away. */
async function persistNow() {
  if (timers.persist === undefined) return;
  clearTimeout(timers.persist);
  timers.persist = undefined;
  const { docs, seq, epoch } = memory;
  if (memory.over || !epoch) return;
  await saveCopy({ docs: [...docs.values()], seq, epoch, roster: useApp.getState().roster, lang: copyLang }).then(
    () => {
      hasCopy = true;
    },
    () => {
      // the storage may be full only now
      if (timers.persist === undefined && !memory.over) timers.persist = window.setTimeout(persistNow, 60_000);
    },
  );
}
/** Before an edit leaves the outbox: what it became is kept. Without this the phone could open offline with the text from
 *  before its own edit, and the next one would clash with it. The document alone, because everything takes long (copy.ts). */
export async function persistDoc(col: string, id: string) {
  const doc = docOf(col, id);
  if (memory.over || !memory.epoch || !doc) return;
  if (!(await saveDoc(memory.epoch, doc).catch(() => false))) await persistNow();
}

/* ---------- language ---------- */
let chosenHere = false; // chosen on this device during this session: don't let a stale server value override it
/** The person chose a language: use it here now, and on their other devices too. */
export async function chooseLang(code: string) {
  if (!isLang(code)) return;
  chosenHere = true;
  local.set("lang", code);
  await setLang(code);
  publishInNewLanguage();
  pull(true).catch(() => {}); // this language's translations (and its dictionary)
  const { meId } = useApp.getState();
  if (!meId) return;
  oweLang(`${meId} ${code}`);
  if (memory.meConfirmed) tellLang(meId); // (else whoAmI does, once it is sure whose choice this is)
}

// The choice that the server doesn't have yet: "<person> <language>".
let unnoted = ""; // …when the phone can't note it
let declined = ""; // …that the server doesn't take
let telling = false;
const oweLang = (what: string) => {
  local.set("langOwed", what);
  unnoted = (local.get("langOwed") || "") === what ? "" : what;
};
const langOwed = () => unnoted || local.get("langOwed") || "";
/** Save the choice to the person, so their other devices follow. It is owed until the server has it: a choice made without
 *  a connection must not be undone by what the server still says. It may have been made in another tab, so the owed one is
 *  sent, not this tab's. One request at a time: of two choices the last one counts. Answers whether one is owed. */
function tellLang(meId: string): boolean {
  const owed = langOwed();
  const [who, code] = owed.split(" ");
  if (!code) return false;
  if (who !== meId) {
    oweLang(""); // somebody else's, who was signed in here before
    return false;
  }
  if (code === lang()) chosenHere = true; // an answer asked for before this one arrived may still name the older language
  if (telling || declined === owed) return true;
  telling = true;
  call("POST", "me", { lang: code })
    .then(
      () => {
        if (langOwed() === owed) oweLang("");
      },
      ({ status, code: error }) => {
        const refused = status >= 400 && status < 500 && status !== 429 && error !== "unavailable";
        if (refused) declined = owed; // not again until the next start
      },
    )
    .finally(() => {
      telling = false;
      if (!memory.over && langOwed() !== owed) tellLang(meId);
    });
  return true;
}
/** The person's language follows them across devices, if the trip has it (hello also names one that it doesn't have).
 *  Answers whether this device switches now; it then fetches the texts in it. */
function followLang(code: string | undefined): boolean {
  if (!isLang(code) || code === lang() || chosenHere) return false;
  if (code !== "en" && !docOf("i18n", code)?.data) return false;
  local.set("lang", code);
  setLang(code)
    .then(() => pull(true))
    .catch(() => {});
  return true;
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
    ...(sid ? { mySession: sid } : {}),
    status: status === "archived" ? "archived" : "active",
    importing: !!importing,
  });
  if (me.role === "owner" && was.role !== "owner") checkSecurity();
  set(ME, { id: me.id, name: me.name, role: me.role, passkey: me.passkey } satisfies Me, idb).catch(() => {});
  if (someoneElse) publish();
  if (someoneElse || rightsChanged || first) flush(); // edits may have been waiting to know who is signed in, or see held()
  if (tellLang(me.id)) return false;
  return followLang(theirLang);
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
    pull().catch(() => {});
  }
  return memory.meConfirmed;
}

/* ---------- the end: signed out, or the trip was deleted ---------- */
function stop(state: { signedOut?: boolean; deleted?: boolean; error: string }) {
  const pending = memory.waiting.length;
  memory.over = true;
  clearTimeout(timers.pull);
  clearTimeout(timers.persist);
  stopSending();
  disconnect();
  memory.docs.clear();
  memory.waiting = [];
  memory.adding = [];
  memory.seq = 0;
  memory.epoch = "";
  useApp.setState({
    ...state,
    pending,
    loaded: false,
    places: new Map(),
    marks: new Map(),
    meets: [],
    brief: null,
    live: false,
    online: [],
    onlineDevices: [],
    rejected: [],
    view: "list",
    sel: null,
    picking: null,
  });
}
/** The server said so, or the person signed out here (ui/people/ThisDevice.tsx). */
export async function signedOut() {
  if (memory.over) return;
  stop({ signedOut: true, error: t("You’re signed out") });
  // A tab that slept in the background hears of it late. If someone has signed in here since, in another tab, what is stored is
  // theirs by now.
  const mine = useApp.getState().mySession;
  const now = local.get("session");
  if (mine && now && mine !== now) {
    location.reload();
    return;
  }
  // Don't leave the trip on a device that no longer has access. Edits not sent yet stay (in their own database) and go
  // out after the same person signs in again.
  await clear(idb).catch(() => {});
  await forget(); // its name, address and settings too
}
/** The trip was deleted, or the server knows no such trip any more. The copy goes; unsent edits stay for as long as the trip
 *  may be brought back (here.ts). Other trips on this phone are not touched. */
export async function tripDeleted() {
  if (memory.over) return;
  stop({ deleted: true, error: t("This trip was deleted") });
  await clear(idb).catch(() => {});
  await wipeDeleted(HERE.id);
}
/** Whether an answer ends this trip here; then it does. Only our own API's: a hotel's sign-in page also answers 401. */
export async function endsTrip(response: Response, body: { error?: unknown } | null): Promise<boolean> {
  if (response.status === 401 && body?.error === "unauthorized") await signedOut();
  else if (response.status === 410 && body?.error === "trip_deleted") await tripDeleted();
  else return false;
  return true;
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

/** A failed catch-up is repeated until one works; while the app is hidden or offline it waits for the app to come back. */
const retryPull = () => {
  if (navigator.onLine && document.visibilityState === "visible") pull().catch(() => {});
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
        clearTimeout(timers.pull);
        pulledAt = Date.now();
      },
      (e) => {
        needFull ||= everything;
        retryWait = Math.min(retryWait * 2 || 2000, 60_000);
        clearTimeout(timers.pull);
        timers.pull = window.setTimeout(retryPull, retryWait);
        throw e;
      },
    )
    .finally(() => {
      memory.pulling = null;
      if (pullAgain) {
        pullAgain = false;
        pull().catch(() => {});
      }
    });
  return memory.pulling;
}

type Answer = WhoAmI & { docs: Doc[]; seq: number; epoch: string; roster: Member[]; assistant?: boolean };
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

/** What the person may do may have changed (a passkey made or checked, a role): ask again. */
export const refresh = () => {
  pull().catch(() => {});
};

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
  if (me?.id && !memory.meConfirmed)
    useApp.setState({ meId: me.id, me: me.name, role: me.role, passkey: me.passkey || null });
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
        : t("You’re offline and this phone has no saved copy yet."),
    });
  }
}
/** Once, after here.ts has found the trip of this page. */
export async function start() {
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

  if (memory.docs.size && !needFull && memory.seq > 0) {
    // A saved copy is on screen already: open the live connection, whose "hello" says whether anything changed
    // (and one catch-up brings the names of the people). If it can't connect, catch up over HTTP.
    connect();
    window.setTimeout(() => {
      if (!useApp.getState().live && !memory.pulling && navigator.onLine) pull().catch(() => {});
    }, 8000);
  } else {
    await firstPull();
    connect();
  }
  flush();
  followThePhone();
}

/** While the app is open: it goes to the background and comes back, the connection goes and returns, a day ends. */
function followThePhone() {
  // Back in the app. Every request counts toward the free daily limit, so: one check however many events fire
  // (focus and visibilitychange come together), and no catch-up when the live socket is still alive (nothing was
  // missed). A socket that died in the background is replaced, and the new one catches up when it opens.
  let wakeTimer: number | undefined;
  const wake = () => {
    clearTimeout(wakeTimer);
    wakeTimer = window.setTimeout(wakeNow, 300);
  };
  document.addEventListener("visibilitychange", wake);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistNow();
  });
  // Midnight at the trip: another day of it, and on check-in day the home moves to the next stay (checked when the app
  // comes back, and every minute).
  const newDay = () => {
    if (tripToday() !== useApp.getState().today) publish();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") newDay();
  });
  window.setInterval(newDay, 60_000);
  addEventListener("online", () => {
    forgetFailures();
    forgetSendFailures();
    wake();
  });
  addEventListener("offline", dropConnection);
  addEventListener("focus", wake);
  // Safety net if the live socket stays down: catch up slowly while the app is on screen. And open it again, and send what
  // waits: a browser doesn't always say "online" (Firefox after a start without a connection).
  setInterval(() => {
    if (useApp.getState().live || !navigator.onLine || document.visibilityState !== "visible") return;
    pull().catch(() => {});
    connect();
    flush();
  }, 60_000);
}
function wakeNow() {
  if (document.visibilityState !== "visible" || memory.over) return;
  flush();
  if ((retryWait || stale()) && navigator.onLine) pull().catch(() => {}); // a catch-up failed, or was long ago: now
  if (checkConnection()) return;
  connect();
  // The live service unreachable (or the phone offline): catch up over HTTP instead.
  window.setTimeout(() => {
    if (!useApp.getState().live && navigator.onLine) pull().catch(() => {});
  }, 8000);
}
