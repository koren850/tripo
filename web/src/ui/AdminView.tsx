// Admin (the trip owner only): one place to run the trip. People (add with a role and language, new links that make the
// old one say "expired", sign-outs, removal), every signed-in device and who is online, the full history (anything can
// be brought back), and the trip's settings. The server checks the owner role on every one of these actions.
import { useCallback, useEffect, useState } from "react";
import { useApp, useDraft, type AdminTab } from "../data/store";
import { HERE } from "../data/here";
import { Clash } from "./Clash";
import { people, rawTripConfig, saveTripConfig, tripConfigVersion, type Person, type Stats } from "../data/sync";
import { BackBtn } from "./views";
import PeopleBody from "./PeopleView";
import { ago, sure, tripKeys } from "./people";
import ActivityBody from "./ActivityView";
import CategoryEditor from "./CategoryEditor";
import { personColor } from "../lib/places";
import { tk, tn, useT, t as tt, locale } from "../i18n";
import { BRAND } from "../../../lib/brand.js";
import { catName } from "../lib/places";

const TABS: [AdminTab, string][] = [["people", tk("People")], ["online", tk("Devices")], ["history", tk("History")], ["stats", tk("Stats")], ["cats", tk("Categories")], ["langs", tk("Languages")], ["trip", tk("Settings")]];

export function AdminHead() {
  const t = useT();
  return <><BackBtn label={t("Places")} /><h2 style={{ textAlign: "right" }}>{t("Admin")}</h2></>;
}

export default function AdminBody() {
  const t = useT();
  const role = useApp((s) => s.role), tab = useApp((s) => s.adminTab);
  if (role !== "owner") return <div className="status">{t("Only the trip owner can open this.")}</div>;
  return (
    <div className="admin">
      <nav className="seg wide admintabs" aria-label={t("Admin")}>
        {TABS.map(([k, l]) => <button key={k} id={`at-${k}`} aria-pressed={tab === k} onClick={() => useApp.setState({ adminTab: k })}>{t(l)}</button>)}
      </nav>
      {tab === "people" && <PeopleBody />}
      {tab === "online" && <Devices />}
      {tab === "history" && <ActivityBody />}
      {tab === "stats" && <StatsBody />}
      {tab === "cats" && <CategoryEditor />}
      {tab === "langs" && <Languages />}
      {tab === "trip" && <TripSettings />}
    </div>
  );
}

