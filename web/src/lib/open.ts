// Opening hours (place.open): whether a place is open now, in the trip's time zone, and its week in words. A day that is
// not in them is unknown, an empty list is closed, and an end before its start is after midnight.
import { dateFormat } from "./dateFormat";
import { TRIP } from "./trip";

/** One day's opening hours: [from, to] in "HH:MM". */
export type Hours = [string, string][];
/** The keys of the days in OpenHours. */
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
/** A place's hours that the app can calculate with (docs/CONTRACTS.md, "Fields of a place"). */
export type OpenHours = Partial<Record<(typeof DAYS)[number], Hours>> & { except?: Record<string, Hours> };
/** A day (YYYY-MM-DD) and the minutes since its midnight. */
export type Clock = { day: string; min: number };

const FULL = 1440;
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
/** The date n days after a date. */
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (day: string) => DAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7];
/** One day's hours as minutes, in order; an end after midnight is more than 1440. null: unknown. */
function hoursOn(open: OpenHours, day: string): [number, number][] | null {
  const h = open.except?.[day] ?? open[weekday(day)];
  if (!Array.isArray(h)) return null;
  return h
    .map(([a, b]): [number, number] => {
      const from = minutes(a);
      const to = minutes(b);
      return [from, to > from ? to : to + FULL];
    })
    .sort((a, b) => a[0] - b[0]);
}
/** One day's hours as they are known (undefined: they aren't), and whether it is open at a time of that day, also from the
 *  evening before. */
export function dayHours(open: OpenHours, day: string, time?: string): { hours: Hours | undefined; isOpenAt: boolean } {
  const min = time ? minutes(time) : NaN;
  const today = hoursOn(open, day);
  const before = hoursOn(open, addDays(day, -1)) || [];
  const isOpenAt = [...before.map(([a, b]) => [a - FULL, b - FULL]), ...(today || [])].some(
    ([a, b]) => a <= min && min < b,
  );
  return { hours: today?.map(([a, b]) => [clockIn(a), clockIn(b)]), isOpenAt };
}
/** Minutes since midnight as "HH:MM"; the end of the day is "24:00". */
export const clockIn = (min: number) => (min === FULL ? "24:00" : text(min));
const text = (min: number) =>
  `${String(Math.floor((min % FULL) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Whether a place is open now, and until or from when. */
export type OpenState =
  | { open: true; until: string | null }
  | { open: false; today: boolean; next: { day: string; inDays: number; at: string } | null };
/** null: nothing is known about now. until: null when it stays open for a day or longer. today: it opens at some
 *  time today, or was open. next: when it opens again, if that is known. */
export function openState(open: OpenHours | undefined, now: Clock): OpenState | null {
  if (!open || typeof open !== "object") return null;
  const today = hoursOn(open, now.day);
  const before = hoursOn(open, addDays(now.day, -1)) || [];
  const running = [...before.map(([a, b]): [number, number] => [a - FULL, b - FULL]), ...(today || [])].filter(
    ([a, b]) => a <= now.min && now.min < b,
  );
  if (running.length) {
    // Hours that go on without a break count as one: "until 24:00" and "from 00:00" the next day.
    const later = [
      ...(today || []),
      ...(hoursOn(open, addDays(now.day, 1)) || []).map(([a, b]): [number, number] => [a + FULL, b + FULL]),
    ];
    let end = Math.max(...running.map(([, b]) => b));
    for (const [a, b] of later) if (a <= end && b > end) end = b;
    // (Longer than a day: "until 18:00" would read as today's.)
    return { open: true, until: end - now.min >= FULL ? null : text(end) };
  }
  if (!today) return null;
  for (let inDays = 0; inDays <= 7; inDays++) {
    const day = addDays(now.day, inDays);
    const h = inDays ? hoursOn(open, day) : today;
    if (!h) break; // from here on nobody knows
    const first = h.find(([a]) => inDays > 0 || a > now.min);
    if (first) return { open: false, today: today.length > 0, next: { day, inDays, at: text(first[0]) } };
  }
  return { open: false, today: today.length > 0, next: null };
}

/** What the clock says where the trip is. */
export function tripClock(now = new Date(), tz = TRIP.tz): Clock {
  const p = Object.fromEntries(
    dateFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
/** "Tuesday", in a language. day: a date, or a key of the week. */
export function dayName(day: string, locale: string, weekday: "long" | "short" = "long") {
  const i = (DAYS as readonly string[]).indexOf(day);
  const date = i < 0 ? day : `2024-01-0${i + 1}`; // (1 January 2024 was a Monday)
  return dateFormat(locale, { weekday, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}
/** The week, with days in a row that have the same hours as one: [first day, last day, hours]. */
export function weekOf(open: OpenHours): [string, string, Hours][] {
  const out: [string, string, Hours][] = [];
  DAYS.forEach((d, i) => {
    const h = open[d];
    const last = out.at(-1);
    if (!Array.isArray(h)) return;
    if (last && last[1] === DAYS[i - 1] && hoursText(last[2]) === hoursText(h)) last[1] = d;
    else out.push([d, d, h]);
  });
  return out;
}
/** Open the whole day. */
export const allDay = (h: Hours) =>
  h.length === 1 && h[0][0] === "00:00" && (h[0][1] === "24:00" || h[0][1] === "00:00");
/** "09:00–12:00, 14:00–18:00" */
export const hoursText = (h: Hours) => h.map(([a, b]) => `${a}–${b}`).join(", ");

/** Words that say nothing the week doesn't. */
const PLAIN = ["open", "closed", "daily", "every", "day", "everyday", "from", "to", "until", "and"];
const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}]+/gu) || [];
const TIME = /(\d{1,2})(?:[:.](\d{2}))?(?:\s?([ap])\.?m\b\.?)?/g;
/** Whether opening hours in words say something that the week in `open` doesn't: "last entry 17:15", "ring the bell".
 *  When in doubt they do. locales: for the names of the days. closed: how "closed" and "all day" are said here. */
export function saysMore(text: string, open: OpenHours, locales: string[], [closed, whole]: string[]): boolean {
  const week = DAYS.map((d) => open[d]);
  if (!week.every(Array.isArray)) return true; // a day that isn't known: the words may name it
  const known = new Set((week as Hours[]).flat(2).map((time) => minutes(time) % FULL));
  let more = false;
  const rest = text.toLowerCase().replace(TIME, (_, h, m, half) => {
    const hour = half ? (Number(h) % 12) + (half === "p" ? 12 : 0) : Number(h);
    if (!known.has((hour * 60 + Number(m || 0)) % FULL)) more = true;
    return " ";
  });
  const names = locales.flatMap((locale) =>
    DAYS.flatMap((d) => [dayName(d, locale), dayName(d, locale, "short")].flatMap(wordsOf)),
  );
  const plain = new Set([...PLAIN, ...names, ...wordsOf(closed), ...wordsOf(whole)]);
  const words = wordsOf(rest);
  const isClosed = words.some((word) => word === "closed" || wordsOf(closed).includes(word));
  if (isClosed && !(week as Hours[]).some((hours) => !hours.length)) return true;
  return more || words.some((word) => !plain.has(word)) || /[^\p{L}\p{M}\s.,;:&()|·–—~-]/u.test(rest);
}
