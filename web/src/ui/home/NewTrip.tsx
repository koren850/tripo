// "New trip" in four short steps: where, when, what kind, and a name. Each step is a place in the browser's history, so
// the phone's back button goes one step back, and what was typed survives a reload. Ends in Build.tsx.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PRESETS, presetConfig } from "../../../../lib/presets.js";
import type { Found } from "../../lib/geocode";
import { locale, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { areaOf } from "./area";
import { Build, type Plan } from "./Build";
import { Destination } from "./Destination";
import { COLORS, Scene } from "./Scene";
import { dates, dayAfter, daysBetween, today } from "./when";

/** What was typed so far. style: the template (lib/presets.js). named: they typed the name themselves, so it isn't suggested
 *  any more. forOther: someone else will own the trip. */
type Draft = {
  place?: Found;
  start: string;
  end: string;
  style: string;
  name: string;
  named?: boolean;
  owner: string;
  forOther?: boolean;
};
const KEY = "tm-new"; // where it is kept, in sessionStorage
const EMPTY: Draft = { start: "", end: "", style: "city", name: "", owner: "" };
const read = (): Draft => {
  try {
    return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(KEY) || "{}") };
  } catch {
    return EMPTY;
  }
};
/** Whether an earlier step wrote something down: not after the trip was made. (Yes, when the browser keeps nothing.) */
const begun = () => {
  try {
    return sessionStorage.getItem(KEY) !== null;
  } catch {
    return true;
  }
};
const forget = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
};
/** The steps, as they stand in the address: #new, then #new/when and so on. */
export const STEPS = ["", "when", "style", "name"] as const;

/** A name for the trip, from its place and year. */
const suggested = (d: Draft) =>
  d.place ? [d.place.name.slice(0, 50), d.start.slice(0, 4)].filter(Boolean).join(" ") : "";
/** A look of its own for each trip, without asking. */
const colorFor = (words: string) =>
  COLORS[[...words].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];
/** The trip that the answers so far describe. */
export function planOf(d: Draft): Plan {
  const name = d.name.trim();
  const preset = Object.fromEntries(Object.entries(presetConfig(d.style) || {}).filter(([, v]) => v !== null));
  return {
    forOther: d.forOther,
    trip: {
      name,
      owner: d.owner.trim(),
      config: {
        ...preset,
        color: colorFor(name),
        ...(d.place ? { city: d.place.name.slice(0, 60), ...areaOf(d.place, preset.travel === "drive") } : {}),
        ...(d.start ? { start: d.start } : {}),
        ...(d.end ? { end: d.end } : {}),
      },
    },
  };
}

/** The steps' common frame. The heading takes the focus, so that a screen reader starts there. */
export function Step({
  title,
  lead,
  at,
  of,
  onBack,
  children,
}: {
  title: string;
  lead?: string;
  at?: number;
  of?: number;
  onBack: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    scrollTo(0, 0);
    if (!document.activeElement?.matches("input")) h.current?.focus();
  }, [title]);
  return (
    <section className="step">
      <div className="stepbar">
        <button type="button" className="back" onClick={onBack}>
          <Icon n="back" size={18} /> {t("Back")}
        </button>
        {of && (
          <span className="dots" role="img" aria-label={t("Step {n} of {total}", { n: at!, total: of })}>
            {Array.from({ length: of }, (_, i) => (
              <i key={i} className={i < at! ? "on" : ""} />
            ))}
          </span>
        )}
      </div>
      <h1 ref={h} tabIndex={-1}>
        {title}
      </h1>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </section>
  );
}

/** The last day, when the first one changes to `to`. If that is after the last day, the trip moves and stays as long as it was. */
function endAfterMove(start: string, end: string, to: string) {
  if (!end || !to || end >= to) return end;
  return start ? dayAfter(to, Math.max(0, daysBetween(start, end))) : to;
}

/** The first and last day. */
export function DateFields({
  start,
  end,
  onChange,
}: {
  start: string;
  end: string;
  onChange: (d: { start: string; end: string }) => void;
}) {
  const t = useT();
  return (
    <div className="datepair">
      <label>
        {t("First day")}
        <input
          type="date"
          value={start}
          onChange={(e) => {
            const to = e.target.value;
            onChange({ start: to, end: endAfterMove(start, end, to) });
          }}
        />
      </label>
      <label>
        {t("Last day")}
        <input
          type="date"
          value={end}
          min={start || undefined}
          onChange={(e) => onChange({ start, end: e.target.value })}
        />
      </label>
    </div>
  );
}

/** What every step gets: the answers so far, `set` to change them, and the ways on (next: the name of a step) and back. */
type StepProps = {
  draft: Draft;
  set: (change: Partial<Draft>) => void;
  next: (step: string) => void;
  onBack: () => void;
};

/** One step of making a trip. */
export function NewTrip({ step, go, onHome }: { step: string; go: (hash: string) => void; onHome: () => void }) {
  const [draft, setDraft] = useState(read);
  const [plan, setPlan] = useState<Plan | null>(null);
  const typed = useRef(false);
  const set = (change: Partial<Draft>) => {
    typed.current = true;
    setDraft((old) => {
      const now = { ...old, ...change };
      try {
        sessionStorage.setItem(KEY, JSON.stringify(now));
      } catch {}
      return now;
    });
  };
  // A later step without the first: the phone's Back button after the trip was made. Then: the trips.
  const lost = !!step && !plan && !typed.current && !begun();
  useEffect(() => {
    if (lost) location.replace("#trips");
  }, [lost]);
  if (plan) return <Build plan={plan} onBack={() => setPlan(null)} onHome={onHome} onMade={forget} />;
  if (lost) return null;

  const props: StepProps = { draft, set, next: (name) => go(`new/${name}`), onBack: () => history.back() };
  if (step === "when") return <WhenStep {...props} />;
  if (step === "style") return <StyleStep {...props} />;
  if (step === "name") return <NameStep {...props} onReady={(final) => setPlan(planOf(final))} />;
  return <WhereStep {...props} onBack={onHome} />;
}

