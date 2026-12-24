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
import { clear, get, set, type UseStore } from "idb-keyval";
import { checkConnection, connect, disconnect, dropConnection, forgetFailures } from "./live";
import { memory, pathOf, same } from "./memory";
import { publish, publishInNewLanguage } from "./publish";
import { flush, forgetSendFailures, openOutbox, readOutbox, stopSending } from "./send";
import { useApp } from "./store";
import { storeOf } from "./idb";
import { loadCopy, openCopy, saveCopy, saveDoc, type Data, type Doc } from "./copy";
import { api, copyDb, forget, HERE, local, notGone, wipeDeleted } from "./here";
import { tripToday } from "../lib/places";
import { t, isLang, setLang, lang } from "../i18n";
import { call, checkSecurity } from "./calls";
export * from "./calls";
export { closedNow, db, rawTripConfig, rawTripDoc } from "./edits";
export { uploadPhoto } from "./media";

type Me = { id: string; name: string; role: string; passkey?: "create" | "confirm" }; // also the saved record ME

const ME = "me";
let idb: UseStore;

let copyLang = "";
let meRechecked: string | undefined;

/* ---------- language ---------- */
let langLocal = false; // chosen on this device during this session: don't let a stale server value override it
/** The person chose a language: use it here now, and on their other devices too. */
export async function chooseLang(l: string) {
  if (!isLang(l)) return;
  langLocal = true;
  local.set("lang", l);
  await setLang(l);
  publishInNewLanguage();
  pull(true).catch(() => {}); // this language's translations (and its dictionary)
  const { meId } = useApp.getState();
  if (meId) {
    oweLang(`${meId} ${l}`);
    if (memory.meConfirmed) tellLang(meId);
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
      if (!memory.over && langOwed() !== owed) tellLang(meId);
    });
  return true;
}

let persistT: number | undefined;
let kept = false; // this phone has a copy
/** Saves the copy of the trip on this phone, a second after the last change; the first one at once: until then the trip can't be opened offline. */
export function persist() {
  clearTimeout(persistT);
  if (memory.over) return; // an answer that arrives after signing out must not bring the trip back onto the phone
  persistT = window.setTimeout(persistNow, kept ? 1000 : 0);
}
/** The same at once, when something waits to be saved: when the app is put away. */
async function persistNow() {
  if (persistT === undefined) return;
  clearTimeout(persistT);
  persistT = undefined;
  if (memory.over || !memory.epoch) return;
  await saveCopy({
    docs: [...memory.docs.values()],
    seq: memory.seq,
    epoch: memory.epoch,
    roster: useApp.getState().roster,
    lang: copyLang,
  }).then(
    () => {
      kept = true;
    },
    () => {
      if (persistT === undefined && !memory.over) persistT = window.setTimeout(persistNow, 60_000); // the storage may be full only now
    },
  );
}
/** Before an edit leaves the outbox: what it became is kept. Without this the phone could open offline with the text from
 *  before its own edit, and the next one would clash with it. The document alone, because everything takes long (copy.ts). */
export async function persistDoc(col: string, id: string) {
  const d = memory.docs.get(pathOf(col, id));
  if (memory.over || !memory.epoch || !d) return;
  if (!(await saveDoc(memory.epoch, d).catch(() => false))) await persistNow();
}

// Only the viewer's language of each translation is kept (the server sends just that one; live messages carry all).
function trimTr(data: Data | null) {
  if (!data || !data.tr) return data;
  const { tr, ...rest } = data as Data & { tr: Record<string, Data> };
  const l = lang();
  return tr && Object.hasOwn(tr, l) ? { ...rest, tr: { [l]: tr[l] } } : rest;
}
let came: Doc[] = []; // since the running catch-up was asked for: what its answer may not have yet
export function apply(d: Doc, force = false) {
  const k = pathOf(d.col, d.id);
  const cur = memory.docs.get(k);
  // Already have this or newer. A forced (full) pull may replace the same version, never a newer one that arrived meanwhile.
  if (cur && (force ? cur.seq > d.seq : cur.seq >= d.seq)) return false;
  d = { ...d, data: trimTr(d.data) };
  memory.docs.set(k, d);
  if (memory.pulling) came.push(d);
  return true;
}

