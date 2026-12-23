// Settings about the trip itself: its name and dates, its cover and page address, how the map looks, and what assistants
// may do. Each is a small form of its own (saving: save.tsx).
import { useState } from "react";
import { okSlug, suggestSlug } from "../../../../lib/schema.js";
import { HERE, remember, show } from "../../data/here";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { isStay, stayLabel } from "../../lib/places";
import { localWithout } from "../../lib/trip";
import { locale, tn, useT } from "../../i18n";
import { Problem, call } from "../people/api";
import { Wrong, copy, useWork } from "../people/ui";
import { COLORS, Scene, colorOf } from "../home/Scene";
import { DateFields } from "../home/NewTrip";
import { dates, dayAfter, daysBetween } from "../home/when";
import { Trouble, useSave, useUnsaved } from "./save";

type Data = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : ""), v = (s: string) => s.trim() || null; // empty: back to the default
const differ = (a: object, b: object) => JSON.stringify(a) !== JSON.stringify(b);
const ZONES: string[] = (() => { try { return (Intl as any).supportedValuesOf("timeZone"); } catch { return []; } })();

/* ---------- name and dates ---------- */
/** Stays and planned days belong to the trip's dates: when the trip moves, offer to move them along. */
function ShiftStays({ by, onDone }: { by: number; onDone: () => void }) {
  const t = useT(), places = useApp((s) => s.places), me = useApp((s) => s.meId);
  const stays = [...places].filter(([, p]) => isStay(p) && (p.from || p.to)), planned = [...places].filter(([, p]) => !isStay(p) && typeof p.day === "string");
  const move = () => {
    for (const [id, p] of stays) db.patchPlace(id, { ...(p.from ? { from: dayAfter(p.from, by) } : {}), ...(p.to ? { to: dayAfter(p.to, by) } : {}) });
    for (const [id, p] of planned) db.patchPlace(id, { day: dayAfter(p.day as string, by) });
    useApp.getState().toast(t("Moved")); onDone();
  };
  return (
    <div className="rollbox" role="group" aria-label={t("Move the stays too?")} id="shiftStays">
      <b>{by > 0 ? tn(by, "The trip now starts {n} day later. Move these along?", "The trip now starts {n} days later. Move these along?") : tn(-by, "The trip now starts {n} day earlier. Move these along?", "The trip now starts {n} days earlier. Move these along?")}</b>
      <ul>{stays.map(([id, p]) => <li key={id}>{stayLabel(p, me)}: {dates({ start: p.from && dayAfter(p.from, by), end: p.to && dayAfter(p.to, by) }, locale())}</li>)}
        {planned.length > 0 && <li>{tn(planned.length, "{n} place planned for a day", "{n} places planned for a day")}</li>}</ul>
      <div className="row"><button type="button" className="btn small-btn primary" onClick={move}>{t("Move them")}</button><button type="button" className="btn small-btn" onClick={onDone}>{t("Leave them")}</button></div>
    </div>
  );
}
export function Basics() {
  const t = useT(), s = useSave(), read = (d: Data) => ({ title: str(d.title), city: str(d.city), start: str(d.start), end: str(d.end), tz: str(d.tz) });
  const [f, setF] = useState(() => read(s.data)), [shift, setShift] = useState(0), set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const wrong = !!f.start && !!f.end && f.end < f.start;
  useUnsaved(differ(f, read(s.data)));
  // Names in other languages come before these two, so the old ones would stay for whoever reads the map in one of them.
  const gone = { title: v(f.title) !== v(str(s.data.title)), city: v(f.city) !== v(str(s.data.city)) }, local = (s.data.local || {}) as Record<string, { title?: string; city?: string }>;
  const old = [...new Set(Object.values(local).flatMap((x) => [gone.title && x?.title, gone.city && x?.city]).filter(Boolean))].join(", ");
  /** Saved in place of `was`. Days not moved yet add up: a date corrected twice moves the stays by both steps. */
  const saved = (d: Data, was: Data) => {
    setF(read(d));
    const by = was.start && d.start ? daysBetween(str(was.start), str(d.start)) : 0;
    if ([...useApp.getState().places.values()].some((p) => (isStay(p) ? p.from || p.to : p.day))) setShift((n) => n + by);
  };
  const save = async () => {
    const was = s.data, d = await s.save({ title: v(f.title), city: v(f.city), start: v(f.start), end: v(f.end), tz: v(f.tz), ...(old ? { local: localWithout(local, gone) } : {}) });
    if (d) saved(d, was);
  };
  return (
    <>
      <form className="form" id="tripSettings" onSubmit={(e) => { e.preventDefault(); if (!wrong) save(); }}>
        <label>{t("Trip name")}<input value={f.title} onChange={set("title")} maxLength={60} required /></label>
        <label>{t("Place")}<input value={f.city} onChange={set("city")} maxLength={60} placeholder={t("A town, region or country")} /></label>
        {old && <p className="small">{t("Its names in other languages go too: {names}.", { names: old })}</p>}
        <DateFields start={f.start} end={f.end} onChange={(d) => setF({ ...f, ...d })} />
        {wrong && <p className="small warn" role="alert">{t("The last day is before the first.")}</p>}
        <label>{t("Time zone")}<input value={f.tz} onChange={set("tz")} list="zones" placeholder="Europe/Lisbon" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <span className="small">{t("For the times in the history. Empty: that of each phone.")}</span></label>
        <datalist id="zones">{ZONES.map((z) => <option key={z} value={z} />)}</datalist>
        <Trouble s={s} onData={(d, over) => (over ? saved(d, over) : setF(read(d)))} />
        <button className="btn primary" disabled={s.busy || wrong || !f.title.trim()}>{t("Save")}</button>
      </form>
      {shift !== 0 && <ShiftStays by={shift} onDone={() => setShift(0)} />}
    </>
  );
}

