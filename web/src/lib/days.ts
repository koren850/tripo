// The plan, day by day: which days the list offers, the order of the places of one day, and where people sleep that night.
import { locale } from "../i18n";
import { dayAfter, daysBetween } from "../ui/home/when";
import { dateFormat } from "./dateFormat";
import { dayName } from "./open";
import { homeOf, isStay, niceDate } from "./stays";
import type { Place } from "./places";

/** Whether this is a date the app can show: "2027-04-12". */
export const isDate = (day: unknown): day is string =>
  typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`));

/** A trip of up to so many days shows all of them, a longer one only those with plans. */
const ALL_DAYS = 14;
/** …and to choose one from, up to so many. */
const CHOICE = 62;
/** Every day of the trip from its first to its last; none when that isn't known, or when they are more than `most`. */
export function allDays({ start, end }: { start?: string; end?: string }, most = CHOICE): string[] {
  if (!isDate(start) || !isDate(end)) return [];
  const count = daysBetween(start, end) + 1;
  return count > 0 && count <= most ? Array.from({ length: count }, (_, n) => dayAfter(start, n)) : [];
}
/** The days that have plans, in order, with the empty ones of a short trip (ALL_DAYS), and today while the trip is under way.
 *  Without any plan there are no days at all, unless `planner`: for someone who can plan, a short trip shows its days as soon
 *  as there is a place to put on one. */
export function planDays(
  places: Iterable<Place>,
  trip: { start?: string; end?: string },
  today: string,
  planner = false,
): string[] {
  const days = new Set<string>();
  let any = false;
  for (const p of places) {
    if (isStay(p)) continue;
    any = true;
    if (isDate(p.day)) days.add(p.day);
  }
  const whole = allDays(trip, ALL_DAYS);
  if (!days.size && !(planner && any && whole.length)) return [];
  for (const day of whole) days.add(day);
  const { start, end } = trip;
  if (isDate(today) && isDate(start) && start <= today && today <= (isDate(end) ? end : start)) days.add(today);
  return [...days].sort();
}

/** The order of one day: by time, then what has none. (Done or not: the day stays as it was planned.) */
export const byTime = (a: Place, b: Place) => {
  const [one, other] = [a.time || "~", b.time || "~"]; // ("~" comes after every digit)
  if (one === other) return 0;
  return one < other ? -1 : 1;
};

/** Where this person sleeps in the night after a day, or null. (homeOf always has an answer, also the next stay or the last
 *  one; here only a stay of that night counts, or one without dates.) */
export function stayOn(places: Map<string, Place>, me: string | null, day: string): string | null {
  const id = homeOf(places, me, day);
  const stay = id ? places.get(id) : undefined;
  if (!stay) return null;
  if (isDate(stay.from) && stay.from > day) return null;
  return isDate(stay.to) && stay.to <= day ? null : id;
}

/** "Monday, 12 April", in the person's language. */
export const longDay = (day: string) => `${dayName(day, locale())}, ${niceDate(day)}`;
/** "11 Dec", and with the year when that is not this one. */
export const shortDay = (day: string, today: string) => {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  return dateFormat(locale(), { day: "numeric", month: "short", year, timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );
};
/** Whether a trip with dates doesn't have this day. */
export const isOutside = (day: string, { start, end }: { start?: string; end?: string }) =>
  (isDate(start) && day < start) || (isDate(end) && day > end);
/** A day as two short lines, like a calendar has it: "Mon", "12". */
export const dayTile = (day: string): [weekday: string, date: string] => {
  const at = new Date(`${day}T00:00:00Z`);
  const word = (format: Intl.DateTimeFormatOptions) => dateFormat(locale(), { ...format, timeZone: "UTC" }).format(at);
  return [word({ weekday: "short" }), word({ day: "numeric" })];
};
