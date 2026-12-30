// The part of the place form that only a stay has: its dates, what kind of place it is, and who sleeps there.
import { locale, t as tt, useT } from "../../i18n";
import { STAY_TYPES, stayKind } from "../../lib/places";
import { TRIP } from "../../lib/trip";
import { slipIn } from "./check";
import type { Slip } from "./dates";
import { FieldWrong, PeopleTicks } from "./parts";
import type { PlaceForm } from "./usePlaceForm";

/** "3 May 2027 – 9 May 2027": the days of the trip. */
function tripDays() {
  const format = new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return [TRIP.start, TRIP.end]
    .filter(Boolean)
    .map((day) => format.format(new Date(day!)))
    .join(" – ");
}
/** What is wrong with the dates, in words. */
function datesProblem({ why }: Slip) {
  switch (why) {
    case "order":
      return tt("The check-out is before the check-in.");
    case "alone":
      return tt("Add the check-in too, or clear the check-out.");
    case "half":
      return tt("That date isn’t complete.");
    case "outside":
      return tt("That day is outside the trip: {dates}.", { dates: tripDays() });
  }
}

/** The dates, the type and the guests of a stay. */
export function StayFields({
  form: { values, change, onField, everyone, problem, clearProblem },
}: {
  form: PlaceForm;
}) {
  const t = useT();
  const { f: form, guests } = values;
  const slip = slipIn(problem, "from", "to");
  const clearSlip = () => clearProblem("from", "to");
  return (
    <>
      <p className="note" id="f-everyone">
        {t(
          "Everyone on the trip can read this, the address and the notes too. Leave door codes out if that’s not what you want.",
        )}
      </p>
      <div className="row daterow">
        <label>
          {t("Check-in")}
          <input
            type="date"
            id="f-from"
            value={form.from}
            min={TRIP.start}
            max={TRIP.end}
            aria-invalid={slip?.at === "from"}
            aria-describedby={slip?.at === "from" ? "f-dates-msg" : undefined}
            onChange={(e) => {
              onField("from")(e);
              clearSlip();
            }}
          />
        </label>
        <label>
          {t("Check-out")}
          <input
            type="date"
            id="f-to"
            value={form.to}
            min={form.from || TRIP.start}
            aria-invalid={slip?.at === "to"}
            aria-describedby={slip?.at === "to" ? "f-dates-msg" : undefined}
            onChange={(e) => {
              onField("to")(e);
              clearSlip();
            }}
          />
        </label>
      </div>
      {slip && <FieldWrong id="f-dates-msg" text={datesProblem(slip)} />}
      <label>
        {t("Type")}
        <select id="f-staytype" value={form.stayType} onChange={onField("stayType")}>
          {STAY_TYPES.map((type) => (
            <option key={type} value={type}>
              {stayKind(type)}
            </option>
          ))}
        </select>
      </label>
      <PeopleTicks
        id="f-guests"
        title={t("Who stays here")}
        everyone={everyone}
        chosen={guests}
        setChosen={(next) => change((now) => ({ guests: next(now.guests) }))}
      >
        <span className="small">
          {guests.length || everyone.length < 2
            ? t("Their distances and home button use this place.")
            : t("Nobody ticked: it counts for everyone.")}
        </span>
      </PeopleTicks>
    </>
  );
}
