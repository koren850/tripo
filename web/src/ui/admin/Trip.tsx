// Settings about the trip itself: its name and dates, its cover and page address, and how the map looks. Each is a
// small form of its own (saving: save.tsx). What assistants may do is with them, under People (ui/people/Assistants.tsx).
import { useState } from "react";
import { okSlug, suggestSlug } from "../../../../lib/schema.js";
import { HERE, local, remember, show } from "../../data/here";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { isStay, stayLabel, type Place } from "../../lib/places";
import { localWithout } from "../../lib/trip";
import { field, locale, t as tt, tn, useT } from "../../i18n";
import { Problem, call } from "../people/api";
import { Wrong, copy, useWork } from "../people/ui";
import type { Found } from "../../lib/geocode";
import { areaOf, outside } from "../home/area";
import { Destination } from "../home/Destination";
import { COLORS, Scene, colorOf } from "../home/Scene";
import { DateFields } from "../home/NewTrip";
import { dates, dayAfter, daysBetween } from "../home/when";
import type { Data } from "./merge";
import { Trouble, useAskBeforeLeaving, useChoices, useFields, useSave } from "./save";
import { SaveBar } from "./SaveBar";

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

type Days = { start?: string; end?: string };
/** That day so many days later. */
const movedDay = (day: string | undefined, by: number) => (day && by ? dayAfter(day, by) : day);
/** The places whose day (of a stay: its first) isn't in the trip, if all of them moved by so many days. */
const strays = (places: Map<string, Place>, { start, end }: Days, by = 0) =>
  [...places]
    .filter(([, p]) => {
      const day = movedDay(isStay(p) ? p.from || p.to : p.day, by);
      return !!day && ((!!start && day < start) || (!!end && day > end));
    })
    .map(([id]) => id);
/** Whether moving everything along helps: something lies outside the trip, less does afterwards, and nothing that fits now
 *  falls out of it. */
function helps(places: Map<string, Place>, trip: Days, by: number) {
  const now = strays(places, trip);
  const then = strays(places, trip, by);
  return then.length < now.length && then.every((id) => now.includes(id));
}
/** By how many days the trip's start has moved and its places not yet. On this phone, so that the offer is there again
 *  after the page was left. */
