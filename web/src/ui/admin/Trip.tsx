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
import { Trouble, useAskBeforeLeaving, useFields, useSave } from "./save";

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
  const saving = useSave();
  const read = (data: Data) => ({
    title: str(data.title),
    city: str(data.city),
    start: str(data.start),
    end: str(data.end),
    tz: str(data.tz),
  });
  const { form, setForm, sent, answered } = useFields(() => read(saving.data));
  const [shift, setShift] = useState(0); // days that the trip's start has moved, and its stays not yet
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });
  const endsTooEarly = !!form.start && !!form.end && form.end < form.start;
  useAskBeforeLeaving(differ(form, read(saving.data)));
  // Names in other languages come before these two, so the old ones would stay for whoever reads the map in one of them.
  const gone = {
    title: orNull(form.title) !== orNull(str(saving.data.title)),
    city: orNull(form.city) !== orNull(str(saving.data.city)),
  };
  const local = (saving.data.local || {}) as LocalNames;
  const lostNames = Object.values(local).flatMap((names) => [gone.title && names?.title, gone.city && names?.city]);
  const old = [...new Set(lostNames.filter(Boolean))].join(", ");
  /** Saved in place of `was`. Days not moved yet add up: a date corrected twice moves the stays by both steps. */
  const saved = (data: Data, was: Data) => {
    answered(read(data));
    const by = was.start && data.start ? daysBetween(str(was.start), str(data.start)) : 0;
    if ([...useApp.getState().places.values()].some((p) => (isStay(p) ? p.from || p.to : p.day)))
      setShift((n) => n + by);
  };
  const save = async () => {
    sent();
    const was = saving.data;
    const data = await saving.save(
      {
        title: orNull(form.title),
        city: orNull(form.city),
        start: orNull(form.start),
        end: orNull(form.end),
        tz: orNull(form.tz),
      },
      old ? { follows: (now) => ({ local: localWithout((now.local || {}) as LocalNames, gone) }) } : {},
    );
    if (data) saved(data, was);
  };
  return (
    <>
      <form
        className="form"
        id="tripSettings"
        onSubmit={(e) => {
          e.preventDefault();
          if (!endsTooEarly) save();
        }}
      >
        <label>
          {t("Trip name")}
          <input dir="auto" value={form.title} onChange={set("title")} maxLength={60} required />
        </label>
        <label>
          {t("Place")}
          <input
            dir="auto"
            value={form.city}
            onChange={set("city")}
            maxLength={60}
            placeholder={t("A town, region or country")}
          />
        </label>
        {old && <p className="small">{t("Its names in other languages go too: {names}.", { names: old })}</p>}
        <DateFields start={form.start} end={form.end} onChange={(days) => setForm({ ...form, ...days })} />
        <Wrong text={endsTooEarly ? t("The last day is before the first.") : null} />
        <label>
          {t("Time zone")}
          <input
            dir="ltr"
            value={form.tz}
            onChange={set("tz")}
            list="zones"
            placeholder="Europe/Lisbon"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <span className="small">{t("For the times in the history. Empty: that of each device.")}</span>
        </label>
        <datalist id="zones">
          {ZONES.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>
        <Trouble saving={saving} onData={(data, over) => (over ? saved(data, over) : answered(read(data)))} />
        <button className="btn primary" disabled={saving.busy || endsTooEarly || !form.title.trim()}>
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
  const saving = useSave();
  const trip = useApp((s) => s.trip);
  const [color, setColor] = useState(() => str(saving.data.color));
  const { busy, problem, run } = useWork();
  const [slug, setSlug] = useState(HERE.slug);
  const [savedSlug, setSavedSlug] = useState(HERE.slug);
  const good = okSlug(slug);
  const shown = colorOf({ id: HERE.id, color });
  useAskBeforeLeaving((!!color && color !== str(saving.data.color)) || slug !== savedSlug);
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
        <Scene kind={str(saving.data.preset)} color={shown} />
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
      <Trouble saving={saving} onData={(data) => setColor(str(data.color))} />
      <button
        type="button"
        className="btn primary"
        disabled={saving.busy || !color || color === saving.data.color}
        onClick={() => saving.save({ color })}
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
          <bdi dir="ltr">{location.host}/</bdi>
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
        <div id="slughint">
          {good ? (
            <p className="small">{t("Small letters, numbers and hyphens.")}</p>
          ) : (
            <Wrong text={t("Use 3 to 40 small letters, numbers and hyphens, and no word the app needs itself.")} />
          )}
          {idea !== savedSlug && idea !== slug && (
            <button type="button" className="linkbtn" dir="ltr" onClick={() => setSlug(idea)}>
              {idea}
            </button>
          )}
        </div>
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
export function MapStyle() {
  const t = useT();
  const saving = useSave();
  const read = (data: Data) => ({
    travel: data.travel === "drive" || data.travel === "hike" ? data.travel : "walk",
    units: data.units === "mi" ? "mi" : "km",
    mapStyle: data.mapStyle === "topo" ? "topo" : "streets",
  });
  const { form, setForm, sent, answered } = useFields(() => read(saving.data));
  useAskBeforeLeaving(differ(form, read(saving.data)));
  /** One setting as radio buttons. options: [value, name, more about it]. */
  const choice = (key: keyof typeof form, title: string, options: [string, string, string?][]) => (
    <fieldset className="choices">
      <legend>{title}</legend>
      {options.map(([value, text, more]) => (
        <label key={value}>
          <input
            type="radio"
            name={key}
            value={value}
            checked={form[key] === value}
            onChange={() => setForm({ ...form, [key]: value })}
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
        const data = await saving.save({
          travel: form.travel === "walk" ? null : form.travel,
          units: form.units === "mi" ? "mi" : null,
          mapStyle: form.mapStyle === "topo" ? "topo" : null,
        });
        if (data) answered(read(data));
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
      <Trouble saving={saving} onData={(data) => answered(read(data))} />
      <button className="btn primary" disabled={saving.busy}>
        {t("Save")}
      </button>
    </form>
  );
}
