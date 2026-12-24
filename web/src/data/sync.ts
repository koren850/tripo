// Data layer: IndexedDB copy of every doc (instant start, works offline), live updates over a WebSocket,
// catch-up by sequence number after any gap, and an offline outbox for edits (outbox.ts). Field-level PATCHes, so two
// people editing different fields of the same place never overwrite each other.
//
// Sequence numbers: every change of a document gets the trip's next `seq`. `seq` here only advances when we are
// sure we have everything up to it (a completed pull, or a live message that directly follows the last one). Any gap
// triggers a catch-up pull, so a missed message can never be skipped for good. They count within one `epoch`: when the
// whole trip was imported or put back, it has another one, and the copy here is replaced.
//
// Everything here belongs to the one trip of this page (here.ts). What only runs on demand is in calls.ts.
import { readCfg, setTrip, tripTitle, type TripCfg } from "../lib/trip";
import { clear, get, set, type UseStore } from "idb-keyval";
import { useApp, type Meet, type Member } from "./store";
import * as box from "./outbox";
import type { Op, Rejected } from "./outbox";
import { storeOf } from "./idb";
import { loadCopy, openCopy, saveCopy, saveDoc, type Data, type Doc } from "./copy";
import { api, copyDb, editsDb, forget, HERE, local, notGone, remember, wipeDeleted } from "./here";
import { applyPatch, type Patch } from "../../../lib/merge.js";
import { checkExtra } from "../../../lib/shared.js";
import { CATS, FIELDS, SUBS, catOf, setCategories, homeOf, setHome, tripToday, type Place, HOME } from "../lib/places";
import { t, tk, isLang, setLang, lang, fieldIn, dictSource, dictChanged, markPage, EN, type LangInfo } from "../i18n";
import { call, checkSecurity, type Entry } from "./calls";
export * from "./calls";
export { uploadPhoto } from "./media";

type Me = { id: string; name: string; role: string; passkey?: "create" | "confirm" }; // also the saved record ME

const ME = "me";
let idb: UseStore;

const docs = new Map<string, Doc>(); // "col/id" → doc
let seq = 0;
let epoch = ""; // "": not known, or changed since: the next catch-up brings everything
let copyLang = "";
let outbox: Op[] = []; // what waits to be sent: as last read from outbox.ts, plus `adding`
let adding: Op[] = []; // edits made a moment ago, not in outbox.ts yet: re-reading it must not take them off the screen
let ws: WebSocket | null = null;
let wsBackoff = 1000;
let helloT: number | undefined;
let pingT: number | undefined;
let reconnectT: number | undefined;
let connectT: number | undefined;
let pongT: number | undefined;
let over = false; // signed out, or the trip was deleted: nothing is fetched, sent or saved any more
// Who was signed in last time may be out of date (someone else's invitation opened on this phone since): an edit that
// carries a person waits until the server has said who is signed in.
let meConfirmed = false;
let meRechecked: string | undefined;
const pathOf = (col: string, id: string) => `${col}/${id}`;
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

