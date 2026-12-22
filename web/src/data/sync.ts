// Data layer: IndexedDB copy of every doc (instant start, works offline), live updates over a WebSocket,
// catch-up by sequence number after any gap, and an offline outbox for edits (outbox.ts). Field-level PATCHes, so two
// people editing different fields of the same place never overwrite each other.
//
// Sequence numbers: every change on the server gets a global, increasing `seq`. `seq` here only advances when we are
// sure we have everything up to it (a completed pull, or a live message that directly follows the last one). Any gap
// triggers a catch-up pull, so a missed message can never be skipped for good.
import { readCfg, setTrip, tripTitle, type TripCfg } from "../lib/trip";
import { get, set, del, createStore } from "idb-keyval";
import { useApp, type Meet } from "./store";
import * as box from "./outbox";
import type { Op } from "./outbox";
import { CATS, setCategories, homeOf, setHome, tripToday, type Place, HOME } from "../lib/places";
import { t, tk, isLang, setLang, lang, dictSource, dictChanged, markPage, EN, type LangInfo } from "../i18n";

type Data = Record<string, unknown>;
type Doc = { col: string; id: string; seq: number; deleted?: boolean; data: Data | null };

// Each trip has its own web address, so the browser keeps each trip's copy apart by itself.
const idb = createStore("trip-map", "kv");
/** Phones that had the first version kept their copy under the first trip's name: move it over once (with any edits
 *  still waiting to be sent), then delete the old database. */
