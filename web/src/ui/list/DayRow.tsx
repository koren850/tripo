// The plan, day by day: a row with the days of the trip, the empty ones paler, above the order of the list, and where one
// sleeps at the top of an open day. Without any planned day, only someone who can plan one sees the row.
import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { useApp } from "../../data/store";
import { dayTile, isOutside, longDay, planDays, shortDay, stayOn } from "../../lib/days";
import { still } from "../../lib/layout";
import { slideFrom } from "../../lib/motion";
import { useIsOver } from "../../lib/visible";
import { isStay, stayLabel } from "../../lib/places";
import { useMayEdit, useMyId, useRoster } from "../../lib/roster";
import { field, useT } from "../../i18n";
import { Icon } from "../icons";
import { ChipRow } from "./ChipRow";

/** The row of days, if there are any. */
export const DayRow = memo(function DayRow() {
  const places = useApp((s) => s.places);
  const trip = useApp((s) => s.trip);
  const today = useApp((s) => s.today);
  const canPlan = useMayEdit();
  const over = useIsOver();
  const planner = canPlan && !over;
  const days = useMemo(() => planDays(places.values(), trip, today, planner), [places, trip, today, planner]);
  const planned = useMemo(() => new Set([...places.values()].filter((p) => !isStay(p)).map((p) => p.day)), [places]);
  return days.length > 0 && <Days days={days} planned={planned} today={today} />;
});

type DaysProps = { days: string[]; planned: Set<string | undefined>; today: string };
/** Most changes of a place leave the days as they were. */
const sameDays = (a: DaysProps, b: DaysProps) =>
  a.today === b.today &&
  a.days.join() === b.days.join() &&
  a.planned.size === b.planned.size &&
  [...a.planned].every((day) => b.planned.has(day));
/** planned: the days that have plans. */
const Days = memo(function Days({ days, planned, today }: DaysProps) {
  const t = useT();
  const day = useApp((s) => s.filters.day);
  const trip = useApp((s) => s.trip);
  // The open day stands in the middle, and as long as there is none, today. Only at first: "All days" leaves the row where it is.
  const first = useRef(true);
  const before = useRef(day);
  useLayoutEffect(() => {
    const row = document.getElementById("days");
    const tile = row?.querySelector(`[data-day="${day || (first.current ? today : "")}"]`);
    const behavior = first.current || still() ? "auto" : "smooth";
    first.current = false;
    const chosen = row?.querySelector(`[data-day="${day}"]`) ?? null;
    slideFrom(row?.querySelector(`[data-day="${before.current}"]`) ?? null, chosen, "::before");
    before.current = day;
    if (!row || !tile) return;
    const box = row.getBoundingClientRect();
    const at = tile.getBoundingClientRect();
    row.scrollBy({ left: at.left + at.width / 2 - (box.left + box.width / 2), behavior });
  }, [day]);
  const choose = (chosen: string) => useApp.getState().setFilters({ day: chosen === day ? "" : chosen });
  return (
    <div className="dayrow">
      <ChipRow id="days" label={t("Day by day")}>
        <button className="chip" data-day="" aria-pressed={!day} onClick={() => choose("")}>
          {t("All days")}
        </button>
        {days.map((d) => {
          const [weekday, date] = dayTile(d);
          const now = d === today;
          return (
            <button
              key={d}
              className={planned.has(d) ? "chip" : "chip free"}
              data-day={d}
              aria-pressed={d === day}
              aria-current={now ? "date" : undefined}
              aria-description={[longDay(d), !planned.has(d) && t("Nothing planned for this day.")]
                .filter(Boolean)
                .join(". ")}
              onClick={() => choose(d)}
            >
              <small>{now ? t("Today") : weekday}</small> {/* (28 alone would look like a day of the trip) */}
              {isOutside(d, trip) ? shortDay(d, trip.start || today) : date}
            </button>
          );
        })}
      </ChipRow>
    </div>
  );
}, sameDays);

/** Where one sleeps that night: the start of an open day. */
export function DayStay({ day }: { day: string }) {
  const places = useApp((s) => s.places);
  const me = useMyId();
  useRoster();
  useT(); // its label is in the person's language
  const id = useMemo(() => stayOn(places, me, day), [places, me, day]);
  const stay = id ? places.get(id) : undefined;
  if (!id || !stay) return null;
  const label = stayLabel(stay, me);
  const name = field(stay, "name");
  return (
    <button className="daystay" data-id={id} onClick={() => useApp.getState().openDetail(id)}>
      <Icon n="home" size={18} />
      <span>
        <b>{label}</b>
        {name !== label && <> · {name}</>}
      </span>
    </button>
  );
}