/** Step 1: a place to open the map at, or none yet. */
function WhereStep({ draft, set, next, onBack }: StepProps) {
  const t = useT();
  return (
    <Step
      title={t("Where to?")}
      lead={t("The map opens there. For a trip with several stops, choose the region or country.")}
      at={1}
      of={4}
      onBack={onBack}
    >
      <Destination
        label={t("Where to?")}
        start={draft.place?.name}
        autoFocus
        onPick={(place) => {
          set({ place, ...(draft.named ? {} : { name: "" }) });
          next("when");
        }}
      />
      {draft.place && (
        <div className="picked">
          <Icon n="check" size={20} />
          <span>
            <b>{draft.place.name}</b>
            {draft.place.address && <small>{draft.place.address}</small>}
          </span>
          <button type="button" className="btn primary" onClick={() => next("when")}>
            {t("Next")}
          </button>
        </div>
      )}
      <button
        type="button"
        className="linkish"
        onClick={() => {
          set({ place: undefined });
          next("when");
        }}
      >
        {t("Decide this later")}
      </button>
    </Step>
  );
}

/** Step 2: the first and last day, or none yet. */
function WhenStep({ draft, set, next, onBack }: StepProps) {
  const t = useT();
  const { start, end, place } = draft;
  const wrong = !!start && !!end && end < start;
  const length = start && end && !wrong ? daysBetween(start, end) + 1 : 0;
  const note = () => {
    if (wrong) return t("The last day is before the first.");
    if (!length) return t("You can change this later.");
    return (
      <>
        {dates(draft, locale())} · {tn(length, "{n} day", "{n} days")}
        {end < today() ? ` · ${t("already over")}` : ""}
      </>
    );
  };
  return (
    <Step
      title={t("When?")}
      lead={place ? t("Your days in {place}.", { place: place.name }) : t("The days of the trip.")}
      at={2}
      of={4}
      onBack={onBack}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!wrong) next("style");
        }}
      >
        <DateFields start={start} end={end} onChange={set} />
        <p className={wrong ? "pwrong" : "small"} role="status">
          {note()}
        </p>
        <button className="btn primary big" disabled={wrong}>
          {start ? t("Next") : t("I don’t know yet")}
        </button>
      </form>
    </Step>
  );
}

/** Step 3: the template. */
function StyleStep({ draft, set, next, onBack }: StepProps) {
  const t = useT();
  return (
    <Step
      title={t("What kind of trip?")}
      lead={t("This sets up fitting categories, filters and the map. Everything can be changed.")}
      at={3}
      of={4}
      onBack={onBack}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          next("name");
        }}
      >
        <fieldset className="styles">
          <legend className="vh">{t("What kind of trip?")}</legend>
          {Object.entries(PRESETS).map(([key, preset]) => (
            <label key={key} className="style">
              <input
                type="radio"
                name="style"
                value={key}
                checked={draft.style === key}
                onChange={() => set({ style: key })}
              />
              <Scene kind={key} color={Object.values(preset.categories || {})[0]?.color || COLORS[5]} />
              <span className="tick">
                <Icon n="check" size={16} sw={3} />
              </span>
              <b>{t(preset.name)}</b>
              <small>{t(preset.about)}</small>
            </label>
          ))}
        </fieldset>
        <div className="stickygo">
          <button className="btn primary big">{t("Next")}</button>
        </div>
      </form>
    </Step>
  );
}

/** Step 4: what the trip is called, and whose it is. onReady: everything is there to make it. */
function NameStep({ draft, set, onBack, onReady }: StepProps & { onReady: (final: Draft) => void }) {
  const t = useT();
  const name = draft.named ? draft.name : draft.name || suggested(draft);
  const ready = !!name.trim() && !!draft.owner.trim();
  return (
    <Step title={t("Almost there")} at={4} of={4} onBack={onBack}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          const final = { ...draft, name };
          set(final);
          onReady(final);
        }}
      >
        <div className="preview">
          <Scene kind={draft.style} color={colorFor(name.trim())} />
          <div>
            <b>{name.trim() || t("Trip name")}</b>
            <small>
              {[draft.place?.name, dates(draft, locale())].filter(Boolean).join(" · ") || t("No dates yet")}
            </small>
          </div>
        </div>
        <label>
          {t("Trip name")}
          <input
            id="newname"
            value={name}
            maxLength={60}
            required
            autoComplete="off"
            onChange={(e) => set({ name: e.target.value, named: true })}
          />
        </label>
        <label>
          {draft.forOther ? t("The owner’s name") : t("Your name")}
          <input
            id="newowner"
            value={draft.owner}
            maxLength={40}
            required
            autoComplete={draft.forOther ? "off" : "given-name"}
            onChange={(e) => set({ owner: e.target.value })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={!!draft.forOther}
            onChange={(e) => set({ forOther: e.target.checked, owner: "" })}
          />{" "}
          {t("Someone else will own this trip")}
        </label>
        <button className="btn primary big" disabled={!ready}>
          {t("Create the trip")}
        </button>
      </form>
    </Step>
  );
}
