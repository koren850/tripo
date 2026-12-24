// The part of the place form that only a stay has: its dates, what kind of place it is, and who sleeps there.
import type { Dispatch, SetStateAction } from "react";
import { locale, t as tt, useT } from "../../i18n";
import { STAY_TYPES, stayKind } from "../../lib/places";
import type { Member } from "../../lib/roster";
import { TRIP } from "../../lib/trip";
import type { Slip } from "./dates";
import { PeopleTicks, type FieldProps } from "./parts";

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

/** The dates, the type and the guests of a stay. slip: what is wrong with the dates, after saving was tried. */
export function StayFields({
  form,
  onField,
  slip,
  clearSlip,
  everyone,
  guests,
  setGuests,
}: FieldProps & {
  slip: Slip | null;
  clearSlip: () => void;
  everyone: Member[];
  guests: string[];
  setGuests: Dispatch<SetStateAction<string[]>>;
}) {
  const t = useT();
  return (
    <>
      <p className="note" id="f-everyone">
        {t(
          "Everyone on the trip can read this, the address and the notes too. Leave door codes out if that’s not what you want.",
        )}
      </p>
      <div className="row">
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
      {slip && (
        <p className="say wrong" id="f-dates-msg" role="alert">
          {datesProblem(slip)}
        </p>
      )}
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
      <PeopleTicks id="f-guests" title={t("Who stays here")} everyone={everyone} chosen={guests} setChosen={setGuests}>
        <span className="small">{t("Their distances and home button use this place.")}</span>
      </PeopleTicks>
    </>
  );
}