/* ---------- cover and address ---------- */
export function Cover() {
  const t = useT(), s = useSave(), trip = useApp((x) => x.trip), [color, setColor] = useState(() => str(s.data.color));
  const { busy, problem, run } = useWork(), [slug, setSlug] = useState(HERE.slug), [now, setNow] = useState(HERE.slug), good = okSlug(slug), shown = colorOf({ id: HERE.id, color });
  useUnsaved((!!color && color !== str(s.data.color)) || slug !== now);
  const idea = suggestSlug(trip.city || trip.title, trip.start);
  const saveSlug = async () => {
    const r = await run(() => call<{ slug: string }>("PUT", `/t/${HERE.id}/api/slug`, { slug }).catch((e) => {
      throw e instanceof Problem && e.code === "exists" ? new Problem("said", t("Another trip has this address. Choose a different one.")) : e instanceof Problem && e.code === "invalid_argument" ? new Problem("said", t("This address can’t be used. Choose a different one.")) : e;
    }), t("Saved"));
    if (r) { remember(HERE.id, r.slug, trip.title); show(r.slug); setNow(r.slug); setSlug(r.slug); }
  };
  return (
    <>
      <div className="preview"><Scene kind={str(s.data.preset)} color={shown} /><div><b>{trip.title}</b><small>{dates(trip, locale())}</small></div></div>
      <fieldset className="swatches"><legend>{t("Colour")}</legend>
        {COLORS.map((c, i) => <label key={c} style={{ background: c }}><input type="radio" name="cover" className="vh" checked={shown === c} onChange={() => setColor(c)} aria-label={t("Colour {n} of {total}", { n: i + 1, total: COLORS.length })} /></label>)}
      </fieldset>
      <Trouble s={s} onData={(d) => setColor(str(d.color))} />
      <button type="button" className="btn primary" disabled={s.busy || !color || color === s.data.color} onClick={() => s.save({ color })}>{t("Save the colour")}</button>
      <form className="form gapped" onSubmit={(e) => { e.preventDefault(); if (good && slug !== now) saveSlug(); }}>
        <h3>{t("Page address")}</h3>
        <p className="small">{t("Where the trip opens. It isn’t a key: only people who are signed in see the trip. The old address keeps leading here until another trip takes it.")}</p>
        <label>{location.host}/<input id="slug" dir="ltr" value={slug} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!good} aria-describedby="slughint" onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[\s_]+/g, "-"))} /></label>
        <p id="slughint" className={good ? "small" : "small warn"}>{good ? t("Small letters, numbers and hyphens.") : t("Use 3 to 40 small letters, numbers and hyphens, and no word the app needs itself.")}{" "}
          {idea !== now && idea !== slug && <button type="button" className="linkbtn" onClick={() => setSlug(idea)}>{idea}</button>}</p>
        <Wrong text={problem} />
        <div className="row"><button className="btn primary" disabled={busy || !good || slug === now}>{t("Save the address")}</button><button type="button" className="btn" onClick={() => copy(`${location.origin}/${now}/`)}>{t("Copy the address")}</button></div>
      </form>
    </>
  );
}