/* ---------- publish to the UI (structurally shared: unchanged places keep their object, so nothing re-renders) ---------- */
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
let lastStrings: unknown = null;
dictSource((l) => {
  const s = docs.get(pathOf("i18n", l))?.data?.strings;
  return s && typeof s === "object" ? (s as Record<string, string>) : null;
});
function publish() {
  if (over) return;
  const prev = useApp.getState().places;
  const next = new Map<string, Place>();
  let brief: Data | null = null;
  let cfg: Data | null = null;
  const langs: LangInfo[] = [EN];
  const meets: Meet[] = [];
  const wants = new Set<string>();
  const { roster } = useApp.getState();
  const here = (id: string) => roster.some((p) => p.id === id);
  for (const d of docs.values()) {
    if (d.deleted || !d.data) continue;
    if (d.col === "marks") {
      if (d.data.want) wants.add(d.id);
      continue;
    }
    if (d.col === "meet") {
      if (roster.length && !here(d.id)) continue;
      const m = d.data as Record<string, unknown>;
      if (typeof m.lat === "number" && typeof m.lng === "number" && typeof m.until === "number")
        meets.push({
          id: d.id,
          by: String(m.by || ""),
          lat: m.lat,
          lng: m.lng,
          note: typeof m.note === "string" ? m.note : undefined,
          at: Number(m.at) || 0,
          until: m.until,
        });
      continue;
    }
    if (d.col === "places") next.set(d.id, d.data as Place);
    else if (d.col === "trip" && d.id === "brief") brief = d.data;
    else if (d.col === "trip" && d.id === "config") cfg = d.data;
    else if (d.col === "i18n" && isLang(d.id) && d.id !== "en")
      langs.push({ code: d.id, name: typeof d.data.name === "string" ? d.data.name : d.id });
  }
  // Pending local edits are shown on top of server data until they are confirmed.
  for (const op of outbox) {
    if (op.col === "marks") {
      op.kind === "delete" ? wants.delete(op.id) : wants.add(op.id);
      continue;
    }
    if (op.col !== "places") {
      if (op.col === "trip" && op.id === "brief" && op.body) brief = applyPatch(brief || {}, op.body as Patch);
      continue;
    }
    if (op.kind === "delete") next.delete(op.id);
    else if (op.kind !== "patch") next.set(op.id, op.body as Place);
    else {
      const cur = next.get(op.id);
      if (cur) next.set(op.id, applyPatch(cur, op.body as Patch));
    }
  }
  // Who wants to go where; marks of a place or person that is gone don't count.
  const marks = new Map<string, string[]>();
  for (const id of [...wants].sort()) {
    const at = id.lastIndexOf(".");
    const place = id.slice(0, at);
    const who = id.slice(at + 1);
    if (next.has(place) && here(who)) marks.set(place, [...(marks.get(place) || []), who]);
  }
  let changed = next.size !== prev.size;
  for (const [id, p] of next) {
    const old = prev.get(id);
    if (old && same(old, p)) next.set(id, old);
    else changed = true;
  }
  const st = useApp.getState();
  const places = changed ? next : prev;
  const start = JSON.stringify(HOME); // where distances are measured from
  const settings = tripState(cfg, st.trip);
  const today = tripToday(); // before the home: which day it is, is by the trip's clock
  const homeId = homeOf(places, st.meId, today);
  const hp = homeId ? places.get(homeId) : undefined;
  const homeMoved = homeId !== st.homeId || (hp && (hp.lat !== prevHome.lat || hp.lng !== prevHome.lng));
  if (homeMoved) {
    setHome(hp, homeId);
    prevHome = { lat: hp?.lat, lng: hp?.lng };
  }
  const strings =
    lang() === "en"
      ? null
      : (docs.get(pathOf("i18n", lang()))?.data?.strings as Record<string, string> | undefined) || null;
  if (strings && strings !== lastStrings) {
    lastStrings = strings;
    dictChanged(strings);
  }
  const langsChanged = !same(st.langs, langs);
  useApp.setState({
    ...(changed ? { places: next } : JSON.stringify(HOME) !== start ? { places: new Map(places) } : {}), // distances changed: re-render the list
    ...(homeMoved ? { homeId } : {}),
    ...(same(st.brief, brief) ? {} : { brief: brief as { text?: string } | null }),
    ...settings,
    today,
    ...(langsChanged ? { langs } : {}),
    ...(same(st.meets, meets) ? {} : { meets }),
    ...(same([...st.marks], [...marks]) ? {} : { marks }),
    pending: outbox.length,
  });
  if (langsChanged) markPage();
}
/** Trip settings: only replaced (and the map told) when they really change. */
function tripState(cfg: Data | null, cur: TripCfg) {
  const next = readCfg(cfg);
  if (same(next, cur)) {
    document.title = tripTitle();
    return {};
  } // (the language may have changed)
  setTrip(next);
  setCategories(next);
  document.title = tripTitle();
  remember(HERE.id, HERE.slug, next.title); // the trip's name in this phone's list of trips
  document
    .querySelector('meta[name="apple-mobile-web-app-title"]')
    ?.setAttribute("content", (next.city || next.title).slice(0, 12));
  if (!HOME.id) {
    HOME.lat = next.center.lat;
    HOME.lng = next.center.lng;
  }
  // The open category, or its sub-category, may be gone with the new settings: back to all places, or to the whole category.
  const { cat, sub } = useApp.getState();
  const gone = !["all", "must", "book", "claude"].includes(cat) && !Object.hasOwn(CATS, cat);
  return gone
    ? { trip: next, cat: "all", sub: "" }
    : sub && !SUBS[cat]?.some(([k]) => k === sub)
      ? { trip: next, sub: "" }
      : { trip: next };
}

/* ---------- language ---------- */
let langLocal = false; // chosen on this device during this session: don't let a stale server value override it
/** The person chose a language: use it here now, and on their other devices too. */
export async function chooseLang(l: string) {
  if (!isLang(l)) return;
  langLocal = true;
  local.set("lang", l);
  await setLang(l);
  lastStrings = null;
  publish();
  pull(true).catch(() => {}); // this language's translations (and its dictionary)
  const { meId } = useApp.getState();
  if (meId) {
    oweLang(`${meId} ${l}`);
    if (meConfirmed) tellLang(meId);
  } // (else whoAmI does, once it is sure whose choice this is)
}
let unnoted = "";
let telling = false;
let declined = ""; // unnoted: what is owed, when the phone can't note it; declined: what the server doesn't take
const oweLang = (what: string) => {
  local.set("langOwed", what);
  unnoted = (local.get("langOwed") || "") === what ? "" : what;
};
const langOwed = () => unnoted || local.get("langOwed") || "";
/** Save the choice to the person, so their other devices follow. It is owed until the server has it: a choice made without
 *  a connection must not be undone by what the server still says. It may have been made in another tab, so the owed one is
 *  sent, not this tab's. One request at a time: of two choices the last one counts. Answers whether one is owed. */
function tellLang(meId: string) {
  const owed = langOwed();
  const [who, l] = owed.split(" ");
  if (!l) return false;
  if (who !== meId) {
    oweLang("");
    return false;
  } // somebody else's, who was signed in here before
  if (l === lang()) langLocal = true; // an answer asked for before this one arrived may still name the older language
  if (telling || declined === owed) return true;
  telling = true;
  call("POST", "me", { lang: l })
    .then(
      () => {
        if (langOwed() === owed) oweLang("");
      },
      (e) => {
        if (e.status >= 400 && e.status < 500 && e.status !== 429 && e.code !== "unavailable") declined = owed; // not again until the next start
      },
    )
    .finally(() => {
      telling = false;
      if (!over && langOwed() !== owed) tellLang(meId);
    });
  return true;
}

let prevHome: { lat?: number | null; lng?: number | null } = {};
let publishT = 0;
let copyRead = false; // before that there is nothing to show
const publishSoon = () => {
  if (publishT || !copyRead) return;
  publishT = requestAnimationFrame(() => {
    publishT = 0;
    publish();
  });
};

