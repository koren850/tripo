// What a booking is for. A booked place that moves to another day is still booked, but perhaps for the wrong one: its field
// bookedFor keeps the day and time of the booking, so that the app can ask. The store notes it (worker/trip/store.ts), and
// the app does the same for an edit that waits.
import type { Doc } from "./types.ts";

/** When a place is planned for, as bookedFor holds it: "2027-04-12 19:30", or the day alone. "" for a stay, which has nights. */
export function plannedWhen(place: Doc): string {
  return place.day && place.cat !== "stay" ? [place.day, place.time].filter(Boolean).join(" ") : "";
}

/** Notes in `next` what the booking is for. prev: the place before the change; sent: what was sent. Whoever says "booked"
 *  (also of a place that is booked already) means the day it is planned for now. A bookedFor of their own stays. */
export function noteBooking(prev: Doc | null | undefined, sent: Doc, next: Doc): void {
  if (!next.booked) {
    delete next.bookedFor;
    return;
  }
  if (sent.bookedFor !== undefined) return;
  const isSaid = !prev?.booked || !!sent.booked;
  const when = isSaid ? plannedWhen(next) : prev.bookedFor || plannedWhen(prev);
  if (when) next.bookedFor = when;
  else delete next.bookedFor;
}

/** Whether the booking is for another day or time than the plan says. A time that only one of them has is no difference. */
export function isBookingInDoubt(place: Doc): boolean {
  if (!place.booked || !place.bookedFor || place.done) return false;
  const [day, time] = String(place.bookedFor).split(" ");
  const [dayNow, timeNow] = plannedWhen(place).split(" ");
  return day !== dayNow || (!!time && !!timeNow && time !== timeNow);
}