/** Every signed-in device, online ones first, with a sign-out button. */
function Devices() {
  const t = useT();
  const online = useApp((s) => s.onlineDevices), mine = useApp((s) => s.mySession), tick = useApp((s) => s.peopleTick);
  const [list, setList] = useState<Person[] | null>(null), [err, setErr] = useState(false);
  const load = useCallback(() => people.list().then((l) => { setList(l); setErr(false); }).catch(() => setErr(true)), []);
  useEffect(() => { load(); }, [load, tick]);
  if (err) return <div className="status">{navigator.onLine ? tt("Couldn’t load people.") : tt("People needs a connection.")}</div>;
  if (!list) return <div className="status">{t("Loading…")}</div>;
  const devs = list.filter((p) => !p.revoked_at && p.role !== "assistant")
    .flatMap((p) => (p.devices || []).map((d) => ({ p, d, on: online.includes(d.id) })))
    .sort((a, b) => +b.on - +a.on || (b.d.last_seen || 0) - (a.d.last_seen || 0));
  const n = devs.filter((x) => x.on).length;
  const out = async (p: Person, id: string, name: string) => {
    try { await people.signOutDevice(p.id, id); useApp.getState().toast(t("Signed out {device}", { device: name })); load(); }
    catch { useApp.getState().toast(t("That didn’t work. Try again.")); }
  };
  return (
    <>
      <p className="small">{n ? tn(n, "{n} device online now", "{n} devices online now") : t("Nobody is online right now.")} {t("A signed-out device needs a new invitation, or a code from another device of that person.")}</p>
      {!devs.length && <div className="empty">{t("No devices signed in.")}</div>}
      <ul className="devs">
        {devs.map(({ p, d, on }) => (
          <li key={d.id}>
            <span className={`dot${on ? " on" : ""}`} aria-label={on ? t("online") : t("offline")} />
            <span className="dname"><span className="achip" style={{ background: personColor(p.id) || undefined }}>{p.name}</span> {d.device || t("Device")}{d.place ? ` · ${d.place}` : ""}<br />
              <span className="small">{t("signed in {when} · active {active}", { when: ago(d.created_at), active: on ? t("now") : ago(d.last_seen) })}</span></span>
            {d.id !== mine ? <button className="btn small-btn" onClick={() => out(p, d.id, d.device || t("Device"))}>{t("Sign out")}</button> : <span className="small">{t("this device")}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

type Raw = Record<string, unknown>;
/** The settings that have a field of their own, as the form shows them, and back. Empty: the default (null removes it). */
const formOf = (raw: Raw) => {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return { title: str(raw.title), city: str(raw.city), start: str(raw.start), end: str(raw.end), tz: str(raw.tz), travel: raw.travel === "drive" || raw.travel === "hike" ? raw.travel : "walk", units: raw.units === "mi" ? "mi" : "km", mapStyle: raw.mapStyle === "topo" ? "topo" : "streets", idleDays: Number.isInteger(raw.idleDays) ? String(raw.idleDays) : "0" };
};
const configOf = (f: ReturnType<typeof formOf>): Raw => {
  const v = (s: string) => s.trim() || null;
  return { title: v(f.title), city: v(f.city), start: v(f.start), end: v(f.end), tz: v(f.tz), travel: f.travel === "walk" ? null : f.travel, units: f.units === "mi" ? "mi" : null, mapStyle: f.mapStyle === "topo" ? "topo" : null,
    idleDays: f.idleDays.trim() === "" || Number(f.idleDays) === 0 ? null : Number(f.idleDays) };
};
/** The trip's settings: the common ones as a form, everything else as the raw settings (checked by the server). */
function TripSettings() {
  const t = useT();
  const toast = useApp.getState().toast, trip = useApp((s) => s.trip);
  const pretty = (raw: Raw) => JSON.stringify(raw, null, 2);
  // from: the settings both editors started from. clash: someone else has changed them since (what to do to save these anyway).
  const [from, setFrom] = useState(() => ({ raw: rawTripConfig(), version: tripConfigVersion() })), [clash, setClash] = useState<(() => void) | null>(null);
  const [f, setF] = useState(() => formOf(from.raw)), [json, setJson] = useState(() => pretty(from.raw));
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const begin = (raw = rawTripConfig(), version = tripConfigVersion()) => { setFrom({ raw, version }); setF(formOf(raw)); setJson(pretty(raw)); setErr(null); setClash(null); };
  const was = configOf(formOf(from.raw)), now = configOf(f), changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k]));
  useEffect(() => { if (!busy && !Object.keys(changed).length && json === pretty(from.raw)) begin(); }, [trip]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (body: Raw, replace: boolean, over = from.version) => {
    setBusy(true); setErr(null); setClash(null);
    try { const j = await saveTripConfig(body, over, replace); toast(t("Saved")); begin(j.data, j.version); }
    catch (e: any) {
      if (e.code === "conflict") setClash(() => () => save(body, replace, e.current.version));
      else setErr(e.detail ? t("Not saved: {why}", { why: e.detail }) : navigator.onLine ? t("That didn’t work. Try again.") : t("Saving settings needs a connection."));
    }
    finally { setBusy(false); }
  };
  return (
    <>
      <form className="form" id="tripSettings" onSubmit={(e) => {
        e.preventDefault();
        if (Object.keys(changed).length) save(changed, false); else toast(t("Saved"));
      }}>
        <label>{t("Trip name")}<input value={f.title} onChange={set("title")} maxLength={60} placeholder={BRAND.name} /></label>
        <label>{t("City")}<input value={f.city} onChange={set("city")} maxLength={60} /></label>
        <div className="row">
          <label>{t("From")}<input type="date" value={f.start} onChange={set("start")} /></label>
          <label>{t("To")}<input type="date" value={f.end} onChange={set("end")} /></label>
        </div>
        <label>{t("Time zone")}<input value={f.tz} onChange={set("tz")} placeholder="Europe/Lisbon" autoCapitalize="off" spellCheck={false} /></label>
        <div className="row">
          <label>{t("Distances")}<select value={f.travel} onChange={set("travel")}><option value="walk">{t("Walking")}</option><option value="drive">{t("Driving")}</option><option value="hike">{t("Hiking (distance only)")}</option></select></label>
          <label>{t("Units")}<select value={f.units} onChange={set("units")}><option value="km">km</option><option value="mi">mi</option></select></label>
          <label>{t("Map")}<select id="s-mapstyle" value={f.mapStyle} onChange={set("mapStyle")}><option value="streets">{t("Streets")}</option><option value="topo">{t("Topographic (paths and peaks, no contour lines)")}</option></select></label>
        </div>
        <label>{t("Sign out devices unused for (days, 0 = never)")}<input type="number" inputMode="numeric" min={0} max={365} value={f.idleDays} onChange={set("idleDays")} /></label>
        <button className="btn primary" disabled={busy}>{t("Save")}</button>
      </form>
      {err && <p className="small warn" role="alert">{err}</p>}
      {clash && <Clash mine={clash} theirs={() => begin()} />}
      <details className="srcs advanced">
        <summary>{t("All settings (advanced)")}</summary>
        <p className="small">{t("Map area, offline map, categories, filters and names per language. Every change is checked before it’s saved.")}</p>
        <textarea id="cfgJson" value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} style={{ minHeight: "45vh", fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => {
            let o: unknown;
            try { o = JSON.parse(json); } catch { setErr(t("That isn’t valid JSON.")); return; }
            if (!o || typeof o !== "object" || Array.isArray(o)) { setErr(t("That isn’t valid JSON.")); return; }
            save(o as Raw, true);
          }}>{t("Save all settings")}</button>
          <button className="btn" onClick={() => begin()}>{t("Undo my edits")}</button>
        </div>
      </details>
    </>
  );
}

const fmtDate = (ms: number | null) => (ms ? new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(ms)) : "–");

/** Numbers about the trip: places, who is active and how much they changed, changes per day, storage. */
function StatsBody() {
  const t = useT();
  const tick = useApp((s) => s.peopleTick), lastSync = useApp((s) => s.lastSync);
  const [s, setS] = useState<Stats | null>(null), [err, setErr] = useState(false);
  const [room, setRoom] = useState(false), [busy, setBusy] = useState(false), toast = useApp.getState().toast;
  const load = useCallback(() => people.stats().then((x) => { setS(x); setErr(false); }).catch(() => setErr(true)), []);
  useEffect(() => { load(); }, [load, tick, lastSync]);
  const mb = (b: number) => (b / 1048576).toFixed(1);
  const work = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); setRoom(false); await load(); } catch (e: any) { if (e.code !== "dismissed") toast(t("That didn’t work. Try again.")); } finally { setBusy(false); }
  };
  const free = () => work(async () => { const { freed } = await sure(tripKeys(HERE.id), people.freeSpace); toast(t("{n} MB are free again", { n: mb(freed) })); });
  if (err) return <div className="status">{navigator.onLine ? t("That didn’t work. Try again.") : t("People needs a connection.")}</div>;
  if (!s) return <div className="status">{t("Loading…")}</div>;
  const p = s.places, max = Math.max(1, ...s.days.map((d) => d.changes));
  const edits = new Map(s.edits.map((e) => [e.who_id, e]));
  const card = (n: number, l: string) => <div><b>{n ?? 0}</b><span>{l}</span></div>;
  return (
    <div className="stats">
      <h4>{t("Places")}</h4>
      <div className="cards">
        {card(p.total, t("places"))}{card(p.done, t("✓ done"))}{card(p.must, t("★ wishlist"))}{card(p.to_book, t("to book"))}{card(p.booked, t("booked"))}{card(p.assistant, t("✨ Claude picks"))}
      </div>
      <table><thead><tr><th>{t("Category")}</th><th className="n">{t("places")}</th><th className="n">{t("✓ done")}</th></tr></thead>
        <tbody>{s.cats.map((c) => <tr key={c.cat}><td>{catName(c.cat)}</td><td className="n">{c.n}</td><td className="n">{c.done || 0}</td></tr>)}</tbody></table>
      <h4>{t("People")}</h4>
      <table><thead><tr><th>{t("Name")}</th><th className="n">{t("Devices")}</th><th>{t("Last active")}</th><th className="n">{t("Changes")}</th></tr></thead>
        <tbody>{s.people.map((x) => { const e = edits.get(x.id), bot = x.role === "assistant"; return (
          <tr key={x.id}><td>{x.name}</td><td className="n">{bot ? "–" : `${x.devices}/${x.max_devices}`}</td><td>{bot ? fmtDate(e?.last ?? null) : fmtDate(x.last_active)}</td>
            <td className="n">{e ? e.changes : 0}{e?.added ? ` (+${e.added})` : ""}</td></tr>); })}</tbody></table>
      <h4>{t("Last 14 days")}</h4>
      <div className="bars" aria-hidden="true">{s.days.map((d) => <i key={d.day} className={d.blocked ? "blk" : ""} style={{ height: `${(d.changes / max) * 100}%` }} title={`${d.day}: ${d.changes}`} />)}</div>
      <p className="small">{t("{c} changes · {s} sign-ins · {b} refused devices", { c: String(s.days.reduce((a, d) => a + d.changes, 0)), s: String(s.days.reduce((a, d) => a + (d.signins || 0), 0)), b: String(s.days.reduce((a, d) => a + (d.blocked || 0), 0)) })}</p>
      <h4>{t("Storage")}</h4>
      <p className="small">{t("This trip uses {used} MB of the {max} MB it may.", { used: mb(s.bytes), max: mb(s.limit) })} {tn(s.photos, "{n} photo", "{n} photos")}</p>
      <div className="meter"><i style={{ width: `${Math.min(100, (s.bytes / s.limit) * 100)}%` }} /></div>
      {s.bytes > 0.8 * s.limit && <p className="small warn" id="nearlyFull">{t("The trip is nearly full. When it is, the oldest versions in the history make room by themselves, and then nothing new can be added.")}</p>}
      {room ? (
        <div className="rollbox">
          <p>{t("Deleted places, older versions of every place and of the trip info, and the photos only they show are removed for good: they can’t be brought back. What is on the map now stays, and so does the list of who changed what.")}</p>
          <div className="row"><button className="btn danger" id="roomYes" disabled={busy} onClick={free}>{t("Remove them for good")}</button><button className="btn" onClick={() => setRoom(false)}>{t("Cancel")}</button></div>
        </div>
      ) : <button className="btn" id="room" onClick={() => setRoom(true)}>{t("Make room…")}</button>}
      {s.importing && (
        <div className="rollbox" id="importing">
          <p>{t("An import into this trip has not finished, so nothing can be changed. Run it again with the same file, or cancel it: the trip is then as it was before.")}</p>
          <button className="btn danger" id="importCancel" disabled={busy} onClick={() => work(async () => { await people.cancelImport(); toast(t("The import was cancelled")); })}>{t("Cancel the import")}</button>
        </div>
      )}
      <p className="small">{t("Daily requests (free plan: 100,000 a day) are shown in the Cloudflare dashboard, not here.")}</p>
    </div>
  );
}