const SHIFT = "shift";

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
/** The map's area for a place that was found. */
type NewArea = ReturnType<typeof areaOf>;
/** A place was chosen for the trip: whether the map goes there too. Places that it would leave out are named. */
function MoveMap({ area, on, onChange }: { area: NewArea; on: boolean; onChange: (on: boolean) => void }) {
  const t = useT();
  const places = useApp((s) => s.places);
  const left = outside(places.values(), area.bounds);
  return (
    <div className="rollbox" id="moveMap">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />{" "}
        {t("Move the map there too")}
      </label>
      {left.length > 0 && (
        <p className="small" role="status">
          {tn(
            left.length,
            "{n} place lies outside this area, where the map doesn’t go:",
            "{n} places lie outside this area, where the map doesn’t go:",
          )}{" "}
          {left
            .slice(0, 3)
            .map((p) => field(p, "name"))
            .join(", ")}
          {left.length > 3 ? "…" : ""}
        </p>
      )}
    </div>
  );
}
/** The place was typed, not chosen, so the map knows nothing of it. none: it has no area at all yet. */
function MapStays({ none }: { none: boolean }) {
  const t = useT();
  return (
    <div className="rollbox" role="status" id="mapStays">
      <p>
        {none ? t("The map has no area yet, so it shows the whole world.") : t("The map still shows the old place.")}
      </p>
      <div className="row">
        <button type="button" className="btn small-btn" onClick={() => useApp.getState().openAdmin("area")}>
          {none ? t("Choose where you’re going") : t("Move it to another place…")}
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
    area: null as NewArea | null, // of the place that was chosen, until it is saved
    move: false, // the map goes there
  });
  const { form, setForm, sent, answered } = useFields(() => read(saving.data));
  const [stays, setStays] = useState(false); // another place was saved, and the map didn't go there
  const [shift, setShift] = useState(() => Number(local.get(SHIFT)) || 0);
  const places = useApp((s) => s.places);
  const noteShift = (days: number) => {
    local.set(SHIFT, String(days));
    setShift(days);
  };
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });
  const endsTooEarly = !!form.start && !!form.end && form.end < form.start;
  const dirty = differ(form, read(saving.data));
  useAskBeforeLeaving(dirty);
  // Names in other languages come before these two, so the old ones would stay for whoever reads the map in one of them.
  const gone = {
    title: orNull(form.title) !== orNull(str(saving.data.title)),
    city: orNull(form.city) !== orNull(str(saving.data.city)),
  };
  const lostNames = Object.values((saving.data.local || {}) as LocalNames).flatMap((names) => [
    gone.title && names?.title,
    gone.city && names?.city,
  ]);
  const old = [...new Set(lostNames.filter(Boolean))].join(", ");
  const days = (data: Data): Days => ({ start: str(data.start), end: str(data.end) });
  /** Saved in place of `was`. Days not moved yet add up: a date corrected twice moves the stays by both steps. (Not when
   *  everything did fit before: then what moved earlier is settled.) */
  const saved = (data: Data, was: Data) => {
    answered(read(data));
    const by = was.start && data.start ? daysBetween(str(was.start), str(data.start)) : 0;
    const { places } = useApp.getState();
    noteShift((strays(places, days(was)).length ? shift : 0) + by);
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
        ...(form.area && form.move
          ? { center: form.area.center, bounds: form.area.bounds, offline: form.area.offline || null }
          : {}),
      },
      old ? { follows: (now) => ({ local: localWithout((now.local || {}) as LocalNames, gone) }) } : {},
    );
    if (data) {
      setStays(!!data.city && data.city !== was.city && !(form.area && form.move));
      saved(data, was);
    }
  };
  const choosePlace = (found: Found) => {
    const area = areaOf(found, saving.data.travel === "drive");
    // Without an area the map shows the whole world: anything is better. Else not away from the trip's places by itself.
    const move = !saving.data.bounds || !outside(useApp.getState().places.values(), area.bounds).length;
    setForm({ ...form, city: found.name.slice(0, 60), area, move });
  };
  /** The settings that count after two people changed them at once, with the area that was chosen here, unless theirs won. */
  const merged = (data: Data) => ({
    ...read(data),
    ...(form.move && !differ(data.bounds || {}, form.area!.bounds) ? { area: form.area, move: true } : {}),
  });
  return (
    <form
      className="form fill"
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
      <Destination
        label={t("Place")}
        start={form.city}
        onType={(city) => setForm({ ...form, city, area: null, move: false })}
        onPick={choosePlace}
      />
      {form.area && <MoveMap area={form.area} on={form.move} onChange={(move) => setForm({ ...form, move })} />}
      {!form.area && !!saving.data.city && form.city === saving.data.city && (stays || !saving.data.bounds) && (
        <MapStays none={!saving.data.bounds} />
      )}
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
        <span className="small">
          {t("For what counts as today, and the times in the history. Empty: that of each device.")}
        </span>
      </label>
      <datalist id="zones">
        {ZONES.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>
      <Trouble saving={saving} onData={(data, over) => (over ? saved(data, over) : answered(merged(data)))} />
      {helps(places, days(saving.data), shift) && <ShiftStays by={shift} onDone={() => noteShift(0)} />}
      {dirty && <SaveBar id="tripSave" label={t("Save")} busy={saving.busy || endsTooEarly || !form.title.trim()} />}
    </form>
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
  const {
    form: color,
    choose,
    answered,
  } = useChoices(
    saving,
    (data) => str(data.color),
    (color) => ({ color }),
  );
  const { busy, problem, run } = useWork();
  const [slug, setSlug] = useState(HERE.slug);
  const [savedSlug, setSavedSlug] = useState(HERE.slug);
  const good = okSlug(slug);
  const shown = colorOf({ id: HERE.id, color });
  useAskBeforeLeaving(slug !== savedSlug || !!saving.conflict);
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
    <form
      className="form fill"
      id="coverForm"
      onSubmit={(e) => {
        e.preventDefault();
        if (good && slug !== savedSlug) saveSlug();
      }}
    >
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
              onChange={() => choose(c)}
              aria-label={t("Colour {n} of {total}", { n: i + 1, total: COLORS.length })}
            />
          </label>
        ))}
      </fieldset>
      <Trouble saving={saving} onData={(data) => answered(str(data.color))} />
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
      <div className="row">
        <button type="button" className="btn" onClick={() => copy(`${location.origin}/${savedSlug}/`)}>
          {t("Copy the address")}
        </button>
      </div>
      {slug !== savedSlug && (
        <SaveBar id="slugSave" label={t("Save the address")} problem={problem} busy={busy || !good} />
      )}
    </form>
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
  const { form, choose, answered } = useChoices(saving, read, ({ travel, units, mapStyle }) => ({
    travel: travel === "walk" ? null : travel,
    units: units === "mi" ? "mi" : null,
    mapStyle: mapStyle === "topo" ? "topo" : null,
  }));
  useAskBeforeLeaving(!!saving.conflict);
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
            onChange={() => choose({ ...form, [key]: value })}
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
    <div className="form" id="lookForm">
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
    </div>
  );
}
