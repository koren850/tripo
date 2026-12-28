// Planning from a place's page: its day of the trip, one press away. (The time, and a day outside the trip, are in the form.)
import { useMemo, useState } from "react";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { allDays, dayTile, isDate, longDay } from "../../lib/days";
import { closedOn } from "../../lib/open";
import type { Place } from "../../lib/places";
import { focusNext, focusWhenThere } from "../../lib/focus";
import { useT } from "../../i18n";
import { Icon } from "../icons";
import { ChipRow } from "../list/ChipRow";

/** Known opening hours say that the place is closed on its day. */
export function ClosedThatDay({ p }: { p: Place }) {
  const t = useT();
  if (!isDate(p.day) || !closedOn(p.open, p.day)) return null;
  return (
    <p className="closedday" id="closedDay">
      <Icon n="clock" size={16} /> {t("Closed on that day")}
    </p>
  );
}

/** "Add to a day", or "Change the day": opens the days of the trip as buttons. A press on the chosen one takes it out. */
export function PlanDay({ id, p }: { id: string; p: Place }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const trip = useApp((s) => s.trip);
  const today = useApp((s) => s.today);
  const days = useMemo(() => allDays(trip), [trip]);
  const day = isDate(p.day) ? p.day : "";
  const start = () => {
    if (days.length) return setOpen(!open);
    // A trip without dates (or a very long one): any day, in the form.
    useApp.getState().openForm(id);
    focusWhenThere("#f-day");
  };
  const choose = (chosen: string) => {
    const out = chosen === day;
    db.patchPlace(id, out ? { day: null, time: null } : { day: chosen });
    setOpen(false);
    focusNext("#planDay");
    useApp.getState().toast(out ? t("Taken out of the plan") : t("Planned for {day}", { day: longDay(chosen) }));
  };
  return (
    <div className="planday">
      <button className="btn" id="planDay" aria-expanded={days.length ? open : undefined} onClick={start}>
        <Icon n="calendar" size={18} /> {day ? t("Change the day") : t("Add to a day")}
      </button>
      {open && (
        <div className="dayrow">
          <ChipRow id="planDays" label={t("Day by day")}>
            {days.map((d) => {
              const [weekday, date] = dayTile(d);
              const closed = closedOn(p.open, d);
              return (
                <button
                  key={d}
                  className={`chip${closed ? " shut" : ""}`}
                  data-day={d}
                  aria-pressed={d === day}
                  aria-label={longDay(d)}
                  aria-description={closed ? t("Closed on that day") : undefined}
                  onClick={() => choose(d)}
                >
                  <small>{d === today ? t("Today") : weekday}</small>
                  {date}
                </button>
              );
            })}
          </ChipRow>
        </div>
      )}
    </div>
  );
}
