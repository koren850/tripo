// Trip dates on the home screen: "in 12 days", "day 3 of 6", which trip comes first. Dates are "YYYY-MM-DD" and compared
// with today on this phone.
const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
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
/** open: a trip without dates. One without an end counts as over the day after it began. */
export function when(trip: { start?: string; end?: string }, now = today()): When {
  const start = ok(trip.start) ? trip.start : ok(trip.end) ? trip.end : null;
  const end = ok(trip.end) ? trip.end : start;
  if (!start || !end) return { kind: "open" };
  if (now < start) return { kind: "soon", days: daysBetween(now, start) };
  if (now > end) return { kind: "past" };
  return { kind: "now", day: daysBetween(start, now) + 1, of: ok(trip.end) ? daysBetween(start, end) + 1 : null };
}
const RANK = { now: 0, soon: 1, open: 2, past: 3 };
/** Under way first, then the next one, then those without dates, then the past ones, latest first. */
export function byDate<T extends { start?: string; end?: string; name?: string }>(trips: T[], now = today()): T[] {
  return trips
    .map((t) => ({ t, w: when(t, now) }))
    .sort(
      (a, b) =>
        RANK[a.w.kind] - RANK[b.w.kind] ||
        (a.w.kind === "past" ? -1 : 1) * (a.t.start || "").localeCompare(b.t.start || "") ||
        (a.t.name || "").localeCompare(b.t.name || ""),
    )
    .map((x) => x.t);
}
/** "10–15 April 2027", in the language of the page. */
export function dates(trip: { start?: string; end?: string }, locale: string): string {
  const { start, end } = trip;
  const f = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  if (ok(start) && ok(end) && end > start) return f.formatRange(ms(start), ms(end));
  return ok(start) ? f.format(ms(start)) : ok(end) ? f.format(ms(end)) : "";
}
