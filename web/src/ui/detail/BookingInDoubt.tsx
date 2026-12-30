// A booked place that has moved to another day or time: is the booking still right? lib/booking.ts says when to ask.
import { plannedWhen } from "../../../../lib/booking.ts";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { isDate, longDay } from "../../lib/days";
import { focusNext } from "../../lib/focus";
import { safeUrl, type Place } from "../../lib/places";
import { useT } from "../../i18n";
import { Icon } from "../icons";

/** "Monday, 12 April · 19:30": the day and time that a booking is for. */
const whenBooked = (when: string) => {
  const [day, time] = when.split(" ");
  return [isDate(day) ? longDay(day) : day, time].filter(Boolean).join(" · ");
};
/** A booked place that has moved to another day or time: whether the booking still holds. */
export function BookingInDoubt({ id, p, canEdit }: { id: string; p: Place; canEdit: boolean }) {
  const t = useT();
  const bookUrl = safeUrl(p.bookUrl);
  const now = plannedWhen(p);
  const answer = (booked: boolean, said: string) => {
    if (!db.patchPlace(id, { booked })) return;
    focusNext("#planDay"); /* (the pressed button is gone) */
    useApp.getState().toast(said);
  };
  return (
    <div className="bookbox" id="bookCheck">
      <h3>
        <Icon n="calendar" size={18} /> {t("Is the booking still right?")}
      </h3>
      <p>
        {t("It was booked for: {when}", { when: whenBooked(String(p.bookedFor)) })}
        <br />
        {now ? t("Now in the plan: {when}", { when: whenBooked(now) }) : t("Now it isn’t in the plan any more.")}
      </p>
      {p.bookRef && <p>{t("Booking reference: {ref}", { ref: p.bookRef })}</p>}
      <div className="row">
        {canEdit && (
          <button className="btn primary" id="bookKept" onClick={() => answer(true, t("Booked"))}>
            {t("Yes, it’s right")}
          </button>
        )}
        {canEdit && (
          <button className="btn" id="bookAgain" onClick={() => answer(false, t("Not booked any more"))}>
            {t("No, not booked any more")}
          </button>
        )}
        {bookUrl && (
          <a className="btn" href={bookUrl} target="_blank" rel="noopener noreferrer">
            {t("Book online")} ↗
          </a>
        )}
      </div>
    </div>
  );
}
