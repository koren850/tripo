// The time of a history entry. An imported row may hold any number.
import { TRIP } from "../../lib/trip";
import { locale } from "../../i18n";

/** Whether a Date can hold it: 8.64e15 ms on either side of 1970 is as far as they go. */
export const isMoment = (ms: number) => Math.abs(ms) <= 8.64e15;

/** "Mon 12 Apr, 14:05", in the trip's time zone; "" when it is not a moment in time. */
export function when(ms: number) {
  if (!isMoment(ms)) return "";
  return new Intl.DateTimeFormat(locale(), {
    timeZone: TRIP.tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}