let persistT: number | undefined;
let kept = false; // this phone has a copy
/** Saves the copy of the trip on this phone, a second after the last change; the first one at once: until then the trip can't be opened offline. */
function persist() {
  clearTimeout(persistT);
  if (over) return; // an answer that arrives after signing out must not bring the trip back onto the phone
  persistT = window.setTimeout(persistNow, kept ? 1000 : 0);
}
/** The same at once, when something waits to be saved: when the app is put away. */
async function persistNow() {
  if (persistT === undefined) return;
  clearTimeout(persistT);
  persistT = undefined;
  if (over || !epoch) return;
  await saveCopy({ docs: [...docs.values()], seq, epoch, roster: useApp.getState().roster, lang: copyLang }).then(
    () => {
      kept = true;
    },
    () => {
      if (persistT === undefined && !over) persistT = window.setTimeout(persistNow, 60_000); // the storage may be full only now
    },
  );
}
/** Before an edit leaves the outbox: what it became is kept. Without this the phone could open offline with the text from
 *  before its own edit, and the next one would clash with it. The document alone, because everything takes long (copy.ts). */
async function persistDoc(col: string, id: string) {
  const d = docs.get(pathOf(col, id));
  if (over || !epoch || !d) return;
  if (!(await saveDoc(epoch, d).catch(() => false))) await persistNow();
}

// Only the viewer's language of each translation is kept (the server sends just that one; live messages carry all).
function trimTr(data: Data | null) {
  if (!data || !data.tr) return data;
  const { tr, ...rest } = data as Data & { tr: Record<string, Data> };
  const l = lang();
  return tr && Object.hasOwn(tr, l) ? { ...rest, tr: { [l]: tr[l] } } : rest;
}
let came: Doc[] = []; // since the running catch-up was asked for: what its answer may not have yet
function apply(d: Doc, force = false) {
  const k = pathOf(d.col, d.id);
  const cur = docs.get(k);
  // Already have this or newer. A forced (full) pull may replace the same version, never a newer one that arrived meanwhile.
  if (cur && (force ? cur.seq > d.seq : cur.seq >= d.seq)) return false;
  d = { ...d, data: trimTr(d.data) };
  docs.set(k, d);
  if (pulling) came.push(d);
  return true;
}