/* ---------- the end: signed out, or the trip was deleted ---------- */
function stop(state: { signedOut?: boolean; deleted?: boolean; error: string; pending: number }) {
  memory.over = true;
  clearTimeout(pullT);
  stopSending();
  clearTimeout(persistT);
  disconnect();
  memory.docs.clear();
  memory.waiting = [];
  memory.adding = [];
  memory.seq = 0;
  memory.epoch = "";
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
  if (memory.over) return;
  stop({ signedOut: true, error: t("You’re signed out"), pending: memory.waiting.length });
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
  stop({ deleted: true, error: t("This trip was deleted"), pending: memory.waiting.length });
  await clear(idb).catch(() => {});
  await wipeDeleted(HERE.id);
}
/** An answer that ends this trip here. Only our own API's: a hotel's sign-in page also answers 401. */
export async function endsTrip(r: Response, body: { error?: unknown } | null) {
  if (r.status === 401 && body?.error === "unauthorized") await signedOut();
  else if (r.status === 410 && body?.error === "trip_deleted") await tripDeleted();
  else return false;
  return true;
}

/* ---------- who this device is: from a catch-up or the live connection's hello ---------- */
/** Id, name, role and language of the signed-in person. Returns true when their language changed on another device (this
 *  one then switches and fetches the texts in it). */
