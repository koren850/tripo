// Stays: where each person sleeps (category "stay"), and the trip's days in words. Everyone's own stay is their home on the
// map, and with dates it moves with them.
import { t, tk, names, locale } from "../i18n";
import { dateFormat } from "./dateFormat";
import { STAY_TYPES } from "../../../lib/shared.ts";
import { own } from "./own";
import type { Place } from "./places";
import { namesOf } from "./roster";
import { TRIP } from "./trip";

export { STAY_TYPES };

/** Whether it is where people sleep ("trip" is an old word for it). */
export const isStay = (p?: Place | null) => !!p && (p.cat === "stay" || p.cat === "trip");

/* ---------- days ---------- */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
let days: Intl.DateTimeFormat | null = null;
let daysOf: string | undefined; // kept: this is asked at every change of the trip
/** Today in the trip's time zone, "YYYY-MM-DD". */
export const tripToday = () => {
  // (without a time zone: the phone's, which may travel)
  if (!days || !TRIP.tz || daysOf !== TRIP.tz) {
    daysOf = TRIP.tz;
    days = new Intl.DateTimeFormat("en-GB", {
      timeZone: TRIP.tz || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
  // Put together from its parts: no language writes a date like this in every browser (Chrome 110 changed Canada's).
  const parts = Object.fromEntries(days.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
/** "2027-04-12" → "12 April", in the person's language. */
export const niceDate = (day?: string) => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
  if (!parts) return day || "";
  const [, year, month, date] = parts.map(Number);
  return dateFormat(locale(), { day: "numeric", month: "long", timeZone: "UTC" }).format(
    Date.UTC(year, month - 1, date),
  );
};
/** A stay's dates in words: "30 November – 2 December". */
export const stayDates = (p: Place) => {
  if (!DAY.test(p.from || "")) return "";
  return DAY.test(p.to || "") ? `${niceDate(p.from)} – ${niceDate(p.to)}` : niceDate(p.from);
};
/** When a place is planned, short: "Mon, 12 April, 20:30". "": it isn't. */
export const plannedFor = (p: Pick<Place, "day" | "time">) => {
  const format = { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" } as const;
  const day = DAY.test(p.day || "") ? dateFormat(locale(), format).format(new Date(`${p.day}T00:00:00Z`)) : "";
  return [day, p.time].filter(Boolean).join(", ");
};

/* ---------- whose stay ---------- */
/** The stay of a person (me: their id): among the stays listing them as a guest (or, if none does, all stays), the one they're in
 *  today when stays have dates (from = check-in, to = check-out day); else a stay without dates; else the next one
 *  coming up (before the trip: the first); else the last. Without dates: the first listing them, else the first by order. */
export function homeOf(places: Map<string, Place>, me: string | null, today = tripToday()): string | null {
  const stays = [...places].filter(([, p]) => isStay(p));
  const mine = me ? stays.filter(([, p]) => Array.isArray(p.guests) && p.guests.includes(me)) : [];
  const pool = mine.length ? mine : stays.sort((a, b) => (a[1].order ?? 1e9) - (b[1].order ?? 1e9));
  if (!pool.length) return null;

  const dated = pool.filter(([, p]) => DAY.test(p.from || "")).sort((a, b) => (a[1].from! < b[1].from! ? -1 : 1));
  const running = dated.filter(([, p]) => p.from! <= today && (!DAY.test(p.to || "") || today < p.to!));
  if (running.length) {
    // (Of several, the one that began last: a stay without a check-out day ends when the next begins, and a night in a
    // hut goes before the flat.)
    const [now] = running.reduce((a, b) => (a[1].from! >= b[1].from! ? a : b));
    return now;
  }
  const undated = pool.find(([, p]) => !DAY.test(p.from || ""));
  if (undated) return undated[0];
  const [next] = dated.find(([, p]) => p.from! > today) || dated[dated.length - 1];
  return next;
}

/** The nights of the trip that a new stay of this person (me: their id) is likely for: all of them, or those after the stays
 *  they have. Nothing when that can't be told: these go to the end already (then the new one is beside another), or one has
 *  no dates. */
export function nightsLeft(
  places: Map<string, Place>,
  { start = "", end = "" }: { start?: string; end?: string },
  me: string | null,
): Pick<Place, "from" | "to"> {
  if (!DAY.test(start) || !DAY.test(end) || start >= end) return {};
  const stays = [...places.values()].filter((p) => isStay(p) && !isOthers(p, me));
  if (!stays.length) return { from: start, to: end };
  if (stays.some((p) => !DAY.test(p.from || "") || !DAY.test(p.to || ""))) return {};
  const from = stays
    .map((p) => p.to!)
    .sort()
    .at(-1)!;
  return from > start && from < end ? { from, to: end } : {};
}

/** A stay with other people's names on it, and not this person's: nobody should think that a bed there is theirs. */
export const isOthers = (p: Place, me: string | null) => !!me && !!p.guests?.length && !p.guests.includes(me);

/* ---------- its name ---------- */
const KINDS: Record<string, string> = {
  apartment: tk("apartment"),
  hotel: tk("hotel"),
  house: tk("house"),
  hostel: tk("hostel"),
  camping: tk("campsite"),
  hut: tk("mountain hut"),
};
/** The kind of stay in words ("Airbnb" is a name, not translated). */
export const stayKind = (p: Place | string) => {
  const type = typeof p === "string" ? p : p.stayType || "";
  if (type === "airbnb") return "Airbnb";
  return own(KINDS, type) ? t(KINDS[type]) : t("stay");
};
/** "Our Airbnb" for the people staying there, "Anna and Ben’s Airbnb" for everyone else. mid: inside a sentence
 *  ("5 min walk from our Airbnb"; languages without capitals translate both the same). me: a person's id. */
export function stayLabel(p: Place, me: string | null, mid = false): string {
  const guests = namesOf(p.guests);
  const kind = stayKind(p);
  if (!guests.length) return p.name;
  if (!me || !p.guests!.includes(me)) return t("{names}’s {kind}", { names: names(guests), kind });
  const several = guests.length > 1;
  if (mid) return several ? t("our {kind}", { kind }) : t("my {kind}", { kind });
  return several ? t("Our {kind}", { kind }) : t("My {kind}", { kind });
}
