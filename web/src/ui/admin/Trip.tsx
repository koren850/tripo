// Settings about the trip itself: its name and dates, its cover and page address, and how the map looks. Each is a
// small form of its own (saving: save.tsx). What assistants may do is with them, under People (ui/people/Assistants.tsx).
import { useState } from "react";
import { okSlug, suggestSlug } from "../../../../lib/schema.js";
import { HERE, remember, show } from "../../data/here";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { isStay, stayLabel } from "../../lib/places";
import { localWithout } from "../../lib/trip";
import { locale, t as tt, tn, useT } from "../../i18n";
import { Problem, call } from "../people/api";
import { Wrong, copy, useWork } from "../people/ui";
import { COLORS, Scene, colorOf } from "../home/Scene";
import { DateFields } from "../home/NewTrip";
import { dates, dayAfter, daysBetween } from "../home/when";
import type { Data } from "./merge";
import { Trouble, useFields, useSave, useUnsaved } from "./save";

/** A setting that is a text ("" when it isn't set). */
const str = (value: unknown) => (typeof value === "string" ? value : "");
const orNull = (typed: string) => typed.trim() || null; // empty: back to the default
const differ = (a: object, b: object) => JSON.stringify(a) !== JSON.stringify(b);
/** The time zones that the browser knows, to choose from. */
const ZONES: string[] = (() => {
  try {
    return (Intl as any).supportedValuesOf("timeZone");
  } catch {
    return [];
  }
})();

/* ---------- name and dates ---------- */
/** The names in other languages (trip/config.local), by language. */
type LocalNames = Record<string, { title?: string; city?: string }>;

