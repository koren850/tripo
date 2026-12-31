// Planning from a place's page: its day of the trip, one press away, and then its time. (A day outside the trip is in the form.)
import { useMemo, useState } from "react";
import { isBookingInDoubt } from "../../../../lib/booking.ts";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { allDays, dayTile, isDate, longDay } from "../../lib/days";
import type { Place } from "../../lib/places";
import { focusNext, focusWhenThere } from "../../lib/focus";
import { useT } from "../../i18n";
import { Icon } from "../icons";
import { ChipRow } from "../list/ChipRow";
import { ClosedThen, PlanTime, whyNotThen } from "./PlanTime";

/** Known opening hours say that the place is closed then. */
export const ClosedThatDay = ({ p }: { p: Place }) =>
  isDate(p.day) ? <ClosedThen p={p} day={p.day} time={p.time} id="closedDay" /> : null;

/** "Add to a day", or "Change the day": opens the days of the trip as buttons. Once a day is chosen, its time is asked beside it. */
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
  const { toast } = useApp.getState();
  const choose = (chosen: string) => {
    if (chosen === day) return; // (it stands already; the button under the days takes it out)
    if (!db.patchPlace(id, { day: chosen })) return;
    const planned = t("Planned for {day}", { day: longDay(chosen) });
    const moved = useApp.getState().places.get(id);
    toast(moved && isBookingInDoubt(moved) ? `${planned}. ${t("Check the booking")}` : planned);
  };
  const takeOut = () => {
    if (!db.patchPlace(id, { day: null, time: null })) return;
    setOpen(false);
    focusNext("#planDay");
    toast(t("Taken out of the plan"));
  };
  return (
    <div className="planday">
      <button className="btn" id="planDay" aria-expanded={days.length ? open : undefined} onClick={start}>
        <Icon n="calendar" size={18} /> {day ? t("Change day or time") : t("Add to a day")}
      </button>
      {open && (
        <div className="dayrow">
          <ChipRow id="planDays" label={t("Day by day")}>
            {days.map((d) => {
              const [weekday, date] = dayTile(d);
              const closed = whyNotThen(p, d);
              return (
                <button
                  key={d}
                  className={`chip${closed ? " shut" : ""}`}
                  data-day={d}
                  aria-pressed={d === day}
                  aria-label={longDay(d)}
                  aria-description={closed || undefined}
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
      {open && day && (
        <div className="row planwhen">
          <PlanTime id={id} p={p} input="planTime" label={t("At what time?")} />
          <button
            className="btn primary"
            id="planOk"
            onClick={() => {
              setOpen(false);
              focusNext("#planDay");
            }}
          >
            {t("Save")}
          </button>
          <button className="btn" id="planOut" onClick={takeOut}>
            {t("Take it out of the plan")}
          </button>
        </div>
      )}
    </div>
  );
}