async function moveOldCopy() {
  // The first version named its store after the trip ("<city>-trip"); this one always uses "trip-map".
  if ((await get(DOCS_KEY, idb)) !== undefined) return;
  const OLD = (await indexedDB.databases?.())?.map((d) => d.name).find((n) => n && n !== "trip-map" && /-trip$/.test(n));
  if (!OLD) return;
  const keys = [DOCS_KEY, SEQ_KEY, OUT_KEY, ME_KEY, LANG_KEY];
  const db = await new Promise<IDBDatabase>((ok, fail) => { const r = indexedDB.open(OLD); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  try {
    const vals = await new Promise<unknown[]>((ok, fail) => {
      const st = db.transaction("kv").objectStore("kv"), out: unknown[] = [];
      keys.forEach((k, i) => { const r = st.get(k); r.onsuccess = () => { out[i] = r.result; }; });
      st.transaction.oncomplete = () => ok(out); st.transaction.onerror = () => fail(st.transaction.error);
    });
    for (const [i, v] of vals.entries()) if (v !== undefined) await set(keys[i], v, idb);
  } finally { db.close(); } // closed first, or the delete below would wait forever
  indexedDB.deleteDatabase(OLD);
}
const DOCS_KEY = "docs.v2", OUT_KEY = "outbox.v2", SEQ_KEY = "seq.v2", ME_KEY = "me.v2", LANG_KEY = "docslang.v2";

const docs = new Map<string, Doc>(); // "col/id" → doc
let seq = 0;
let outbox: Op[] = []; // what waits to be sent: as last read from outbox.ts, plus `adding`
let adding: Op[] = []; // edits made a moment ago, not in outbox.ts yet: re-reading it must not take them off the screen
let ws: WebSocket | null = null;
let wsBackoff = 1000;
let helloT: number | undefined, pingT: number | undefined, reconnectT: number | undefined, connectT: number | undefined, pongT: number | undefined;
let signedOutNow = false;
// The name kept from last time may be out of date (another person's link opened on this phone since): an edit that
// carries a name waits until the server has said who is signed in.
let meConfirmed = false, meRechecked: string | undefined;
const pathOf = (col: string, id: string) => `${col}/${id}`;
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

/* ---------- publish to the UI (structurally shared: unchanged places keep their object, so nothing re-renders) ---------- */
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
let lastStrings: unknown = null;
dictSource((l) => { const s = docs.get(pathOf("i18n", l))?.data?.strings; return s && typeof s === "object" ? s as Record<string, string> : null; });
function publish() {
  if (signedOutNow) return;
  const prev = useApp.getState().places;
  const next = new Map<string, Place>();
  let brief: Data | null = null, cfg: Data | null = null;
  const langs: LangInfo[] = [EN];
  const meets: Meet[] = [];
  for (const d of docs.values()) {
    if (d.deleted || !d.data) continue;
    if (d.col === "meet") { const m = d.data as Record<string, unknown>; if (typeof m.lat === "number" && typeof m.lng === "number" && typeof m.until === "number") meets.push({ id: d.id, by: String(m.by || ""), lat: m.lat, lng: m.lng, note: typeof m.note === "string" ? m.note : undefined, at: Number(m.at) || 0, until: m.until }); continue; }
    if (d.col === "places") next.set(d.id, d.data as Place);
    else if (d.col === "trip" && d.id === "brief") brief = d.data;
    else if (d.col === "trip" && d.id === "config") cfg = d.data;
    else if (d.col === "i18n" && isLang(d.id) && d.id !== "en") langs.push({ code: d.id, name: typeof d.data.name === "string" ? d.data.name : d.id });
  }
  // Pending local edits are shown on top of server data until they are confirmed.
  for (const op of outbox) {
    if (op.col !== "places") { if (op.col === "trip" && op.id === "brief" && op.body) brief = applyPatch(brief || {}, op.body); continue; }
    if (op.kind === "delete") next.delete(op.id);
    else if (op.kind === "set") next.set(op.id, op.body as Place);
    else { const cur = next.get(op.id); if (cur) next.set(op.id, applyPatch(cur, op.body!) as Place); }
  }
  let changed = next.size !== prev.size;
  for (const [id, p] of next) {
    const old = prev.get(id);
    if (old && same(old, p)) next.set(id, old); else changed = true;
  }
  const st = useApp.getState();
  const places = changed ? next : prev;
  const homeId = homeOf(places, st.me);
  const hp = homeId ? places.get(homeId) : undefined;
  const homeMoved = homeId !== st.homeId || (hp && (hp.lat !== prevHome.lat || hp.lng !== prevHome.lng));
  if (homeMoved) { setHome(hp, homeId); prevHome = { lat: hp?.lat, lng: hp?.lng }; }
  const strings = lang() === "en" ? null : (docs.get(pathOf("i18n", lang()))?.data?.strings as Record<string, string> | undefined) || null;
  if (strings && strings !== lastStrings) { lastStrings = strings; dictChanged(strings); }
  const langsChanged = !same(st.langs, langs);
  useApp.setState({
    ...(changed ? { places: next } : {}),
    ...(homeMoved ? { homeId, ...(changed ? {} : { places: new Map(places) }) } : {}), // distances changed: re-render the list
    ...(same(st.brief, brief) ? {} : { brief: brief as { text?: string } | null }),
    ...tripState(cfg, st.trip),
    ...(langsChanged ? { langs } : {}),
    ...(same(st.meets, meets) ? {} : { meets }),
    pending: outbox.length,
  });
  if (langsChanged) markPage();
}
/** Trip settings: only replaced (and the map told) when they really change. */
function tripState(cfg: Data | null, cur: TripCfg) {
  const next = readCfg(cfg);
  if (same(next, cur)) { document.title = tripTitle(); return {}; } // (the language may have changed)
  setTrip(next); setCategories(next); document.title = tripTitle();
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", (next.city || next.title).slice(0, 12));
  if (!HOME.id) { HOME.lat = next.center.lat; HOME.lng = next.center.lng; }
  // The open category may have been hidden by the new settings: back to all places.
  const { cat } = useApp.getState();
  const gone = !["all", "must", "book", "claude"].includes(cat) && !Object.hasOwn(CATS, cat);
  return gone ? { trip: next, cat: "all", sub: "" } : { trip: next };
}
const applyPatch = (o: Data, p: Data) => {
  const n = { ...o };
  for (const [k, v] of Object.entries(p)) {
    if (UNSAFE.has(k)) continue;
    if (k === "tr" && v && typeof v === "object") { n.tr = mergeTr(o.tr, v as Data); continue; } // same merge as the server
    v === null ? delete n[k] : (n[k] = v);
  }
  return n;
};
/** Two waiting patches' translations as one patch: later values win, and a removal (null or "") stays a removal for the
 *  server to apply (mergeTr below would drop it). */
function joinTrPatches(a: Data, b: Data) {
  const out: Record<string, Data | null> = { ...(a as Record<string, Data | null>) };
  for (const [l, v] of Object.entries(b)) {
    if (UNSAFE.has(l)) continue;
    out[l] = v === null || out[l] === null || typeof out[l] !== "object" ? (v as Data | null) : { ...(out[l] as Data), ...(v as Data) };
  }
  return out;
}
function mergeTr(old: unknown, inc: Data) {
  const tr: Record<string, Data> = {};
  for (const [l, v] of Object.entries((old as Record<string, Data>) || {})) tr[l] = { ...v };
  for (const [l, v] of Object.entries(inc)) {
    if (UNSAFE.has(l)) continue;
    if (v === null) { delete tr[l]; continue; }
    tr[l] = { ...(tr[l] || {}) };
    for (const [k, x] of Object.entries(v as Data)) { if (UNSAFE.has(k)) continue; x === null || x === "" ? delete tr[l][k] : (tr[l][k] = x); }
  }
  return tr;
}
let prevHome: { lat?: number | null; lng?: number | null } = {};
let publishT = 0;
const publishSoon = () => { if (publishT) return; publishT = requestAnimationFrame(() => { publishT = 0; publish(); }); };

let persistT: number | undefined;
function persist() {
  clearTimeout(persistT);
  if (signedOutNow) return; // an answer that arrives after signing out must not bring the trip back onto the phone
  persistT = window.setTimeout(() => { set(DOCS_KEY, [...docs.values()], idb).catch(() => {}); set(SEQ_KEY, seq, idb).catch(() => {}); }, 1000);
}

// Only the viewer's language of each translation is kept (the server sends just that one; live messages carry all).
function trimTr(data: Data | null) {
  if (!data || !data.tr) return data;
  const { tr, ...rest } = data as Data & { tr: Record<string, Data> };
  const l = lang();
  return tr && Object.hasOwn(tr, l) ? { ...rest, tr: { [l]: tr[l] } } : rest;
}
function apply(d: Doc, force = false) {
  const k = pathOf(d.col, d.id), cur = docs.get(k);
  // Already have this or newer. A forced (full) pull may replace the same version, never a newer one that arrived meanwhile.
  if (cur && (force ? cur.seq > d.seq : cur.seq >= d.seq)) return false;
  d = { ...d, data: trimTr(d.data) };
  docs.set(k, d);
  return true;
}

/* ---------- sign-out: the link was removed or replaced ---------- */
async function signedOut() {
  if (signedOutNow) return;
  signedOutNow = true;
  clearTimeout(reconnectT); clearInterval(pingT); clearTimeout(pullT); clearTimeout(flushT); clearTimeout(persistT);
  try { ws?.close(); } catch {}
  const unsent = outbox.length;
  docs.clear(); outbox = []; adding = []; seq = 0;
  useApp.setState({ signedOut: true, error: t("You’re signed out. Open your personal link again to sign in."), loaded: false, places: new Map(), brief: null, live: false, pending: unsent, rejected: [] });
  // Don't leave the trip on a device that no longer has access. Edits not sent yet stay (in their own database) and go
  // out after the same person signs in again.
  await Promise.all([del(DOCS_KEY, idb), del(SEQ_KEY, idb), del(ME_KEY, idb), del(LANG_KEY, idb)]).catch(() => {});
  try { await caches.delete("pt-media-v2"); } catch {}
}

/* ---------- who this device is: from a catch-up or the live connection's hello ---------- */
/** Name, role and language of the signed-in person. Returns true when their language changed on another device (this
 *  one then switches and fetches the texts in it). */
function whoAmI(j: { me?: string; role?: string; owner?: string | null; device?: string | null; lang?: string }): boolean {
  if (!j.me) return false;
  const first = !meConfirmed;
  meConfirmed = true;
  const meChanged = useApp.getState().me !== j.me;
  const wasOwner = useApp.getState().role === "owner";
  useApp.setState({ me: j.me, role: (j.role as any) || "editor", mySession: j.device || null, ...(j.owner !== undefined ? { owner: j.owner } : {}) });
  if (j.role === "owner" && !wasOwner) checkSecurity();
  set(ME_KEY, { me: j.me, role: j.role }, idb).catch(() => {});
  if (meChanged) publish();
  if (meChanged || first) flush(); // edits may have been waiting to know who is signed in
  // The person's language follows them across devices.
  if (isLang(j.lang) && j.lang !== lang() && !langLocal) {
    setLang(j.lang).then(() => pull(true)).catch(() => {});
    return true;
  }
  return false;
}

/* ---------- catch-up over HTTP ---------- */
let pulling: Promise<void> | null = null, pullAgain = false;
let needFull = false; // a full catch-up is owed (asked for, and not done yet)
let pullWait = 0, pullT: number | undefined; // > 0: the last catch-up failed and will be tried again
/** A failed catch-up is repeated until one works; while the app is hidden or offline it waits for wake(). */
const retryPull = () => { if (navigator.onLine && document.visibilityState === "visible") pull().catch(() => {}); };
/** full: fetch everything again (after a language change, to get that language's translations). */
export function pull(full = false): Promise<void> {
  if (signedOutNow) return Promise.resolve();
  needFull ||= full;
  if (pulling) { pullAgain = true; return pulling; } // a pull already running: go again after it
  const all = needFull;
  needFull = false;
  pulling = (async () => {
    const since = all ? 0 : seq, asked = lang(); // the language these texts come in
    // A request stuck on bad mobile internet mustn't block every later catch-up: give up and try again later.
    const r = await fetch(`/api/docs?since=${since}&lang=${lang()}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(since ? 20_000 : 60_000) });
    if (r.status === 401) { await signedOut(); return; }
    if (!r.ok) throw new Error("unavailable");
    const j = await r.json();
    if (signedOutNow) return;
    let changed = false;
    for (const d of j.docs as Doc[]) changed = apply(d, all) || changed;
    whoAmI(j); // after the docs: a new language's dictionary may have just arrived with them
    if (all) set(LANG_KEY, asked, idb).catch(() => {});
    if (j.seq > seq) seq = j.seq;
    if (changed) { persist(); publish(); } else persist();
    useApp.setState({ loaded: true, error: null, lastSync: Date.now() }); // after publish: "loaded" means the places are there
  })().then(() => {
    pullWait = 0; clearTimeout(pullT);
  }, (e) => {
    needFull ||= all;
    pullWait = Math.min(pullWait * 2 || 2000, 60_000);
    clearTimeout(pullT); pullT = window.setTimeout(retryPull, pullWait);
    throw e;
  }).finally(() => {
    pulling = null;
    if (pullAgain) { pullAgain = false; pull().catch(() => {}); }
  });
  return pulling;
}

/* ---------- outbox ---------- */
let flushing = false, flushAgain = false, flushRetry = 1000, flushT: number | undefined;
// Other tabs share the outbox: tell them when it changes.
const tabs = "BroadcastChannel" in window ? new BroadcastChannel("trip-map-outbox") : null;
async function reloadOutbox() {
  const s = await box.snapshot();
  if (signedOutNow) return;
  outbox = [...s.ops, ...adding];
  useApp.setState({ pending: outbox.length, rejected: s.rejected });
  publishSoon();
}
const boxChanged = () => { tabs?.postMessage(1); return reloadOutbox(); };
if (tabs) tabs.onmessage = () => { reloadOutbox().then(flush).catch(() => {}); };

/** Move a refused edit to the "Not saved" list (with the place's name, which it may not have any more). */
function refuse(op: Op, status: number, error: string, message?: string) {
  const name = op.body?.name ?? docs.get(pathOf(op.col, op.id))?.data?.name;
  return box.reject(op, { status, error, message, name: typeof name === "string" ? name : undefined });
}

/** Send one waiting edit. false: try again later (or signed out). */
async function send(op: Op): Promise<boolean> {
  const method = op.kind === "set" ? "PUT" : op.kind === "patch" ? "PATCH" : "DELETE";
  let r: Response;
  try {
    r = await fetch(`/api/doc/${op.col}/${encodeURIComponent(op.id)}`, {
      method, credentials: "same-origin",
      headers: op.body ? { "content-type": "application/json" } : undefined,
      body: op.body ? JSON.stringify(op.body) : undefined,
      signal: AbortSignal.timeout(30_000), // a stuck request would hold back every edit behind it
    });
  } catch { return false; } // offline or flaky: keep it queued
  if (r.status === 401) { await signedOut(); return false; }
  if (r.status >= 500 || r.status === 429 || r.status === 408 || r.status === 425) return false;
  const res = await r.json().catch(() => null);
  // An answer that isn't our API's (captive portal, proxy, firewall page): keep the edit and try again later.
  if (r.ok ? !res?.ok : !res?.error) return false;
  if (res.seq && res.data !== undefined) { apply({ col: op.col, id: op.id, seq: res.seq, deleted: !res.data, data: res.data }); persist(); }
  if (r.ok) await box.sent(op.key);
  else {
    await refuse(op, r.status, String(res.error), typeof res.message === "string" ? res.message : undefined);
    const why = r.status === 404 ? tk("That place was deleted on another phone, so your change wasn’t saved.")
      : r.status === 403 && res.error !== "owner_only" ? tk("You can only view this map, so your change wasn’t saved.") : tk("A change couldn’t be saved.");
    useApp.getState().toast(t(why));
  }
  return true;
}

/** May an edit made under a name be judged now? Not before the server has said who is signed in; and when another tab
 *  has since saved a different name, ask the server again first. */
async function sureWhoAmI() {
  const saved = ((await get(ME_KEY, idb).catch(() => undefined)) as { me?: string } | undefined)?.me;
  if (saved === useApp.getState().me) meRechecked = undefined;
  else if (meConfirmed && saved && saved !== meRechecked) { // (once per name, so failing storage can't make a loop)
    meRechecked = saved;
    meConfirmed = false;
    pull().catch(() => {});
  }
  return meConfirmed;
}

async function flush() {
  if (flushing) { flushAgain = true; return; } // the running one may already be past the last edit: look again after it
  if (signedOutNow || !navigator.onLine) return;
  flushing = true;
  let retry = false;
  try {
    await box.sending(async () => {
      while (!signedOutNow) {
        const op = await box.claim();
        if (!op) break;
        if (op.who && !(await sureWhoAmI())) break; // whoAmI() flushes again
        if (op.who && op.who !== useApp.getState().me) await refuse(op, 0, "other_person");
        else if (!(await send(op))) { retry = true; break; }
        await boxChanged();
      }
    });
    if (!retry) flushRetry = 1000;
  } catch { retry = true; } finally {
    flushing = false;
    if (flushAgain) { flushAgain = false; flush(); }
    else if (retry && !signedOutNow) { clearTimeout(flushT); flushT = window.setTimeout(flush, flushRetry); flushRetry = Math.min(flushRetry * 2, 30000); }
  }
}

/** Two waiting patches to the same doc as one. */
const joinPatches = (a: Data | undefined, b: Data | undefined): Data =>
  ({ ...a, ...b, ...(a?.tr && b?.tr ? { tr: joinTrPatches(a.tr as Data, b.tr as Data) } : {}) });

function queue(edit: Pick<Op, "kind" | "col" | "id" | "body">) {
  if (useApp.getState().role === "viewer") { useApp.getState().toast(t("You can only view this map.")); return; }
  if (edit.body) for (const k of Object.keys(edit.body)) if (UNSAFE.has(k)) delete edit.body[k];
  const op = { ...edit, at: Date.now(), who: useApp.getState().me || undefined };
  const now: Op = { ...op, key: "" };
  adding = [...adding, now];
  outbox = [...outbox, now]; publish(); // on screen at once; stored right after
  box.add(op, joinPatches).then(() => { adding = adding.filter((o) => o !== now); return boxChanged(); }).then(flush).catch(() => {});
}

export const db = {
  patchPlace: (id: string, fields: Data) => queue({ kind: "patch", col: "places", id, body: fields }),
  createPlace: (id: string, body: Data) => queue({ kind: "set", col: "places", id, body }),
  deletePlace: (id: string) => queue({ kind: "delete", col: "places", id }),
  // In another language than the original (English), the edit is saved as that language's translation.
  setBrief: (text: string, l: string | null = null) =>
    queue({ kind: "patch", col: "trip", id: "brief", body: l ? { tr: { [l]: { text } } } : { text } }),
  /* The "Not saved" list */
  retry: (key: string) => { box.retry(key, useApp.getState().me || undefined).then(boxChanged).then(flush).catch(() => {}); },
  discard: (key: string) => { box.discard(key).then(boxChanged).catch(() => {}); },
};

/* ---------- live socket ---------- */
/** Ping; a socket that doesn't answer within 10 s is closed (and so replaced, with a catch-up). */
function checkAlive(s: WebSocket) {
  if (s.readyState !== WebSocket.OPEN) return;
  try { s.send("ping"); } catch { s.close(); return; }
  clearTimeout(pongT);
  pongT = window.setTimeout(() => s.close(), 10000);
}
function connect() {
  clearTimeout(reconnectT);
  if (signedOutNow || !navigator.onLine) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`);
  ws = s;
  clearTimeout(connectT);
  connectT = window.setTimeout(() => { if (s.readyState === WebSocket.CONNECTING) s.close(); }, 8000); // stuck connecting
  s.onopen = () => {
    clearTimeout(connectT);
    wsBackoff = 1000;
    useApp.setState({ live: true });
    // Fill any gap while we were disconnected: the server's "hello" says whether there is one. (No hello: an older
    // live service, or a device without a session: catch up anyway.)
    clearTimeout(helloT);
    helloT = window.setTimeout(() => pull().catch(() => {}), 4000);
    flush();
    clearInterval(pingT);
    // Half-open sockets (Wi-Fi → mobile data) look alive forever: ping, and drop the socket if no pong comes back.
    // (Pings are answered by Cloudflare without running anything, so they cost no requests.)
    pingT = window.setInterval(() => checkAlive(s), 25000);
  };
  s.onmessage = (e) => {
    if (e.data === "pong") { clearTimeout(pongT); return; }
    let m: any; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === "hello") {
      clearTimeout(helloT);
      const behind = () => { if (!whoAmI(m) && m.seq > seq) pull().catch(() => {}); };
      if (pulling) pulling.then(behind, behind); else behind(); // a catch-up already under way may bring us level
      return;
    }
    if (m.type === "presence") { useApp.setState({ online: m.online, onlineDevices: m.devices || [] }); return; }
    if (m.type === "signedout") { signedOut(); return; }
    // Someone's role or language changed (maybe ours): the catch-up's "who am I" applies it at once.
    if (m.type === "people") { useApp.setState((st) => ({ peopleTick: st.peopleTick + 1 })); pull().catch(() => {}); return; }
    if (m.type === "security") {
      useApp.setState((st) => ({ peopleTick: st.peopleTick + 1 }));
      if (useApp.getState().role === "owner") { checkSecurity(); useApp.getState().toast(t("🔒 A link was refused on a new device. See Admin → History.")); }
      return;
    }
    if (m.type !== "doc") return;
    const fresh = apply({ col: m.col, id: m.id, seq: m.seq, deleted: m.deleted, data: m.data });
    if (m.seq === seq + 1) seq = m.seq;             // contiguous: safe to advance
    else if (m.seq > seq) pull().catch(() => {});    // gap: fetch what we missed (seq advances when that completes)
    if (fresh) {
      persist(); publishSoon();
      useApp.setState({ lastSync: Date.now() });
      useApp.getState().onRemote(m);
    }
  };
  s.onclose = () => {
    if (ws !== s) return; // an old socket, already replaced: the timers and state now belong to the new one
    ws = null;
    clearTimeout(helloT); clearInterval(pingT); clearTimeout(pongT); clearTimeout(connectT);
    useApp.setState({ live: false, online: [] });
    if (signedOutNow) return;
    reconnectT = window.setTimeout(connect, wsBackoff);
    wsBackoff = Math.min(wsBackoff * 2, 30000);
  };
  s.onerror = () => { try { s.close(); } catch {} };
}

/* ---------- start ---------- */
export async function start() {
  // Ask the browser not to throw away this site's storage (the saved trip and unsent edits) when space runs low.
  navigator.storage?.persist?.().catch(() => {});
  try {
    await moveOldCopy().catch(() => {});
    const [d, s, me, dl] = await Promise.all([get(DOCS_KEY, idb), get(SEQ_KEY, idb), get(ME_KEY, idb), get(LANG_KEY, idb)]);
    if (dl !== lang()) needFull = true; // saved copy has another language's translations
    if (Array.isArray(d)) for (const x of d as Doc[]) docs.set(pathOf(x.col, x.id), x);
    if (typeof s === "number") seq = s;
    if (me && typeof me === "object") useApp.setState({ me: (me as any).me, role: (me as any).role || "editor" });
  } catch { /* private mode etc.: run from the network only */ }
  try {
    // Edits still waiting from an earlier version of the app (one array): one record each.
    const old = await get(OUT_KEY, idb);
    if (Array.isArray(old) && await box.adopt(old as Op[])) await del(OUT_KEY, idb);
  } catch {}
  await reloadOutbox().catch(() => {});
  if (docs.size) { publish(); useApp.setState({ loaded: true }); }

  if (docs.size && !needFull && seq > 0) {
    // A saved copy is on screen already: open the live connection, whose "hello" says whether anything changed
    // (most starts then cost that one request). If it can't connect, catch up over HTTP.
    connect();
    window.setTimeout(() => { if (!useApp.getState().live && !pulling && navigator.onLine) pull().catch(() => {}); }, 8000);
  } else {
    try { await pull(); } catch {
      if (!docs.size) useApp.setState({ error: navigator.onLine ? t("Can’t reach the map right now. Retrying…") : t("You’re offline and this phone has no saved copy yet.") });
    }
    connect();
  }
  flush();

  // Back in the app. Every request counts toward the free daily limit, so: one check however many events fire
  // (focus and visibilitychange come together), and no catch-up when the live socket is still alive (nothing was
  // missed). A socket that died in the background is replaced, and the new one catches up when it opens.
  let wakeT: number | undefined;
  const wake = () => { clearTimeout(wakeT); wakeT = window.setTimeout(wakeNow, 300); };
  const wakeNow = () => {
    if (document.visibilityState !== "visible" || signedOutNow) return;
    flush();
    if (pullWait && navigator.onLine) pull().catch(() => {}); // a catch-up failed: now
    if (ws?.readyState === WebSocket.OPEN) { checkAlive(ws); return; }
    connect();
    // The live service unreachable (or the phone offline): catch up over HTTP instead.
    window.setTimeout(() => { if (!useApp.getState().live && navigator.onLine) pull().catch(() => {}); }, 8000);
  };
  document.addEventListener("visibilitychange", wake);
  // Dated stays: on check-in day the home moves to the next stay (checked when the app comes back, and hourly).
  let day = tripToday();
  const newDay = () => { const d = tripToday(); if (d !== day) { day = d; publish(); } };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") newDay(); });
  window.setInterval(newDay, 3_600_000);
  addEventListener("online", () => { wsBackoff = 1000; flushRetry = 1000; wake(); });
  addEventListener("focus", wake);
  // Safety net if the live socket stays down: catch up slowly while the app is on screen.
  setInterval(() => { if (!useApp.getState().live && navigator.onLine && document.visibilityState === "visible") pull().catch(() => {}); }, 60_000);
}

/* ---------- photos ---------- */
async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try { return await createImageBitmap(file); } catch { /* older Safari: fall back to an <img> */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
/** Resized to fit `max` px, as WebP (much smaller than JPEG at the same look); browsers that can't write WebP give JPEG. */
function encode(src: ImageBitmap | HTMLImageElement, max: number, q: number): Promise<Blob> {
  const w = "naturalWidth" in src ? src.naturalWidth : src.width, h = "naturalHeight" in src ? src.naturalHeight : src.height;
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  const as = (type: string) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));
  return (async () => {
    let b = await as("image/webp");
    if (!b || b.type !== "image/webp") b = await as("image/jpeg"); // (asked for WebP, got PNG: no WebP encoder)
    c.width = c.height = 0;
    if (!b) throw new Error("encode");
    return b;
  })();
}
export async function uploadPhoto(file: File): Promise<string> {
  if (!navigator.onLine) throw Object.assign(new Error("offline"), { code: "offline" });
  const img = await decode(file); // decoded once, drawn twice (less memory on iPhones)
  const full = await encode(img, 1600, 0.82), small = await encode(img, 256, 0.75);
  if ("close" in img) img.close();
  const fd = new FormData();
  fd.append("full", new File([full], "full", { type: full.type }));
  fd.append("small", new File([small], "small", { type: small.type }));
  const r = await fetch("/api/upload", { method: "POST", body: fd, credentials: "same-origin" });
  if (r.status === 413) throw Object.assign(new Error("too_large"), { code: "too_large" });
  if (!r.ok) throw new Error("upload failed");
  return (await r.json()).id as string;
}

/* ---------- history ---------- */
export type Entry = { id: number; at: number; who: string; action: string; col: string; doc_id: string; name: string; version: number; restorable: boolean; changes: Record<string, [unknown, unknown]> };
export async function fetchActivity(params: Record<string, string | number | undefined>): Promise<Entry[]> {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  const r = await fetch(`/api/activity?${q}`, { credentials: "same-origin", cache: "no-store" });
  if (!r.ok) throw new Error("unavailable");
  return r.json();
}
export async function restoreEntry(entry: number) {
  const r = await fetch("/api/restore", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ entry }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "failed");
  pull().catch(() => {});
  return j;
}

/* ---------- language ---------- */
let langLocal = false; // chosen on this device during this session: don't let a stale server value override it
export async function chooseLang(l: string) {
  if (!isLang(l)) return;
  langLocal = true;
  await setLang(l);
  lastStrings = null; publish();
  pull(true).catch(() => {}); // this language's translations (and its dictionary)
  api("/api/me", { lang: l }).catch(() => {}); // saved to the person, so their other devices follow
}

/* ---------- "meet here" pins (online only) ---------- */
async function meetCall(method: "POST" | "DELETE", path: string, body?: unknown) {
  const r = await fetch(path, { method, credentials: "same-origin", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw Object.assign(new Error(j.error || "failed"), { code: j.error });
  pull().catch(() => {});
  return j;
}
export const meet = {
  share: (lat: number, lng: number, note: string, hours: number) => meetCall("POST", "/api/meet", { lat, lng, note, hours }),
  remove: (id: string) => meetCall("DELETE", `/api/meet?id=${encodeURIComponent(id)}`),
};

/* ---------- security alerts (owner) ---------- */
const SEC_KEY = "pt.secSeen";
const secSeen = () => { try { return Number(localStorage.getItem(SEC_KEY)) || 0; } catch { return 0; } };
let secTop = 0;
/** Refused sign-ins since the owner last looked (the badge on the admin button). */
export async function checkSecurity() {
  try {
    const r = await fetchActivity({ kind: "access", limit: 50 });
    secTop = Math.max(secTop, r[0]?.id || 0);
    const seen = secSeen();
    useApp.setState({ secUnseen: seen ? r.filter((e) => e.action === "blocked" && e.id > seen).length : 0 });
    if (!seen && secTop) try { localStorage.setItem(SEC_KEY, String(secTop)); } catch {} // first time: start from now
  } catch {}
}
export function markSecuritySeen(top?: number) {
  const v = Math.max(top || 0, secTop);
  if (v) try { localStorage.setItem(SEC_KEY, String(v)); } catch {}
  useApp.setState({ secUnseen: 0 });
}

/* ---------- trip settings (owner) ---------- */
/** The trip's settings as stored (doc trip/config), for the owner's settings screen. */
export const rawTripConfig = (): Data => ({ ...((docs.get(pathOf("trip", "config"))?.data as Data | null) || {}) });
/** Save trip settings (online only): patch = merge (null removes a setting), replace = the whole settings. The server
 *  checks them; a problem comes back as an error whose message says what's wrong. */
export async function saveTripConfig(body: Data, replace = false) {
  const r = await fetch("/api/doc/trip/config", { method: replace ? "PUT" : "PATCH", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw Object.assign(new Error(j.message || j.error || "failed"), { code: j.error, detail: j.message || null });
  await pull().catch(() => {});
  return j;
}

/* ---------- people ---------- */
export type Device = { id: string; person_id: string; created_at: number; last_seen: number | null; device: string | null; place: string | null };
export type Stats = {
  people: { id: string; name: string; role: string; max_devices: number; devices: number; last_active: number | null }[];
  edits: { who: string; changes: number; added: number; deleted: number; last: number }[];
  places: { total: number; done: number; must: number; to_book: number; booked: number; claude: number; photos: number };
  cats: { cat: string; n: number; done: number }[];
  days: { day: string; changes: number; signins: number; blocked: number }[];
  media: { photos: number; tiles: number }; dbBytes: number | null; dbLimit: number;
};
export type Person = { id: string; name: string; role: string; lang?: string; max_devices?: number; created_at?: number; created_by?: string | null; revoked_at?: number | null; devices?: Device[] };
async function api(path: string, body?: unknown) {
  const r = await fetch(path, { method: body ? "POST" : "GET", credentials: "same-origin", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "failed"), { code: j.error });
  return j;
}
export const people = {
  list: () => api("/api/people") as Promise<Person[]>,
  add: (name: string, role: string, lang: string, max_devices = 2) => api("/api/people", { name, role, lang, max_devices }) as Promise<{ person: Person; link: string }>,
  rename: (id: string, name: string) => api(`/api/people/${encodeURIComponent(id)}`, { action: "rename", name }),
  restore: (id: string) => api(`/api/people/${encodeURIComponent(id)}`, { action: "restore" }) as Promise<{ link: string }>,
  lockdown: (mine: boolean, claude: boolean) => api("/api/admin/lockdown", { mine, claude }) as Promise<{ links: { id: string; name: string; role: string; link: string }[]; signedOut: number }>,
  stats: () => api("/api/admin/stats") as Promise<Stats>,
  strings: (lang: string) => api(`/api/admin/strings?lang=${encodeURIComponent(lang)}`) as Promise<{ lang: string; name: string | null; strings: Record<string, string>; keys: string[] }>,
  saveStrings: (lang: string, strings: Record<string, string>, name?: string) => api("/api/admin/strings", { lang, strings, ...(name ? { name } : {}) }).then((r) => { pull(true).catch(() => {}); return r; }),
  setMaxDevices: (id: string, max: number) => api(`/api/people/${encodeURIComponent(id)}`, { action: "devices", max }),
  setLang: (id: string, lang: string) => api(`/api/people/${encodeURIComponent(id)}`, { action: "lang", lang }),
  newLink: (id: string, signout = false) => api(`/api/people/${encodeURIComponent(id)}`, { action: "link", signout }) as Promise<{ link: string }>,
  revoke: (id: string) => api(`/api/people/${encodeURIComponent(id)}`, { action: "revoke" }),
  signOutAll: (id: string) => api(`/api/people/${encodeURIComponent(id)}`, { action: "signout" }),
  signOutDevice: (id: string, device: string) => api(`/api/people/${encodeURIComponent(id)}`, { action: "signout-device", device }),
  setRole: (id: string, role: string) => api(`/api/people/${encodeURIComponent(id)}`, { action: "role", role }),
};