/** Stays and planned days belong to the trip's dates: when the trip moves, offer to move them along. */
function ShiftStays({ by, onDone }: { by: number; onDone: () => void }) {
  const t = useT();
  const places = useApp((s) => s.places);
  const me = useApp((s) => s.meId);
  const stays = [...places].filter(([, p]) => isStay(p) && (p.from || p.to));
  const planned = [...places].filter(([, p]) => !isStay(p) && typeof p.day === "string");
  const move = () => {
    // (false: the trip can't be changed any more, and that was said)
    for (const [id, p] of stays)
      if (
        !db.patchPlace(id, {
          ...(p.from ? { from: dayAfter(p.from, by) } : {}),
          ...(p.to ? { to: dayAfter(p.to, by) } : {}),
        })
      )
        return;
    for (const [id, p] of planned) if (!db.patchPlace(id, { day: dayAfter(p.day as string, by) })) return;
    useApp.getState().toast(t("Moved"));
    onDone();
  };
  return (
    <div className="rollbox" role="group" aria-label={t("Move the stays too?")} id="shiftStays">
      <b>
        {by > 0
          ? tn(
              by,
              "The trip now starts {n} day later. Move these along?",
              "The trip now starts {n} days later. Move these along?",
            )
          : tn(
              -by,
              "The trip now starts {n} day earlier. Move these along?",
              "The trip now starts {n} days earlier. Move these along?",
            )}
      </b>
      <ul>
        {stays.map(([id, p]) => (
          <li key={id}>
            {stayLabel(p, me)}:{" "}
            {dates({ start: p.from && dayAfter(p.from, by), end: p.to && dayAfter(p.to, by) }, locale())}
          </li>
        ))}
        {planned.length > 0 && (
          <li>{tn(planned.length, "{n} place planned for a day", "{n} places planned for a day")}</li>
        )}
      </ul>
      <div className="row">
        <button type="button" className="btn small-btn primary" onClick={move}>
          {t("Move them")}
        </button>
        <button type="button" className="btn small-btn" onClick={onDone}>
          {t("Leave them")}
        </button>
      </div>
    </div>
  );
}
/** The name, city, dates and time zone of the trip. */
export function Basics() {
  const t = useT();
  const s = useSave();
  const read = (d: Data) => ({
    title: str(d.title),
    city: str(d.city),
    start: str(d.start),
    end: str(d.end),
    tz: str(d.tz),
  });
  const { f, setF, sent, answered } = useFields(() => read(s.data));
  const [shift, setShift] = useState(0); // days that the trip's start has moved, and its stays not yet
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const wrong = !!f.start && !!f.end && f.end < f.start;
  useUnsaved(differ(f, read(s.data)));
  // Names in other languages come before these two, so the old ones would stay for whoever reads the map in one of them.
  const gone = {
    title: orNull(f.title) !== orNull(str(s.data.title)),
    city: orNull(f.city) !== orNull(str(s.data.city)),
  };
  const local = (s.data.local || {}) as LocalNames;
  const lostNames = Object.values(local).flatMap((names) => [gone.title && names?.title, gone.city && names?.city]);
  const old = [...new Set(lostNames.filter(Boolean))].join(", ");
  /** Saved in place of `was`. Days not moved yet add up: a date corrected twice moves the stays by both steps. */
  const saved = (d: Data, was: Data) => {
    answered(read(d));
    const by = was.start && d.start ? daysBetween(str(was.start), str(d.start)) : 0;
    if ([...useApp.getState().places.values()].some((p) => (isStay(p) ? p.from || p.to : p.day)))
      setShift((n) => n + by);
  };
  const save = async () => {
    sent();
    const was = s.data;
    const d = await s.save(
      { title: orNull(f.title), city: orNull(f.city), start: orNull(f.start), end: orNull(f.end), tz: orNull(f.tz) },
      old ? { follows: (now) => ({ local: localWithout((now.local || {}) as LocalNames, gone) }) } : {},
    );
    if (d) saved(d, was);
  };
  return (
    <>
      <form
        className="form"
        id="tripSettings"
        onSubmit={(e) => {
          e.preventDefault();
          if (!wrong) save();
        }}
      >
        <label>
          {t("Trip name")}
          <input value={f.title} onChange={set("title")} maxLength={60} required />
        </label>
        <label>
          {t("Place")}
          <input value={f.city} onChange={set("city")} maxLength={60} placeholder={t("A town, region or country")} />
        </label>
        {old && <p className="small">{t("Its names in other languages go too: {names}.", { names: old })}</p>}
        <DateFields start={f.start} end={f.end} onChange={(d) => setF({ ...f, ...d })} />
        {wrong && (
          <p className="small warn" role="alert">
            {t("The last day is before the first.")}
          </p>
        )}
        <label>
          {t("Time zone")}
          <input
            value={f.tz}
            onChange={set("tz")}
            list="zones"
            placeholder="Europe/Lisbon"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <span className="small">{t("For the times in the history. Empty: that of each phone.")}</span>
        </label>
        <datalist id="zones">
          {ZONES.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
        <Trouble s={s} onData={(d, over) => (over ? saved(d, over) : answered(read(d)))} />
        <button className="btn primary" disabled={s.busy || wrong || !f.title.trim()}>
          {t("Save")}
        </button>
      </form>
      {shift !== 0 && <ShiftStays by={shift} onDone={() => setShift(0)} />}
    </>
  );
}

/* ---------- cover and address ---------- */
/** Save another page address. What can't be used is said in the words of this screen. */
const putSlug = (slug: string) =>
  call<{ slug: string }>("PUT", `/t/${HERE.id}/api/slug`, { slug }).catch((e) => {
    const code = e instanceof Problem ? e.code : "";
    if (code === "exists") throw new Problem("said", tt("Another trip has this address. Choose a different one."));
    if (code === "invalid_argument")
      throw new Problem("said", tt("This address can’t be used. Choose a different one."));
    throw e;
  });
/** What someone types as an address, as an address: small letters, and hyphens for spaces. */
const asSlug = (typed: string) => typed.toLowerCase().replace(/[\s_]+/g, "-");

/** The trip's colour and its page address. */
export function Cover() {
  const t = useT();
  const s = useSave();
  const trip = useApp((x) => x.trip);
  const [color, setColor] = useState(() => str(s.data.color));
  const { busy, problem, run } = useWork();
  const [slug, setSlug] = useState(HERE.slug);
  const [savedSlug, setSavedSlug] = useState(HERE.slug);
  const good = okSlug(slug);
  const shown = colorOf({ id: HERE.id, color });
  useUnsaved((!!color && color !== str(s.data.color)) || slug !== savedSlug);
  const idea = suggestSlug(trip.city || trip.title, trip.start);
  const saveSlug = async () => {
    const saved = await run(() => putSlug(slug), t("Saved"));
    if (saved) {
      remember(HERE.id, saved.slug, trip.title);
      show(saved.slug);
      setSavedSlug(saved.slug);
      setSlug(saved.slug);
    }
  };
  return (
    <>
      <div className="preview">
        <Scene kind={str(s.data.preset)} color={shown} />
        <div>
          <b>{trip.title}</b>
          <small>{dates(trip, locale())}</small>
        </div>
      </div>
      <fieldset className="swatches">
        <legend>{t("Colour")}</legend>
        {COLORS.map((c, i) => (
          <label key={c} style={{ background: c }}>
            <input
              type="radio"
              name="cover"
              className="vh"
              checked={shown === c}
              onChange={() => setColor(c)}
              aria-label={t("Colour {n} of {total}", { n: i + 1, total: COLORS.length })}
            />
          </label>
        ))}
      </fieldset>
      <Trouble s={s} onData={(d) => setColor(str(d.color))} />
      <button
        type="button"
        className="btn primary"
        disabled={s.busy || !color || color === s.data.color}
        onClick={() => s.save({ color })}
      >
        {t("Save the colour")}
      </button>
      <form
        className="form gapped"
        onSubmit={(e) => {
          e.preventDefault();
          if (good && slug !== savedSlug) saveSlug();
        }}
      >
        <h3>{t("Page address")}</h3>
        <p className="small">
          {t(
            "Where the trip opens. It isn’t a key: only people who are signed in see the trip. The old address keeps leading here until another trip takes it.",
          )}
        </p>
        <label>
          {location.host}/
          <input
            id="slug"
            dir="ltr"
            value={slug}
            maxLength={40}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={!good}
            aria-describedby="slughint"
            onChange={(e) => setSlug(asSlug(e.target.value))}
          />
        </label>
        <p id="slughint" className={good ? "small" : "small warn"}>
          {good
            ? t("Small letters, numbers and hyphens.")
            : t("Use 3 to 40 small letters, numbers and hyphens, and no word the app needs itself.")}{" "}
          {idea !== savedSlug && idea !== slug && (
            <button type="button" className="linkbtn" onClick={() => setSlug(idea)}>
              {idea}
            </button>
          )}
        </p>
        <Wrong text={problem} />
        <div className="row">
          <button className="btn primary" disabled={busy || !good || slug === savedSlug}>
            {t("Save the address")}
          </button>
          <button type="button" className="btn" onClick={() => copy(`${location.origin}/${savedSlug}/`)}>
            {t("Copy the address")}
          </button>
        </div>
      </form>
    </>
  );
}

/* ---------- map look and distances ---------- */
/** How the map looks, and how distances are shown. */
export function Look() {
  const t = useT();
  const s = useSave();
  const read = (d: Data) => ({
    travel: d.travel === "drive" || d.travel === "hike" ? d.travel : "walk",
    units: d.units === "mi" ? "mi" : "km",
    mapStyle: d.mapStyle === "topo" ? "topo" : "streets",
  });
  const { f, setF, sent, answered } = useFields(() => read(s.data));
  useUnsaved(differ(f, read(s.data)));
  /** One setting as radio buttons. options: [value, name, more about it]. */
  const choice = (key: keyof typeof f, title: string, options: [string, string, string?][]) => (
    <fieldset className="choices">
      <legend>{title}</legend>
      {options.map(([value, text, more]) => (
        <label key={value}>
          <input
            type="radio"
            name={key}
            value={value}
            checked={f[key] === value}
            onChange={() => setF({ ...f, [key]: value })}
          />
          <span>
            <b>{text}</b>
            {more && <small>{more}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
  return (
    <form
      className="form"
      id="lookForm"
      onSubmit={async (e) => {
        e.preventDefault();
        sent();
        const d = await s.save({
          travel: f.travel === "walk" ? null : f.travel,
          units: f.units === "mi" ? "mi" : null,
          mapStyle: f.mapStyle === "topo" ? "topo" : null,
        });
        if (d) answered(read(d));
      }}
    >
      {choice("mapStyle", t("Map"), [
        ["streets", t("Streets")],
        ["topo", t("Outdoors"), t("Paths and peaks stand out. No contour lines.")],
      ])}
      {choice("travel", t("Distances"), [
        ["walk", t("Walking"), t("As walking times")],
        ["drive", t("Driving"), t("As driving times")],
        ["hike", t("Hiking"), t("Just the distance")],
      ])}
      {choice("units", t("Units"), [
        ["km", t("Kilometres")],
        ["mi", t("Miles")],
      ])}
      <Trouble s={s} onData={(d) => answered(read(d))} />
      <button className="btn primary" disabled={s.busy}>
        {t("Save")}
      </button>
    </form>
  );
}