/* ---------- the end: signed out, or the trip was deleted ---------- */
function stop(state: { signedOut?: boolean; deleted?: boolean; error: string; pending: number }) {
  over = true;
  clearTimeout(reconnectT);
  clearInterval(pingT);
  clearTimeout(pullT);
  clearTimeout(flushT);
  clearTimeout(persistT);
  try {
    ws?.close();
  } catch {}
  docs.clear();
  outbox = [];
  adding = [];
  seq = 0;
  epoch = "";
  useApp.setState({
    ...state,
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
  if (over) return;
  stop({ signedOut: true, error: t("You’re signed out"), pending: outbox.length });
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
async function tripDeleted() {
  if (over) return;
  stop({ deleted: true, error: t("This trip was deleted"), pending: outbox.length });
  await clear(idb).catch(() => {});
  await wipeDeleted(HERE.id);
}
/** An answer that ends this trip here. Only our own API's: a hotel's sign-in page also answers 401. */
async function ended(r: Response, body: { error?: unknown } | null) {
  if (r.status === 401 && body?.error === "unauthorized") await signedOut();
  else if (r.status === 410 && body?.error === "trip_deleted") await tripDeleted();
  else return false;
  return true;
}

/* ---------- who this device is: from a catch-up or the live connection's hello ---------- */
/** An owner who still has to use their passkey is a viewer until then: their waiting edits would all be refused. (An
 *  editor who was offered to become an owner also has `passkey`, and goes on editing.) */
const waitsForPasskey = () => {
  const { role, passkey } = useApp.getState();
  return role === "viewer" && !!passkey;
};
/** Edits wait here for more than a connection: for the passkey, or for the end of an import. whoAmI() sends them after it. */
const held = () => waitsForPasskey() || useApp.getState().importing;
/** Id, name, role and language of the signed-in person. Returns true when their language changed on another device (this
 *  one then switches and fetches the texts in it). */
function whoAmI(j: { me: Me; sid?: string; lang?: string; status?: string; importing?: boolean }): boolean {
  const { me } = j;
  const first = !meConfirmed;
  const st = useApp.getState();
  meConfirmed = true;
  const changed = st.meId !== me.id || st.me !== me.name;
  const may =
    st.role !== me.role ||
    st.passkey !== (me.passkey || null) ||
    (st.importing && !j.importing) ||
    (st.status === "archived") !== (j.status === "archived");
  useApp.setState({
    meId: me.id,
    me: me.name,
    role: me.role,
    passkey: me.passkey || null,
    ...(j.sid ? { mySession: j.sid } : {}),
    status: j.status === "archived" ? "archived" : "active",
    importing: !!j.importing,
  });
  if (me.role === "owner" && st.role !== "owner") checkSecurity();
  set(ME, { id: me.id, name: me.name, role: me.role, passkey: me.passkey } satisfies Me, idb).catch(() => {});
  if (changed) publish();
  if (changed || may || first) flush(); // edits may have been waiting to know who is signed in, or see held()
  if (tellLang(me.id)) return false;
  // The person's language follows them across devices, if the trip has it (hello also names one that it doesn't have).
  if (
    isLang(j.lang) &&
    (j.lang === "en" || docs.get(pathOf("i18n", j.lang))?.data) &&
    j.lang !== lang() &&
    !langLocal
  ) {
    local.set("lang", j.lang);
    setLang(j.lang)
      .then(() => pull(true))
      .catch(() => {});
    return true;
  }
  return false;
}

/* ---------- catch-up over HTTP ---------- */
let pulling: Promise<void> | null = null;
let pullAgain = false;
let needFull = false; // a full catch-up is owed (asked for, and not done yet)
// Changes of people don't move seq, and only screens that show people hear of them. So the names here, and what is asked
// of an owner, are fetched once at every start, and again when the app comes back or reconnects after this long.
const STALE = 30 * 60_000;
let pulledAt = 0;
const stale = () => Date.now() - pulledAt > STALE;
let pullWait = 0;
let pullT: number | undefined; // > 0: the last catch-up failed and will be tried again
/** A failed catch-up is repeated until one works; while the app is hidden or offline it waits for wake(). */
const retryPull = () => {
  if (navigator.onLine && document.visibilityState === "visible") pull().catch(() => {});
};
/** full: fetch everything again (after a language change, to get that language's translations). */
export function pull(full = false): Promise<void> {
  if (over) return Promise.resolve();
  needFull ||= full;
  if (pulling) {
    pullAgain = true;
    return pulling;
  } // a pull already running: go again after it
  const all = needFull;
  needFull = false;
  came = [];
  pulling = (async () => {
    const since = all ? 0 : seq;
    const asked = lang();
    const from = epoch; // asked: the language these texts come in
    // A request stuck on bad mobile internet mustn't block every later catch-up: give up and try again later.
    const r = await fetch(api(`docs?since=${since}&epoch=${encodeURIComponent(from)}&lang=${asked}`), {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(since ? 20_000 : 60_000),
    });
    const j = await r.json().catch(() => null);
    if (over || (await ended(r, j))) return;
    if (r.status === 404 && j?.error === "not_found") {
      await tripDeleted();
      return;
    }
    if (!r.ok || !Array.isArray(j?.docs) || !j.me) throw new Error("unavailable");
    if (epoch !== from) {
      pullAgain = true;
      return;
    } // the trip was replaced while this was on its way
    const replace = j.epoch !== from; // the server then sent everything
    const later = came.filter((d) => d.seq > j.seq); // (an own edit, saved after this answer was written)
    if (replace) {
      docs.clear();
      seq = 0;
      epoch = j.epoch;
    }
    let changed = replace;
    if (replace) for (const d of later) apply(d);
    for (const d of j.docs as Doc[]) changed = apply(d, all) || changed;
    if (!same(useApp.getState().roster, j.roster)) {
      useApp.setState({ roster: j.roster });
      changed = true;
    }
    if (useApp.getState().assistant !== !!j.assistant) {
      useApp.setState({ assistant: !!j.assistant });
      local.set("assistant", j.assistant ? "1" : "0");
    }
    if (all || replace) copyLang = asked;
    if (j.seq > seq) seq = j.seq;
    notGone(HERE.id);
    whoAmI(j); // after the docs: a new language's dictionary may have just arrived with them
    persist();
    if (changed) publish();
    useApp.setState({ loaded: true, error: null, lastSync: Date.now() }); // after publish: "loaded" means the places are there
  })()
    .then(
      () => {
        pullWait = 0;
        clearTimeout(pullT);
        pulledAt = Date.now();
      },
      (e) => {
        needFull ||= all;
        pullWait = Math.min(pullWait * 2 || 2000, 60_000);
        clearTimeout(pullT);
        pullT = window.setTimeout(retryPull, pullWait);
        throw e;
      },
    )
    .finally(() => {
      pulling = null;
      if (pullAgain) {
        pullAgain = false;
        pull().catch(() => {});
      }
    });
  return pulling;
}

/** What the person may do may have changed (a passkey made or checked, a role): ask again. */
export const refresh = () => {
  pull().catch(() => {});
};

/* ---------- outbox ---------- */
let flushing = false;
let flushAgain = false;
let flushRetry = 1000;
let flushT: number | undefined;
// Other tabs share the outbox: tell them when it changes. An answer goes to them first ({doc}): when the edit leaves the
// outbox it leaves their screens too, and without the answer they would show the text from before it.
let tabs: BroadcastChannel | null = null;
async function reloadOutbox() {
  const s = await box.snapshot();
  if (over) return;
  outbox = [...s.ops, ...adding];
  useApp.setState({ pending: outbox.length, rejected: s.rejected });
  publishSoon();
}
const boxChanged = () => {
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
function openOutbox() {
  box.openBox(editsDb());
  if (!("BroadcastChannel" in window)) return;
  tabs = new BroadcastChannel(editsDb());
  tabs.onmessage = ({ data }) => {
    if (data?.doc && !over && apply(data.doc)) persist();
    if (data?.opened) recoverBox();
    reloadOutbox()
      .then(flush)
      .catch(() => {});
  };
}

/** The name of an edit's place on this phone, if it has one. */
const nameOf = (op: Pick<Op, "col" | "id" | "body">) => {
  const n = op.body?.name ?? docs.get(pathOf(op.col, op.id))?.data?.name;
  return typeof n === "string" ? n : undefined;
};
/** Move a refused edit to the "Not saved" list, with the place's name, which a place that was deleted meanwhile doesn't have any more. */
function refuse(op: Op, why: { status: number; error: string; message?: string; theirs?: Data; now?: number }) {
  return box.reject(op, { ...why, name: nameOf(op) ?? op.name });
}
const WHY: Record<string, string> = {
  not_found: tk("That place was deleted on another phone, so your change wasn’t saved."),
  read_only: tk("You can only view this map, so your change wasn’t saved."),
  archived: tk("This trip is archived, so nothing can be changed."),
  conflict: tk("Someone else changed the same text. Yours is under “not saved”."),
};
const METHOD = { create: "PUT", set: "PUT", patch: "PATCH", delete: "DELETE", restore: "POST" };

/** What takes this place's delete back: the number of its history row. "back": it isn't deleted (any more). "never": the
 *  history has nothing of it. null: no answer yet. */
async function deletedBy(op: Op): Promise<number | "back" | "never" | null> {
  const r = await fetch(api(`activity?doc=${encodeURIComponent(op.id)}&imports=1&limit=20`), {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const rows = await r.json().catch(() => null);
  if (over || (await ended(r, rows)) || !r.ok || !Array.isArray(rows)) return null;
  const last = (rows as Entry[]).find((e) => e.col === op.col);
  return !last ? "never" : last.action === "delete" ? last.id : "back";
}

let doubted = ""; // the edit whose refusal was not believed yet
/** Send one waiting edit. false: try again later (or the end). */
async function send(op: Op): Promise<boolean> {
  let r: Response;
  try {
    const entry = op.kind === "restore" ? await deletedBy(op) : 0;
    if (entry === null) return false;
    if (entry === "never") {
      await refuse(op, { status: 404, error: "never_saved" });
      useApp.getState().toast(t("A change couldn’t be saved."));
      return true;
    }
    if (entry === "back") {
      await pull();
      const now = docs.get(pathOf(op.col, op.id));
      await persistDoc(op.col, op.id);
      await box.sent(op.key, now && { version: now.version, data: now.data, replayed: true });
      return true;
    }
    const body = op.kind === "restore" ? { entry } : op.body;
    r = await fetch(api(op.kind === "restore" ? "restore" : `doc/${op.col}/${encodeURIComponent(op.id)}`), {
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
  } catch {
    return false;
  } // offline or flaky: keep it queued
  const res = await r.json().catch(() => null);
  if (over || (await ended(r, res))) return false;
  // Busy, or an answer that isn't our API's (captive portal, proxy, firewall page): keep the edit and try again later.
  // A full trip (507) is an answer: waiting would hold back the edits behind it, deletes among them.
  if (
    r.ok
      ? !res?.ok
      : !res?.error ||
        r.status === 401 ||
        r.status === 410 ||
        r.status === 429 ||
        (r.status >= 500 && res.error !== "quota")
  )
    return false;
  // "Not found" is the place, or the whole trip: a catch-up tells which (and brings the deletion of the place).
  if (r.status === 404) {
    try {
      await pull();
    } catch {
      return false;
    }
    if (over) return false;
  }
  // Refused, though this phone thought it was allowed: something changed since it last heard, so ask (not a catch-up that is on
  // its way already, which may be from before the change; and not when it is known: every waiting edit would ask again). A
  // passkey that has to be used first, or an import, is no reason to refuse the edit: then it waits. And when it is allowed by
  // now, the refusal may be from the moment before: it is believed only the second time.
  if (r.status === 403) {
    const { role, status, importing } = useApp.getState();
    if (role !== "viewer" && status === "active" && !importing)
      try {
        await pulling?.catch(() => {});
        await pull();
      } catch {
        return false;
      }
    if (over || held()) return false;
    if (useApp.getState().role !== "viewer" && useApp.getState().status === "active" && doubted !== op.op) {
      doubted = op.op;
      return false;
    }
  }
  const now: { data: Data | null; version: number; seq: number } | undefined = r.ok ? res : res.current;
  if (now?.seq && now.data !== undefined) {
    const doc: Doc = { col: op.col, id: op.id, version: now.version, seq: now.seq, deleted: !now.data, data: now.data };
    apply(doc);
    persist();
    tabs?.postMessage({ doc });
  }
  // (While the whole trip is on its way again, there is no copy to save the edit in: first that, else the edit is sent once more.)
  if (r.ok)
    try {
      while (!over && !epoch) await pull();
    } catch {
      return false;
    }
  if (over) return false;
  if (r.ok) {
    await persistDoc(op.col, op.id);
    await box.sent(op.key, res);
    return true;
  }
  // A place this phone never got from the server was not deleted by anyone: it was never saved.
  const error =
    r.status === 404 && !docs.has(pathOf(op.col, op.id))
      ? "never_saved"
      : r.status === 403 && useApp.getState().status === "archived"
        ? "archived"
        : String(res.error);
  const kept = await refuse(op, {
    status: r.status,
    error,
    message: typeof res.message === "string" ? res.message : undefined,
    ...(error === "conflict" && now ? { theirs: theirText(op, now.data), now: now.version } : {}),
  });
  if (kept || r.status === 404)
    useApp.getState().toast(t(Object.hasOwn(WHY, error) ? WHY[error] : tk("A change couldn’t be saved.")));
  return true;
}
/** What the server has in the places where this edit has its text. */
function theirText(op: Op, data: Data | null): Data {
  const f = op.col === "places" ? "notes" : "text";
  const out: Data = {};
  const tr: Data = {};
  for (const l of box.guards(op))
    if (l) tr[l] = { [f]: box.guardedText(op, data, l) };
    else out[f] = box.guardedText(op, data, l);
  return { ...out, tr };
}

/** May an edit made under a name be judged now? Not before the server has said who is signed in; and when another tab
 *  has since saved a different name, ask the server again first. */
async function sureWhoAmI() {
  const saved = ((await get(ME, idb).catch(() => undefined)) as { id?: string } | undefined)?.id;
  if (saved === useApp.getState().meId) meRechecked = undefined;
  else if (meConfirmed && saved && saved !== meRechecked) {
    // (once per name, so failing storage can't make a loop)
    meRechecked = saved;
    meConfirmed = false;
    pull().catch(() => {});
  }
  return meConfirmed;
}

async function flush() {
  if (flushing) {
    flushAgain = true;
    return;
  } // the running one may already be past the last edit: look again after it
  if (over || !navigator.onLine) return;
  flushing = true;
  let retry = false;
  try {
    await box.sending(async () => {
      while (!over && !held()) {
        const op = await box.claim();
        if (!op) break;
        if (op.who && (!(await sureWhoAmI()) || held())) break;
        if (over) break; // signed out during these waits: it stays for the next sign-in
        if (op.who && op.who !== useApp.getState().meId) await refuse(op, { status: 0, error: "other_person" });
        else if (!(await send(op))) {
          retry = true;
          break;
        }
        await boxChanged();
      }
    });
    if (!retry) flushRetry = 1000;
  } catch {
    retry = true;
  } finally {
    flushing = false;
    if (flushAgain) {
      flushAgain = false;
      flush();
    } else if (retry && !over) {
      clearTimeout(flushT);
      flushT = window.setTimeout(flush, flushRetry);
      flushRetry = Math.min(flushRetry * 2, 30000);
    }
  }
}

/** Whether the trip takes no edits now, whoever asks; says so. A form asks before it closes, so that nothing typed is lost. */
export function closedNow(): boolean {
  const st = useApp.getState();
  const why =
    st.status === "archived"
      ? t("This trip is archived, so nothing can be changed.")
      : st.importing
        ? t("Places are still being brought into this trip, so nothing can be changed yet.")
        : null;
  if (why) st.toast(why);
  return !!why;
}
/** changed: someone else has changed the text this edit started from since the person began to write. */
function queue(edit: Pick<Op, "kind" | "col" | "id" | "body">, changed = false) {
  return queueAll([edit], changed);
}
/** Several edits at once (an import): one look at the screen and one at the storage for all of them. false: not allowed
 *  now, and said so. */
function queueAll(edits: Pick<Op, "kind" | "col" | "id" | "body">[], changed = false) {
  const st = useApp.getState();
  if (over) return false;
  if (closedNow()) return false;
  if (st.role === "viewer") {
    st.toast(t("You can only view this map."));
    return false;
  }
  const ops = edits.map((edit) => {
    if (edit.body) for (const k of Object.keys(edit.body)) if (UNSAFE.has(k)) delete edit.body[k];
    // The brief starts at version 0; a new place has no version until it is saved (outbox.ts then fills it in).
    const base = !box.guards(edit).length
      ? undefined
      : changed
        ? box.CHANGED
        : (docs.get(pathOf(edit.col, edit.id))?.version ?? (edit.col === "trip" ? 0 : undefined));
    const name = edit.kind === "patch" ? nameOf(edit) : undefined;
    return {
      ...edit,
      at: Date.now(),
      who: st.meId || undefined,
      ...(name && { name }),
      ...(base === undefined ? {} : { base }),
    };
  });
  const now = new Set<Op>(ops.map((op) => ({ ...op, key: "", op: "" })));
  adding = [...adding, ...now];
  outbox = [...outbox, ...now];
  publish(); // on screen at once; stored right after
  (ops.length === 1 ? box.add(ops[0]) : box.addAll(ops))
    .then(() => {
      adding = adding.filter((o) => !now.has(o));
      return boxChanged();
    })
    .then(flush)
    .catch(() => {});
  return true;
}
/** The place as it was when its form was opened. If its notes look different by the time the form is saved, someone
 *  else wrote them meanwhile, and saving must not take theirs away unseen. */
let opened: { id: string; place: Place | undefined } | null = null;
useApp.subscribe((s, was) => {
  if (s.view === was.view && s.formId === was.formId) return;
  opened = s.view === "form" && s.formId ? { id: s.formId, place: s.places.get(s.formId) } : null;
});
/** seen: the place as it was when the edit began, if that was before this form was opened (a kept draft). */
function patchPlace(id: string, body: Data, seen?: Place) {
  const edit = { kind: "patch" as const, col: "places", id, body };
  publish(); // what is on screen, up to date
  const now = useApp.getState().places.get(id);
  const from = seen ?? (opened?.id === id ? opened.place : now);
  return queue(
    edit,
    box.guards(edit).some((l) => box.guardedText(edit, from, l) !== box.guardedText(edit, now, l)),
  );
}

/** What was refused because the trip's settings had changed, as they allow it now; sent as it was, it would be refused for ever.
 *  A category that is gone becomes the first one, where its other places are shown; values of fields that are gone go. */
function mended({ col, error, body }: Rejected): Data | undefined {
  if (col !== "places" || error !== "invalid_field" || !body) return;
  const { cat, extra } = body;
  const fits = ([k, v]: [string, unknown]) => !checkExtra({ [k]: v }, FIELDS);
  return {
    ...body,
    ...(typeof cat === "string" && cat !== "trip" ? { cat: catOf(cat) } : {}),
    ...(extra && typeof extra === "object" ? { extra: Object.fromEntries(Object.entries(extra).filter(fits)) } : {}),
  };
}

/** A new place's id: random, so that two phones without a connection never choose the same one. */
export const newId = () => `p-${crypto.randomUUID()}`;
/** Every edit of a document that a screen can make. It shows at once and is sent when there is a connection. */
export const db = {
  patchPlace,
  createPlace: (id: string, body: Data) => queue({ kind: "create", col: "places", id, body }),
  deletePlace: (id: string) => queue({ kind: "delete", col: "places", id }),
  /** An import, and taking one back. */
  createPlaces: (list: [string, Data][]) =>
    queueAll(list.map(([id, body]) => ({ kind: "create", col: "places", id, body }))),
  deletePlaces: (ids: string[]) => queueAll(ids.map((id) => ({ kind: "delete", col: "places", id }))),
  /** Take back a delete. Before it is sent it simply isn't; afterwards the place comes back from the history (this phone
   *  has only one language of it), which waits in the outbox like any edit, so a bad connection only delays it. place: as
   *  it was, to show it at once. Answers whether it is on the map again. */
  undoDelete: async (id: string, place: Place): Promise<boolean> => {
    if (await box.cancelDelete("places", id)) {
      await boxChanged();
      return true;
    }
    // A place that never reached the server has no history: it is simply made again.
    queue({ kind: docs.has(pathOf("places", id)) ? "restore" : "create", col: "places", id, body: { ...place } });
    return useApp.getState().places.has(id);
  },
  /** "I want to go here", for the person signed in. */
  want: (placeId: string, on: boolean) => {
    const { meId } = useApp.getState();
    const id = `${placeId}.${meId}`;
    if (meId)
      queue(on ? { kind: "set", col: "marks", id, body: { want: true } } : { kind: "delete", col: "marks", id });
  },
  /** l: the language, when it is a translation that was edited. was: the text as it was when editing started; if someone
   *  else has changed it since, theirs is not overwritten. false: not allowed (any more), and said so. */
  setBrief: (text: string, l: string | null, was: string) => {
    publish();
    return queue(
      { kind: "patch", col: "trip", id: "brief", body: l ? { tr: { [l]: { text } } } : { text } },
      was !== fieldIn(useApp.getState().brief as Data | null, "text", l || "en"),
    );
  },
  /* The "Not saved" list */
  retry: (key: string) => {
    const st = useApp.getState();
    const it = st.rejected.find((r) => r.key === key);
    box
      .retry(key, st.meId || undefined, it && mended(it))
      .then(boxChanged)
      .then(flush)
      .catch(() => {});
  },
  discard: (key: string) => {
    box
      .discard(key)
      .then(boxChanged)
      .catch(() => {});
  },
};

/** The trip's settings as stored (doc trip/config), for the owner's settings screen. */
export const rawTripConfig = (): Data => rawTripDoc().data;
/** …with their version, which a save sends along. */
export const rawTripDoc = (): { data: Data; version: number } => {
  const d = docs.get(pathOf("trip", "config"));
  return { data: { ...(d?.data || {}) }, version: d?.version ?? 0 };
};

/* ---------- live socket ---------- */
/** Give a socket up now. Over a dead line the browser may take a minute to say itself that it is closed. */
const drop = (s: WebSocket) => {
  s.close();
  s.onclose?.(new Event("close") as CloseEvent);
};
/** Ping; a socket that doesn't answer within 10 s is closed (and so replaced, with a catch-up). */
function checkAlive(s: WebSocket) {
  if (s.readyState !== WebSocket.OPEN) return;
  try {
    s.send("ping");
  } catch {
    drop(s);
    return;
  }
  clearTimeout(pongT);
  pongT = window.setTimeout(() => drop(s), 10000);
}
/** Screens that show who is here now. Only for them the server sends every sign-in and who is online. */
const showsPeople = (view: string) => view === "people" || view === "admin";
useApp.subscribe((s, was) => {
  const on = showsPeople(s.view);
  if (on === showsPeople(was.view)) return;
  if (ws?.readyState === WebSocket.OPEN)
    try {
      ws.send(on ? "people:on" : "people:off");
    } catch {}
  if (!on) useApp.setState({ online: [], onlineDevices: [] });
});
/** People named in a document that this phone hasn't heard of yet (they joined just now): their names come with a catch-up. */
const met = new Set<string>();
function meetStrangers(d: Doc) {
  const ids =
    d.col === "marks"
      ? [d.id.slice(d.id.lastIndexOf(".") + 1)]
      : d.col === "meet"
        ? [d.id]
        : d.col === "places"
          ? [d.data?.for, d.data?.guests].flatMap((l) => (Array.isArray(l) ? l : []))
          : [];
  const known = new Set(useApp.getState().roster.map((p) => p.id));
  const fresh = d.deleted ? [] : ids.filter((id) => !known.has(id) && !met.has(id));
  if (!fresh.length) return;
  for (const id of fresh) met.add(id);
  pull().catch(() => {});
}
function connect() {
  clearTimeout(reconnectT);
  if (over || !navigator.onLine) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const s = new WebSocket(
    `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${api("live")}${showsPeople(useApp.getState().view) ? "?people=1" : ""}`,
  );
  ws = s;
  clearTimeout(connectT);
  connectT = window.setTimeout(() => {
    if (s.readyState === WebSocket.CONNECTING) s.close();
  }, 8000); // stuck connecting
  s.onopen = () => {
    clearTimeout(connectT);
    wsBackoff = 1000;
    useApp.setState({ live: true });
    // Fill any gap while we were disconnected: the server's "hello" says whether there is one.
    clearTimeout(helloT);
    helloT = window.setTimeout(() => pull().catch(() => {}), 4000);
    flush();
    clearInterval(pingT);
    // Half-open sockets (Wi-Fi → mobile data) look alive forever: ping, and drop the socket if no pong comes back.
    // (Pings are answered by Cloudflare without running anything, so they cost no requests.)
    pingT = window.setInterval(() => checkAlive(s), 25000);
  };
  s.onmessage = (e) => {
    if (e.data === "pong") {
      clearTimeout(pongT);
      return;
    }
    let m: any;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.type === "hello") {
      clearTimeout(helloT);
      if (!over) local.set("session", m.sid); // for the other tabs: who is signed in here now (signedOut)
      const behind = () => {
        if (over) return;
        if (m.epoch !== epoch) epoch = "";
        // hello doesn't say what an owner still has to do. So another person or role than the one known here is asked
        // about first (GET docs says it all), and edits wait until then.
        const { meId, role, passkey } = useApp.getState();
        const known = m.me.id === meId && m.me.role === role;
        if (known) {
          if (whoAmI({ ...m, me: { ...m.me, passkey: passkey || undefined } })) return;
        } else {
          meConfirmed = false;
          useApp.setState({ mySession: m.sid });
        }
        if (!known || !epoch || m.seq > seq || stale()) pull().catch(() => {});
      };
      if (pulling) pulling.then(behind, behind);
      else behind(); // a catch-up already under way may bring us level
      return;
    }
    if (m.type === "presence") {
      if (showsPeople(useApp.getState().view)) useApp.setState({ online: m.online, onlineDevices: m.devices || [] });
      return;
    }
    if (m.type === "signedout") {
      signedOut();
      return;
    }
    if (m.type === "deleted") {
      tripDeleted();
      return;
    }
    if (m.type === "status") {
      useApp.setState({
        status: m.status === "archived" ? "archived" : "active",
        ...(m.importing ? { importing: true } : {}),
      });
      return;
    }
    // The whole trip was replaced (an import). Until everything has come again, single changes say nothing here.
    if (m.type === "epoch") {
      epoch = "";
      pull().catch(() => {});
      return;
    }
    // Someone joined, left or changed (maybe us): the catch-up brings the names and "who am I".
    if (m.type === "people") {
      useApp.setState((st) => ({ peopleTick: st.peopleTick + 1 }));
      pull().catch(() => {});
      return;
    }
    if (m.type !== "doc") return;
    if (!epoch) {
      pull().catch(() => {});
      return;
    }
    const d: Doc = { col: m.col, id: m.id, version: m.version, seq: m.seq, deleted: m.deleted, data: m.data };
    const fresh = apply(d);
    if (m.seq === seq + 1)
      seq = m.seq; // contiguous: safe to advance
    else if (m.seq > seq) pull().catch(() => {}); // gap: fetch what we missed (seq advances when that completes)
    if (fresh) {
      persist();
      publishSoon();
      useApp.setState({ lastSync: Date.now() });
      useApp.getState().onRemote(m);
      meetStrangers(d);
    }
  };
  s.onclose = () => {
    if (ws !== s) return; // an old socket, already replaced: the timers and state now belong to the new one
    ws = null;
    clearTimeout(helloT);
    clearInterval(pingT);
    clearTimeout(pongT);
    clearTimeout(connectT);
    useApp.setState({ live: false, online: [], onlineDevices: [] });
    if (over) return;
    reconnectT = window.setTimeout(connect, wsBackoff);
    wsBackoff = Math.min(wsBackoff * 2, 30000);
  };
  s.onerror = () => {
    try {
      s.close();
    } catch {}
  };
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
/** Once, after here.ts has found the trip of this page. */
export async function start() {
  idb = storeOf(copyDb(), "kv");
  openCopy(idb);
  openOutbox();
  // Ask the browser not to throw away this site's storage (the saved trip and unsent edits) when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  // The edits before the copy: one that another tab saves in this moment is in the copy before it leaves the outbox.
  await inTime(
    recoverBox().then(() => {
      tabs?.postMessage({ opened: true });
      return reloadOutbox();
    }),
  );
  await inTime(
    loadCopy().then(({ copy: c, rest }) => {
      const me = rest.get(ME) as Me | undefined;
      if (over || epoch) return; // it came so late that the trip is here from the server
      if (c) {
        for (const x of c.docs)
          if (!((docs.get(pathOf(x.col, x.id))?.seq ?? 0) > x.seq)) docs.set(pathOf(x.col, x.id), x); // (another tab may have told of a newer one by now)
        ({ seq, epoch, lang: copyLang } = c);
        kept = true;
        useApp.setState({ roster: c.roster || [] });
        if (copyLang !== lang()) needFull = true; // it has another language's translations
      }
      if (me?.id && !meConfirmed)
        useApp.setState({ meId: me.id, me: me.name, role: me.role, passkey: me.passkey || null });
      if (copyRead && docs.size) {
        publish();
        useApp.setState({ loaded: true });
      } // late, but there was nothing else to show
    }),
  ); // (it fails in private mode etc.: run from the network only)
  copyRead = true;
  if (docs.size) {
    publish();
    useApp.setState({ loaded: true });
  }

  if (docs.size && !needFull && seq > 0) {
    // A saved copy is on screen already: open the live connection, whose "hello" says whether anything changed
    // (and one catch-up brings the names of the people). If it can't connect, catch up over HTTP.
    connect();
    window.setTimeout(() => {
      if (!useApp.getState().live && !pulling && navigator.onLine) pull().catch(() => {});
    }, 8000);
  } else {
    try {
      await pull();
    } catch {
      if (!docs.size)
        useApp.setState({
          error: navigator.onLine
            ? t("Can’t reach the map right now. Retrying…")
            : t("You’re offline and this phone has no saved copy yet."),
        });
    }
    connect();
  }
  flush();

  // Back in the app. Every request counts toward the free daily limit, so: one check however many events fire
  // (focus and visibilitychange come together), and no catch-up when the live socket is still alive (nothing was
  // missed). A socket that died in the background is replaced, and the new one catches up when it opens.
  let wakeT: number | undefined;
  const wake = () => {
    clearTimeout(wakeT);
    wakeT = window.setTimeout(wakeNow, 300);
  };
  const wakeNow = () => {
    if (document.visibilityState !== "visible" || over) return;
    flush();
    if ((pullWait || stale()) && navigator.onLine) pull().catch(() => {}); // a catch-up failed, or was long ago: now
    if (ws?.readyState === WebSocket.OPEN) {
      checkAlive(ws);
      return;
    }
    connect();
    // The live service unreachable (or the phone offline): catch up over HTTP instead.
    window.setTimeout(() => {
      if (!useApp.getState().live && navigator.onLine) pull().catch(() => {});
    }, 8000);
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
    wsBackoff = 1000;
    flushRetry = 1000;
    wake();
  });
  addEventListener("offline", () => {
    if (ws) drop(ws);
  }); // not "Live" any more, whatever the browser does with the socket
  addEventListener("focus", wake);
  // Safety net if the live socket stays down: catch up slowly while the app is on screen.
  setInterval(() => {
    if (!useApp.getState().live && navigator.onLine && document.visibilityState === "visible") pull().catch(() => {});
  }, 60_000);
}
