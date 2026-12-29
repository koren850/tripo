// Opening hours as people type them ("Tue–Sat 13:00–22:30, Sun closed"), read into hours that the app can reckon with
// (OpenHours in open.ts). It reads only what it is sure of: a text with anything else in it ("Nov–Mar 9–16", "by
// appointment") stays a text, because a wrong "Closed on that day" is worse than none.
import { t, locale } from "../i18n";
import { DAYS, clockIn, dayName, dayHours, type Hours, type OpenHours } from "./open";
import type { Place } from "./places";

/** days: which days it is open is known, the times are not ("Thu–Sat from 21:00"). */
export type ReadHours = { open: OpenHours; daysOnly: boolean };

/* ---------- words ---------- */
const CLOSED = ["closed", "geschlossen", "ruhetag", "fermé", "cerrado", "fechado", "chiuso", "zatvorené", "закрыто"];
CLOSED.push("выходной", "зачинено", "вихідний", "tutup", "סגור", "مغلق", "बंद", "বন্ধ", "بند", "休息", "关闭");
const DAILY = ["daily", "everyday", "täglich", "diario", "diariamente", "ежедневно", "щодня", "denne", "יומי", "每天"];
const FROM = ["from", "ab", "von", "desde", "dès", "od", "dari", "from", "с", "від", "з", "מ"];
const UNTIL = [
  "to",
  "till",
  "til",
  "until",
  "bis",
  "hasta",
  "até",
  "do",
  "sampai",
  "до",
  "through",
  "thru",
  "עד",
  "a",
  "à",
  "al",
];
const NOTHING = ["open", "opens", "hours", "and", "every", "day", "days", "on", "geöffnet", "uhr", "und", "abierto"];
NOTHING.push("aberto", "ouvert", "et", "y", "e", "de", "das", "às", "הימים", "יום", "ימים", "פתוח", "h", "dan");
const WEEK: Record<string, number[]> = {
  weekdays: [0, 1, 2, 3, 4],
  weekday: [0, 1, 2, 3, 4],
  weekend: [5, 6],
  weekends: [5, 6],
};
const HOLIDAYS = /holiday|feiertag|festivo|férié|feriado/i;
const plain = (word: string) => word.toLowerCase().replace(/[.'’׳״]/g, "");

/** The names of the days in a language, long and short, in their words (made once: Intl is slow, and lists are long). */
const namesIn = new Map<string, { long: string; words: string[] }[]>();
function daysIn(language: string) {
  let names = namesIn.get(language);
  if (!names) {
    names = DAYS.map((day) => ({
      long: plain(dayName(day, language)),
      words: (["long", "short"] as const)
        .flatMap((length) => dayName(day, language, length).split(/[\s-]+/))
        .map(plain)
        .filter((name) => !NOTHING.includes(name)),
    }));
    namesIn.set(language, names);
  }
  return names;
}

/** Which day a word names, in one of these languages: "Tue", "tues", "Tuesdays", "Di", "שלישי", "ג". -1: none. */
function dayOf(word: string, locales: string[]): number {
  for (const language of locales) {
    const week = daysIn(language);
    for (const [i, { words }] of week.entries()) {
      if (words.includes(word) || words.includes(word.replace(/s$/, ""))) return i;
      // The start of its name, when no other day starts like it: "tues", "thur", "mitt".
      if (word.length < 2 || !words.some((name) => name.startsWith(word.replace(/s$/, "")) && word.length > 2))
        continue;
      if (!week.some(({ long }, other) => other !== i && long.startsWith(word))) return i;
    }
  }
  if (word === "ש") return 5; // (Saturday, beside the other letters of the Hebrew week)
  // Two letters: "Mo", "Tu".
  const two = ["mo", "tu", "we", "th", "fr", "sa", "su"].indexOf(word);
  return two;
}

/* ---------- a text, in pieces ---------- */
type Piece =
  | { is: "day"; day: number }
  | { is: "days"; days: number[] }
  | { is: "time"; min: number; half: string; bare: boolean }
  | { is: "dash" | "closed" | "daily" | "from" | "until" | "allday" };

/** The pieces of one clause. null: something in it isn't understood. */
function piecesOf(clause: string, locales: string[]): Piece[] | null {
  const pieces: Piece[] = [];
  const next =
    /\s*(?:(24\s?\/\s?7|24\s?(?:hours|h\b))|(\d{1,2})(?:[:.h](\d{2}))?\s?(?:h\b|uhr\b)?\s?([ap])?(?:\.?m\b\.?)?(?!\d)|([–—\-~〜～־]|\bto\b)|([\p{L}\p{M}'’׳״]+\.?)|([:&+/]))/giuy;
  let at = 0;
  while (at < clause.length && /\S/.test(clause.slice(at))) {
    next.lastIndex = at;
    const found = next.exec(clause);
    if (!found || !found[0]) return null;
    at = next.lastIndex;
    const [, whole, hour, minute, half, dash, letters] = found;
    if (whole) pieces.push({ is: "allday" });
    else if (hour) {
      const min = Number(hour) * 60 + Number(minute || 0);
      if (min > 1440 || Number(minute || 0) > 59) return null;
      pieces.push({ is: "time", min, half: (half || "").toLowerCase(), bare: !minute && !half });
    } else if (dash) pieces.push({ is: "dash" });
    else if (letters) {
      const word = plain(letters);
      const day = dayOf(word, locales);
      if (day >= 0) pieces.push({ is: "day", day });
      else if (Object.hasOwn(WEEK, word)) pieces.push({ is: "days", days: WEEK[word] });
      else if (CLOSED.includes(word) || word === plain(t("Closed"))) pieces.push({ is: "closed" });
      else if (DAILY.includes(word)) pieces.push({ is: "daily" });
      else if (word === "noon" || word === "midday") pieces.push({ is: "time", min: 720, half: "p", bare: false });
      else if (word === "midnight") pieces.push({ is: "time", min: 1440, half: "", bare: false });
      else if (FROM.includes(word)) pieces.push({ is: "from" });
      else if (UNTIL.includes(word)) pieces.push({ is: "until" });
      else if (!NOTHING.includes(word)) return null;
    }
  }
  return pieces;
}

type Time = Extract<Piece, { is: "time" }>;
/** From one time to another. null: it could be read in two ways ("9-5"). */
function range(from: Time, to: Time): [string, string] | null {
  const half = (time: Time, side: string) =>
    time.min < 780 && side ? (time.min % 720) + (side === "p" ? 720 : 0) : time.min;
  let a = half(from, from.half);
  const b = half(to, to.half);
  if (to.half && !from.half) {
    // "1–5 pm" is in the afternoon, "9–5 pm" starts in the morning
    const same = half(from, to.half);
    a = same < b ? same : half(from, "a");
  } else if (!to.half && !from.half && from.min >= 360 && from.min < 720 && to.min < from.min && to.min >= 180)
    return null;
  return [clockIn(a % 1440), clockIn(b)];
}

/* ---------- the whole text ---------- */
/** Some days, and what is said of them. days empty: of all that aren't named elsewhere. */
type Group = { days: number[][]; hours: Hours; closed: boolean; closedFirst: boolean; vague: boolean };

/** The languages that hours are tried in when the text's own and the reader's don't fit: someone with the app in German
 *  writes "Di–So" into a trip that is in English, and everybody else has to understand it too. */
const OTHERS = ["ar", "bn", "de", "es", "fr", "he", "hi", "id", "it", "pt", "ru", "sk", "uk", "ur", "zh"];

/** The hours in a text. null: there are none in it that can be read for sure. language: that of the text. */
export function readHours(text: string, language = "en"): ReadHours | null {
  if (!/\d|\p{L}/u.test(text) || text.length > 300) return null;
  const first = readIn(text, [...new Set([language, locale(), "en"])]);
  if (first) return first;
  // One of the others, unless two of them read it differently.
  const found = OTHERS.map((other) => readIn(text, [other])).filter((one) => one !== null);
  return found.every((one) => JSON.stringify(one) === JSON.stringify(found[0])) ? (found[0] ?? null) : null;
}

/** The same with the names of the days in these languages. */
function readIn(text: string, locales: string[]): ReadHours | null {
  const groups: Group[] = [];
  let now: Group | null = null;
  const start = (closedFirst = false): Group => {
    now = { days: [], hours: [], closed: closedFirst, closedFirst, vague: false };
    groups.push(now);
    return now;
  };
  const isSaid = (group: Group) => group.hours.length > 0 || group.closed || group.vague;
  const name = (days: number[], joined: boolean) => {
    // Days after hours begin something new, unless the hours came first ("10:00–18:00 Tue–Sun").
    let group: Group = now ?? start();
    if (isSaid(group) && !group.closedFirst && (group.days.length || groups.length > 1 || !joined)) group = start();
    group.days.push(days);
  };
  /** Where hours go: "closed Mon, Tue–Sun 10–18" leaves the last days it named to them. */
  const forHours = (): Group | null => {
    const group: Group = now ?? start();
    if (!group.closed) return group;
    if (!group.closedFirst) return start();
    if (group.days.length < 2) return group.days.length ? null : start();
    const last = group.days.pop()!;
    const next = start();
    next.days.push(last);
    return next;
  };

  for (const clause of text.split(/[,;،؛，；、\n()|·•]+|\.\s/)) {
    if (!clause.trim()) continue;
    const pieces = piecesOf(clause, locales);
    if (!pieces) {
      // A remark ("last entry 17:00", "ring the bell") changes nothing. One about days, closing or other hours may.
      if (HOLIDAYS.test(clause) && !/\d/.test(clause)) continue;
      if (/\d\s*[–—-]\s*\d/.test(clause)) return null;
      const words = clause.split(/[\s–—-]+/).map(plain);
      if (words.some((word) => CLOSED.includes(word) || Object.hasOwn(WEEK, word) || dayOf(word, locales) >= 0))
        return null;
      continue;
    }
    const timesFirst = pieces[0]?.is === "time" && pieces.some(({ is }) => is === "day" || is === "days");
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      const after = pieces[i + 1];
      const end = pieces[i + 2];
      const joins = after?.is === "dash" || after?.is === "until";
      if (piece.is === "day") {
        if (joins && end?.is === "day") {
          const days = [piece.day];
          for (let day = piece.day; day !== end.day;) days.push((day = (day + 1) % 7));
          name(days, timesFirst);
          i += 2;
        } else name([piece.day], timesFirst);
      } else if (piece.is === "days") name(piece.days, timesFirst);
      else if (piece.is === "daily") {
        if (now && isSaid(now) && !timesFirst) start();
      } else if (piece.is === "closed") {
        const group: Group | null = now;
        if (group && (group as Group).days.length && !isSaid(group)) (group as Group).closed = true;
        else start(true);
      } else if (piece.is === "allday") {
        const group = forHours();
        if (!group) return null;
        group.hours.push(["00:00", "24:00"]);
      } else if (piece.is === "time") {
        const group = forHours();
        if (!group) return null;
        if (!joins || end?.is !== "time") return null; // one time by itself says nothing sure
        const times = range(piece, end);
        if (times) group.hours.push(times);
        else group.vague = true;
        i += 2;
      } else if (piece.is === "from" || piece.is === "until") {
        // "from 10:00 to 18:00" is a range, "from 21:00" only a start
        if (after?.is !== "time") continue;
        const close = pieces[i + 2];
        if (piece.is === "from" && (close?.is === "until" || close?.is === "dash") && pieces[i + 3]?.is === "time")
          continue;
        const group = forHours();
        if (!group) return null;
        group.vague = true;
        i += 1;
      } else if (piece.is === "dash") return null;
    }
  }
  return weekFrom(groups);
}

/** The week that some groups make. */
function weekFrom(groups: Group[]): ReadHours | null {
  const week: (Hours | null)[] = Array(7).fill(null);
  let vague = false;
  let anyOpen = false;
  let rest: Hours | null = null; // of the days that aren't named
  for (const { days, hours, closed, vague: some } of groups) {
    if (closed && (hours.length || !days.length)) return null;
    if (!closed && !hours.length && !some && !days.length) continue;
    if (!closed) {
      anyOpen = true;
      vague ||= some || !hours.length;
    }
    const said: Hours = closed ? [] : hours.length && !some ? hours : [["00:00", "24:00"]];
    if (!days.length) rest = [...(rest || []), ...said];
    for (const day of days.flat()) week[day] = [...(week[day] || []), ...said];
  }
  // Who names the days it is open means that it is closed on the others. Who says only when it is closed doesn't say the rest.
  const others = rest ?? (anyOpen ? [] : null);
  const open: OpenHours = {};
  DAYS.forEach((day, i) => {
    const hours = week[i] ?? others;
    if (hours) open[day] = hours;
  });
  if (!Object.keys(open).length || (anyOpen && Object.values(open).every((hours) => !(hours as Hours).length)))
    return null;
  return { open, daysOnly: vague };
}

/* ---------- a place ---------- */
const read = new Map<string, ReadHours | null>();
/** What is known of a place's hours: those the app can reckon with (`open`), else what can be read in its words. */
export function hoursOf(p: Pick<Place, "open" | "hours" | "srcLang">): ReadHours | null {
  if (p.open && typeof p.open === "object") return { open: p.open, daysOnly: false };
  if (!p.hours) return null;
  const key = `${p.srcLang || "en"} ${locale()} ${p.hours}`;
  if (!read.has(key)) {
    if (read.size > 3000) read.clear();
    read.set(key, readHours(p.hours, p.srcLang));
  }
  return read.get(key)!;
}
/** The hours to say "open now" with: only when the times are known. */
export function openOf(p: Pick<Place, "open" | "hours" | "srcLang">): OpenHours | undefined {
  const known = hoursOf(p);
  return known && !known.daysOnly ? known.open : undefined;
}
/** What is in the way of being there then. "closed": all of that day. Else its hours of that day, when the time is outside
 *  them. null: nothing that is known. */
export function closedThen(
  p: Pick<Place, "open" | "hours" | "srcLang">,
  day: string,
  time?: string,
): "closed" | Hours | null {
  const known = hoursOf(p);
  if (!known || !day) return null;
  const { hours, isOpenAt } = dayHours(known.open, day, time);
  if (!hours) return null;
  if (!hours.length) return time && isOpenAt ? null : "closed"; // (still open from the night before)
  return !time || known.daysOnly || isOpenAt ? null : hours;
}