/* ---------- map look and distances ---------- */
export function Look() {
  const t = useT(), s = useSave(), read = (d: Data) => ({ travel: d.travel === "drive" || d.travel === "hike" ? d.travel : "walk", units: d.units === "mi" ? "mi" : "km", mapStyle: d.mapStyle === "topo" ? "topo" : "streets" });
  const [f, setF] = useState(() => read(s.data));
  useUnsaved(differ(f, read(s.data)));
  const choice = (k: keyof typeof f, title: string, options: [string, string, string?][]) => (
    <fieldset className="choices"><legend>{title}</legend>{options.map(([value, text, more]) => <label key={value}><input type="radio" name={k} value={value} checked={f[k] === value} onChange={() => setF({ ...f, [k]: value })} /><span><b>{text}</b>{more && <small>{more}</small>}</span></label>)}</fieldset>
  );
  return (
    <form className="form" id="lookForm" onSubmit={async (e) => { e.preventDefault(); const d = await s.save({ travel: f.travel === "walk" ? null : f.travel, units: f.units === "mi" ? "mi" : null, mapStyle: f.mapStyle === "topo" ? "topo" : null }); if (d) setF(read(d)); }}>
      {choice("mapStyle", t("Map"), [["streets", t("Streets")], ["topo", t("Outdoors"), t("Paths and peaks stand out. No contour lines.")]])}
      {choice("travel", t("Distances"), [["walk", t("Walking"), t("As walking times")], ["drive", t("Driving"), t("As driving times")], ["hike", t("Hiking"), t("Just the distance")]])}
      {choice("units", t("Units"), [["km", t("Kilometres")], ["mi", t("Miles")]])}
      <Trouble s={s} onData={(d) => setF(read(d))} />
      <button className="btn primary" disabled={s.busy}>{t("Save")}</button>
    </form>
  );
}

/* ---------- what a connected assistant may do ---------- */
export function AssistantRights() {
  const t = useT(), s = useSave(), read = (d: Data) => { const a = (d.assistant || {}) as { delete?: boolean; settings?: boolean }; return { delete: !!a.delete, settings: !!a.settings }; };
  const [f, setF] = useState(() => read(s.data));
  useUnsaved(differ(f, read(s.data)));
  return (
    <form className="form" id="assistForm" onSubmit={async (e) => { e.preventDefault(); const d = await s.save({ assistant: f.delete || f.settings ? f : null }); if (d) setF(read(d)); }}>
      <p className="small">{t("An assistant you connected under People can always read the trip and add or change places. It never manages people, invitations or passkeys.")}</p>
      <fieldset className="choices"><legend>{t("It may also")}</legend>
        <label><input type="checkbox" checked={f.delete} onChange={(e) => setF({ ...f, delete: e.target.checked })} /><span><b>{t("Delete places")}</b><small>{t("You can bring them back from the history.")}</small></span></label>
        <label><input type="checkbox" checked={f.settings} onChange={(e) => setF({ ...f, settings: e.target.checked })} /><span><b>{t("Change settings and translations")}</b><small>{t("All but these two switches.")}</small></span></label>
      </fieldset>
      <Trouble s={s} onData={(d) => setF(read(d))} />
      <button className="btn primary" disabled={s.busy}>{t("Save")}</button>
    </form>
  );
}
