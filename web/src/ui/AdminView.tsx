// Admin (the trip owner only): one place to run the trip. People (add with a role and language, new links that make the
// old one say "expired", sign-outs, removal), every signed-in device and who is online, the full history (anything can
// be brought back), and the trip's settings. The server checks the owner role on every one of these actions.
import { useCallback, useEffect, useState } from "react";
import { useApp, type AdminTab } from "../data/store";
import { people, rawTripConfig, saveTripConfig, type Person } from "../data/sync";
import { BackBtn } from "./views";
import PeopleBody, { ago } from "./PeopleView";
import ActivityBody from "./ActivityView";
import { personColor } from "../lib/places";
import { tk, tn, useT, t as tt } from "../i18n";

const TABS: [AdminTab, string][] = [["people", tk("People")], ["online", tk("Devices")], ["history", tk("History")], ["trip", tk("Trip settings")]];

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
  const devs = list.filter((p) => !p.revoked_at && p.role !== "claude")
    .flatMap((p) => (p.devices || []).map((d) => ({ p, d, on: online.includes(d.id) })))
    .sort((a, b) => +b.on - +a.on || (b.d.last_seen || 0) - (a.d.last_seen || 0));
  const n = devs.filter((x) => x.on).length;
  const out = async (p: Person, id: string, name: string) => {
    try { await people.signOutDevice(p.id, id); useApp.getState().toast(t("Signed out {device}", { device: name })); load(); }
    catch { useApp.getState().toast(t("That didn’t work. Try again.")); }
  };
  return (
    <>
      <p className="small">{n ? tn(n, "{n} device online now", "{n} devices online now") : t("Nobody is online right now.")} {t("A signed-out device needs its person’s link again.")}</p>
      {!devs.length && <div className="empty">{t("No devices signed in.")}</div>}
      <ul className="devs">
        {devs.map(({ p, d, on }) => (
          <li key={d.id}>
            <span className={`dot${on ? " on" : ""}`} aria-label={on ? t("online") : t("offline")} />
            <span className="dname"><span className="achip" style={{ background: personColor(p.name) || undefined }}>{p.name}</span> {d.device || t("Device")}{d.place ? ` · ${d.place}` : ""}<br />
              <span className="small">{t("signed in {when} · active {active}", { when: ago(d.created_at), active: on ? t("now") : ago(d.last_seen) })}</span></span>
            {d.id !== mine ? <button className="btn small-btn" onClick={() => out(p, d.id, d.device || t("Device"))}>{t("Sign out")}</button> : <span className="small">{t("this device")}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The trip's settings: the common ones as a form, everything else as the raw settings (checked by the server). */
function TripSettings() {
  const t = useT();
  const toast = useApp.getState().toast;
  const raw = rawTripConfig();
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const [f, setF] = useState({ title: str(raw.title), city: str(raw.city), start: str(raw.start), end: str(raw.end), tz: str(raw.tz), travel: raw.travel === "drive" ? "drive" : "walk", units: raw.units === "mi" ? "mi" : "km" });
  const [json, setJson] = useState(() => JSON.stringify(raw, null, 2));
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); toast(t("Saved")); setJson(JSON.stringify(rawTripConfig(), null, 2)); }
    catch (e: any) { setErr(e.detail ? t("Not saved: {why}", { why: e.detail }) : navigator.onLine ? t("That didn’t work. Try again.") : t("Saving settings needs a connection.")); }
    finally { setBusy(false); }
  };
  const v = (s: string) => s.trim() || null; // empty: back to the default
  return (
    <>
      <form className="form" id="tripSettings" onSubmit={(e) => {
        e.preventDefault();
        save(() => saveTripConfig({ title: v(f.title), city: v(f.city), start: v(f.start), end: v(f.end), tz: v(f.tz), travel: f.travel === "drive" ? "drive" : null, units: f.units === "mi" ? "mi" : null }));
      }}>
        <label>{t("Trip name")}<input value={f.title} onChange={set("title")} maxLength={60} placeholder="Trip map" /></label>
        <label>{t("City")}<input value={f.city} onChange={set("city")} maxLength={60} /></label>
        <div className="row">
          <label>{t("From")}<input type="date" value={f.start} onChange={set("start")} /></label>
          <label>{t("To")}<input type="date" value={f.end} onChange={set("end")} /></label>
        </div>
        <label>{t("Time zone")}<input value={f.tz} onChange={set("tz")} placeholder="Europe/Lisbon" autoCapitalize="off" spellCheck={false} /></label>
        <div className="row">
          <label>{t("Distances")}<select value={f.travel} onChange={set("travel")}><option value="walk">{t("Walking")}</option><option value="drive">{t("Driving")}</option></select></label>
          <label>{t("Units")}<select value={f.units} onChange={set("units")}><option value="km">km</option><option value="mi">mi</option></select></label>
        </div>
        <button className="btn primary" disabled={busy}>{t("Save")}</button>
      </form>
      {err && <p className="small warn" role="alert">{err}</p>}
      <details className="srcs advanced">
        <summary>{t("All settings (advanced)")}</summary>
        <p className="small">{t("Map area, offline map, categories, filters and names per language. Every change is checked before it’s saved.")}</p>
        <textarea id="cfgJson" value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} style={{ minHeight: "45vh", fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => {
            let o: unknown;
            try { o = JSON.parse(json); } catch { setErr(t("That isn’t valid JSON.")); return; }
            if (!o || typeof o !== "object" || Array.isArray(o)) { setErr(t("That isn’t valid JSON.")); return; }
            save(() => saveTripConfig(o as Record<string, unknown>, true));
          }}>{t("Save all settings")}</button>
          <button className="btn" onClick={() => { setJson(JSON.stringify(rawTripConfig(), null, 2)); setErr(null); }}>{t("Undo my edits")}</button>
        </div>
      </details>
    </>
  );
}
