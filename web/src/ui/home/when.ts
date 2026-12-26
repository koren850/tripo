// Trip dates on the home screen: "in 12 days", "day 3 of 6", which trip comes first. Dates are "YYYY-MM-DD" and compared
// with today on this phone.
const DAY = 86_400_000;
/** A deleted trip can be brought back for so many days (TRASH_DAYS in worker/trip/object.js). */
export const TRASH_DAYS = 30;
/** How many days a trip deleted at this moment can still be brought back. 0: it is being erased. */
export const daysLeft = (deletedAt: number | null | undefined, now = Date.now()) =>
  Math.max(0, Math.ceil(((deletedAt ?? now) - now) / DAY + TRASH_DAYS));
/** A date as a moment, in milliseconds. All dates are taken at midnight UTC, so days are always of the same length. */
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** Whether it is a date at all. */
const ok = (d?: string): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(ms(d));
/** The date n days after a date. */
export const dayAfter = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
/** How many days from one date to another. */
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
/** Today's date on this phone. */
export const today = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** Where a trip is in time. days: until it starts. day: today is its day number so-and-so, of so many. */
export type When =
  | { kind: "soon"; days: number }
  | { kind: "now"; day: number; of: number | null }
  | { kind: "past" }
  | { kind: "open" };
/** A trip's first and last day. With only one of them known, that one is both. */
function firstAndLast(trip: { start?: string; end?: string }): [string, string] | [null, null] {
  if (ok(trip.start)) return [trip.start, ok(trip.end) ? trip.end : trip.start];
  return ok(trip.end) ? [trip.end, trip.end] : [null, null];
}
/** open: a trip without dates. One without an end counts as over the day after it began. */
export function when(trip: { start?: string; end?: string }, now = today()): When {
  const [start, end] = firstAndLast(trip);
  if (!start || !end) return { kind: "open" };
  if (now < start) return { kind: "soon", days: daysBetween(now, start) };
  if (now > end) return { kind: "past" };
  return { kind: "now", day: daysBetween(start, now) + 1, of: ok(trip.end) ? daysBetween(start, end) + 1 : null };
}
const RANK = { now: 0, soon: 1, open: 2, past: 3 };
/** Under way first, then the next one, then those without dates, then the past ones, latest first. */
export function byDate<T extends { start?: string; end?: string; name?: string }>(trips: T[], now = today()): T[] {
  return trips
    .map((trip) => ({ trip, kind: when(trip, now).kind }))
    .sort(
      (a, b) =>
        RANK[a.kind] - RANK[b.kind] ||
        (a.kind === "past" ? -1 : 1) * (a.trip.start || "").localeCompare(b.trip.start || "") ||
        (a.trip.name || "").localeCompare(b.trip.name || ""),
    )
    .map((x) => x.trip);
}
/** "10–15 April 2027", in the language of the page. */
export function dates(trip: { start?: string; end?: string }, locale: string): string {
  const { start, end } = trip;
  const format = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  if (ok(start) && ok(end) && end > start) return format.formatRange(ms(start), ms(end));
  if (ok(start)) return format.format(ms(start));
  return ok(end) ? format.format(ms(end)) : "";
}