export function whoAmI(j: { me: Me; sid?: string; lang?: string; status?: string; importing?: boolean }): boolean {
  const { me } = j;
  const first = !memory.meConfirmed;
  const st = useApp.getState();
  memory.meConfirmed = true;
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
    (j.lang === "en" || memory.docs.get(pathOf("i18n", j.lang))?.data) &&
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

/** May an edit made under a name be judged now? Not before the server has said who is signed in; and when another tab
 *  has since saved a different name, ask the server again first. */
export async function sureWhoAmI() {
  const saved = ((await get(ME, idb).catch(() => undefined)) as { id?: string } | undefined)?.id;
  if (saved === useApp.getState().meId) meRechecked = undefined;
  else if (memory.meConfirmed && saved && saved !== meRechecked) {
    // (once per name, so failing storage can't make a loop)
    meRechecked = saved;
    memory.meConfirmed = false;
    pull().catch(() => {});
  }
  return memory.meConfirmed;
}

/* ---------- catch-up over HTTP ---------- */
let pullAgain = false;
let needFull = false; // a full catch-up is owed (asked for, and not done yet)
// Changes of people don't move seq, and only screens that show people hear of them. So the names here, and what is asked
// of an owner, are fetched once at every start, and again when the app comes back or reconnects after this long.
const STALE = 30 * 60_000;
let pulledAt = 0;
export const stale = () => Date.now() - pulledAt > STALE;
let pullWait = 0;
let pullT: number | undefined; // > 0: the last catch-up failed and will be tried again
/** A failed catch-up is repeated until one works; while the app is hidden or offline it waits for wake(). */
const retryPull = () => {
  if (navigator.onLine && document.visibilityState === "visible") pull().catch(() => {});
};
/** full: fetch everything again (after a language change, to get that language's translations). */
export function pull(full = false): Promise<void> {
  if (memory.over) return Promise.resolve();
  needFull ||= full;
  if (memory.pulling) {
    pullAgain = true;
    return memory.pulling;
  } // a pull already running: go again after it
  const all = needFull;
  needFull = false;
  came = [];
  memory.pulling = (async () => {
    const since = all ? 0 : memory.seq;
    const asked = lang();
    const from = memory.epoch; // asked: the language these texts come in
    // A request stuck on bad mobile internet mustn't block every later catch-up: give up and try again later.
    const r = await fetch(api(`docs?since=${since}&epoch=${encodeURIComponent(from)}&lang=${asked}`), {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(since ? 20_000 : 60_000),
    });
    const j = await r.json().catch(() => null);
    if (memory.over || (await endsTrip(r, j))) return;
    if (r.status === 404 && j?.error === "not_found") {
      await tripDeleted();
      return;
    }
    if (!r.ok || !Array.isArray(j?.docs) || !j.me) throw new Error("unavailable");
    if (memory.epoch !== from) {
      pullAgain = true;
      return;
    } // the trip was replaced while this was on its way
    const replace = j.epoch !== from; // the server then sent everything
    const later = came.filter((d) => d.seq > j.seq); // (an own edit, saved after this answer was written)
    if (replace) {
      memory.docs.clear();
      memory.seq = 0;
      memory.epoch = j.epoch;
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
    if (j.seq > memory.seq) memory.seq = j.seq;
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
      memory.pulling = null;
      if (pullAgain) {
        pullAgain = false;
        pull().catch(() => {});
      }
    });
  return memory.pulling;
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
/** Once, after here.ts has found the trip of this page. */
export async function start() {
  idb = storeOf(copyDb(), "kv");
  openCopy(idb);
  openOutbox();
  // Ask the browser not to throw away this site's storage (the saved trip and unsent edits) when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  // The edits before the copy: one that another tab saves in this moment is in the copy before it leaves the outbox.
  await inTime(readOutbox());
  await inTime(
    loadCopy().then(({ copy: c, rest }) => {
      const me = rest.get(ME) as Me | undefined;
      if (memory.over || memory.epoch) return; // it came so late that the trip is here from the server
      if (c) {
        for (const x of c.docs)
          if (!((memory.docs.get(pathOf(x.col, x.id))?.seq ?? 0) > x.seq)) memory.docs.set(pathOf(x.col, x.id), x); // (another tab may have told of a newer one by now)
        ({ seq: memory.seq, epoch: memory.epoch, lang: copyLang } = c);
        kept = true;
        useApp.setState({ roster: c.roster || [] });
        if (copyLang !== lang()) needFull = true; // it has another language's translations
      }
      if (me?.id && !memory.meConfirmed)
        useApp.setState({ meId: me.id, me: me.name, role: me.role, passkey: me.passkey || null });
      if (memory.copyRead && memory.docs.size) {
        publish();
        useApp.setState({ loaded: true });
      } // late, but there was nothing else to show
    }),
  ); // (it fails in private mode etc.: run from the network only)
  memory.copyRead = true;
  if (memory.docs.size) {
    publish();
    useApp.setState({ loaded: true });
  }

  if (memory.docs.size && !needFull && memory.seq > 0) {
    // A saved copy is on screen already: open the live connection, whose "hello" says whether anything changed
    // (and one catch-up brings the names of the people). If it can't connect, catch up over HTTP.
    connect();
    window.setTimeout(() => {
      if (!useApp.getState().live && !memory.pulling && navigator.onLine) pull().catch(() => {});
    }, 8000);
  } else {
    try {
      await pull();
    } catch {
      if (!memory.docs.size)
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
    if (document.visibilityState !== "visible" || memory.over) return;
    flush();
    if ((pullWait || stale()) && navigator.onLine) pull().catch(() => {}); // a catch-up failed, or was long ago: now
    if (checkConnection()) return;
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
    forgetFailures();
    forgetSendFailures();
    wake();
  });
  addEventListener("offline", dropConnection);
  addEventListener("focus", wake);
  // Safety net if the live socket stays down: catch up slowly while the app is on screen.
  setInterval(() => {
    if (!useApp.getState().live && navigator.onLine && document.visibilityState === "visible") pull().catch(() => {});
  }, 60_000);
}