/** The interface in other languages: translate missing texts, fix any, or add a language. */
function Languages() {
  const t = useT();
  const LANGS = useApp((s) => s.langs).filter((l) => l.code !== "en");
  const [lang, setLang] = useState(LANGS[0]?.code || ""), [adding, setAdding] = useState(LANGS.length === 0);
  const [code, setCode] = useState(""), [name, setName] = useState("");
  const [data, setData] = useState<{ strings: Record<string, string>; keys: string[] } | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({}), [onlyMissing, setOnlyMissing] = useState(true), [q, setQ] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const toast = useApp.getState().toast;
  useEffect(() => { if (!lang || adding) return; let live = true; setData(null); setEdits({}); people.strings(lang).then((d) => { if (live) setData(d); }).catch(() => { if (live) setErr(t("That didn’t work. Try again.")); }); return () => { live = false; }; }, [lang, adding]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setBusy(true); setErr(null);
    try { await people.saveStrings(lang, edits); toast(t("Saved")); setData((d) => d && { ...d, strings: { ...d.strings, ...edits } }); setEdits({}); }
    catch (e: any) { setErr(e.message || t("That didn’t work. Try again.")); } finally { setBusy(false); }
  };
  const add = async () => {
    const c = code.trim(), n = name.trim(); if (!c || !n) return;
    setBusy(true); setErr(null);
    try { await people.saveStrings(c, {}, n); toast(t("Added {name}", { name: n })); setAdding(false); setLang(c); setCode(""); setName(""); }
    catch { setErr(t("Use a language code like de or pt-BR, and its name in that language.")); } finally { setBusy(false); }
  };
  useDraft(Object.keys(edits).length > 0);
  if (adding) return (
    <form className="form langs" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <p className="small">{t("Add a language: its code (like de, fr or pt-BR) and its name in that language. Then translate its texts here, or ask Claude to.")}</p>
      <div className="row"><label>{t("Code")}<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="de" autoCapitalize="off" maxLength={10} /></label>
        <label>{t("Name")}<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Deutsch" maxLength={40} /></label></div>
      {err && <p className="small warn">{err}</p>}
      <div className="row"><button className="btn primary" disabled={busy || !code.trim() || !name.trim()}>{t("Add language")}</button>{LANGS.length > 0 && <button type="button" className="btn" onClick={() => setAdding(false)}>{t("Cancel")}</button>}</div>
    </form>
  );
  const nq = q.trim().toLowerCase();
  const keys = data ? data.keys.filter((k) => (!onlyMissing || !data.strings[k] || k in edits) && (!nq || k.toLowerCase().includes(nq) || (data.strings[k] || "").toLowerCase().includes(nq))) : [];
  const missing = data ? data.keys.filter((k) => !data.strings[k]).length : 0;
  return (
    <div className="langs">
      <div className="row">
        <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t("Language")}>{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
        <button className="btn small-btn" onClick={() => setAdding(true)}>{t("Add language")}</button>
      </div>
      {!data ? <div className="status">{err || t("Loading…")}</div> : <>
        <p className="small">{missing ? tn(missing, "{n} text not translated yet", "{n} texts not translated yet") : t("Everything is translated.")} {t("Keep {placeholders} as they are.")}</p>
        <div className="row">
          <input type="search" className="asearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search texts…")} aria-label={t("Search texts…")} />
          <label className="small"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> {t("Missing only")}</label>
        </div>
        {keys.slice(0, 200).map((k) => (
          <div key={k} className={`srow${data.strings[k] ? "" : " miss"}`}>
            <span className="en">{k}</span>
            <input value={k in edits ? edits[k] : data.strings[k] || ""} onChange={(e) => setEdits({ ...edits, [k]: e.target.value })} lang={lang} />
          </div>
        ))}
        {keys.length > 200 && <p className="small">{t("Showing 200 of {n}: search to find others.", { n: String(keys.length) })}</p>}
        {err && <p className="small warn">{err}</p>}
        <button className="btn primary" style={{ position: "sticky", bottom: 8, width: "100%", marginTop: 8 }} disabled={busy || !Object.keys(edits).length} onClick={save}>
          {Object.keys(edits).length ? tn(Object.keys(edits).length, "Save {n} change", "Save {n} changes") : t("Save")}</button>
      </>}
    </div>
  );
}
