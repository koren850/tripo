// Places: their shape, categories (names shared with the server in lib/shared.js, icons here), the quick filters, stays
// (each person's home; distances from it, or from the phone while it shows its location), photo addresses and map links.
export type Place = {
  name: string;
  cat: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  about?: string;
  tips?: string;
  hours?: string;
  notes?: string;
  note?: string;
  status?: string;
  confidence?: string;
  sources?: { title?: string; url?: string }[];
  book?: boolean;
  bookPri?: number;
  bookHow?: string;
  bookUrl?: string;
  booked?: boolean;
  by?: string;
  why?: string;
  whyFrom?: string;
  must?: boolean;
  done?: boolean;
  links?: { url: string; title?: string; kind?: string }[];
  reels?: string[]; // Instagram codes from older versions: read (linksOf), never written
  img?: string;
  imgs?: string[];
  gmaps?: string;
  verified?: string;
  order?: number;
  tags?: string[];
  short?: string;
  updatedAt?: number;
  updatedBy?: string;
  guests?: string[]; // person ids (names: lib/roster.ts)
  stayType?: string;
  from?: string;
  to?: string; // stays: check-in and check-out day (YYYY-MM-DD)
  sub?: string; // sub-category key (SUBS[cat])
  extra?: Record<string, string | number | boolean | null>; // the trip's own fields (trip/config.fields)
  for?: string[]; // who it suits best (person ids)
  veg?: "great" | "ok" | "limited" | "no";
  vegDish?: string; // how good it is for vegetarians
  rating?: number | null;
  ratingCount?: number | null;
  ratingSrc?: string | null; // public stars out of 5
  crowd?: "quiet" | "moderate" | "busy" | "packed";
  crowdTimes?: string; // how busy on the trip dates, and when
  open?: OpenHours;
  day?: string;
  time?: string;
  bookRef?: string; // opening hours (lib/open.ts), when we go, the booking's reference
  credits?: Record<string, { author?: string; license?: string; source?: string }>; // of its photos, by their id
  tr?: Record<string, Record<string, string>>;
  srcLang?: string;
  [k: string]: unknown;
};

import { t, tk, tn, names, lang, locale } from "../i18n";
import { wholeText } from "../../../lib/schema.js";
import { own } from "./own";
import { DEFAULT_CFG, TRIP } from "./trip";
import { namesOf } from "./roster";
import type { OpenHours } from "./open";
import {
  BUILT_IN_QUICK,
  STAY_TYPES,
  isEmoji,
  tripCategories,
  tripFields,
  tripFilters,
  type FieldRule,
  type TripField,
} from "../../../lib/shared.js";

/* ---------- stays: where each person sleeps (cat "stay"; "trip" is the old name) ---------- */
/** Whether it is where people sleep ("trip" is an old word for it). */
export const isStay = (p?: Place | null) => !!p && (p.cat === "stay" || p.cat === "trip");
export { STAY_TYPES };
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
  const k = typeof p === "string" ? p : p.stayType || "";
  return k === "airbnb" ? "Airbnb" : own(KINDS, k) ? t(KINDS[k]) : t("stay");
};
let days: Intl.DateTimeFormat | null = null;
let daysOf: string | undefined; // kept: this is asked at every change of the trip
/** Today in the trip's time zone, "YYYY-MM-DD". */
export const tripToday = () => {
  if (!days || !TRIP.tz || daysOf !== TRIP.tz) {
    daysOf = TRIP.tz;
    days = new Intl.DateTimeFormat("en-CA", {
      timeZone: TRIP.tz || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } // (without one: the phone's, which may travel)
  return days.format(new Date());
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The stay of a person (me: their id): among the stays listing them as a guest (or, if none does, all stays), the one they're in
 *  today when stays have dates (from = check-in, to = check-out day); else a stay without dates; else the next one
 *  coming up (before the trip: the first); else the last. Without dates: the first listing them, else the first by order. */
export function homeOf(places: Map<string, Place>, me: string | null, today = tripToday()): string | null {
  const stays = [...places].filter(([, p]) => isStay(p));
  const mine = me ? stays.filter(([, p]) => Array.isArray(p.guests) && p.guests.includes(me)) : [];
  const pool = mine.length ? mine : stays.sort((a, b) => (a[1].order ?? 1e9) - (b[1].order ?? 1e9));
  if (!pool.length) return null;
  const dated = pool.filter(([, p]) => DAY.test(p.from || "")).sort((a, b) => (a[1].from! < b[1].from! ? -1 : 1));
  // (Of several, the one that began last: a stay without a check-out day ends when the next begins, and a night in a hut goes before the flat.)
  const now = dated
    .filter(([, p]) => p.from! <= today && (!DAY.test(p.to || "") || today < p.to!))
    .reduce<[string, Place] | null>((a, b) => (a && a[1].from! >= b[1].from! ? a : b), null);
  if (now) return now[0];
  const undated = pool.find(([, p]) => !DAY.test(p.from || ""));
  if (undated) return undated[0];
  return (dated.find(([, p]) => p.from! > today) || dated[dated.length - 1])[0];
}
/** A stay's dates in words: "30 November – 2 December". */
export const stayDates = (p: Place) =>
  DAY.test(p.from || "") ? `${niceDate(p.from)}${DAY.test(p.to || "") ? ` – ${niceDate(p.to)}` : ""}` : "";
/** When a place is planned, short: "Mon, 12 April, 20:30". "": it isn't. */
export const plannedFor = (p: Place) =>
  [
    DAY.test(p.day || "")
      ? new Intl.DateTimeFormat(locale(), { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }).format(
          new Date(`${p.day}T00:00:00Z`),
        )
      : "",
    p.time,
  ]
    .filter(Boolean)
    .join(", ");
/** "Our Airbnb" for the people staying there, "Anna and Ben’s Airbnb" for everyone else. mid: inside a sentence
 *  ("5 min walk from our Airbnb"; languages without capitals translate both the same). me: a person's id. */
export function stayLabel(p: Place, me: string | null, mid = false): string {
  const g = namesOf(p.guests);
  const kind = stayKind(p);
  if (!g.length) return p.name;
  if (me && p.guests!.includes(me))
    return mid
      ? g.length > 1
        ? t("our {kind}", { kind })
        : t("my {kind}", { kind })
      : g.length > 1
        ? t("Our {kind}", { kind })
        : t("My {kind}", { kind });
  return t("{names}’s {kind}", { names: names(g), kind });
}

/** The viewer's stay: distances are measured from here (sync sets it when places or the person change).
 *  Until a stay is known (or if it has no position): the trip centre. */
export const HOME = { lat: TRIP.center.lat, lng: TRIP.center.lng, id: null as string | null };
/** Whose stay distances start from: the place, or undefined for the trip's centre. Changes HOME, so set homeId in the store too. */
export const setHome = (p: Place | undefined, id: string | null) => {
  const at = hasPos(p) ? p : TRIP.center;
  HOME.lat = at.lat;
  HOME.lng = at.lng;
  HOME.id = hasPos(p) ? id : null;
};
/** Where the phone is, while it shows its location inside the trip area (lib/locate.ts): distances start there instead. */
export const PHONE: { at: { lat: number; lng: number } | null } = { at: null };
/** Whether there is a stay or a trip centre to start from. (A trip whose place was never set has neither, only the middle of the world.) */
export const hasStart = () => !!HOME.id || TRIP.center !== DEFAULT_CFG.center;
/** The point distances are measured from. */
export const origin = (): { lat: number; lng: number } => PHONE.at ?? HOME;

/** Category icons (SVG paths), by the names in ICON_NAMES (lib/shared.js). */
const ICONS: Record<string, string> = {
  food: '<path d="M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 1-3 4-3 7h3v11"/>',
  sweets:
    '<path d="M4 9h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3"/>',
  drinks: '<path d="M5 4h14l-7 8zM12 12v8M8 20h8"/>',
  activity: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  action: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  sight: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
  museum: '<path d="M3 21h18M4 10h16M12 3l9 5H3zM6 10v8M10 10v8M14 10v8M18 10v8"/>',
  hidden: '<path d="M6 3h12l3 6-9 12L3 9zM3 9h18M9 3l3 18 3-18"/>',
  market: '<path d="M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18M9 20v-6h6v6"/>',
  shopping: '<path d="M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
  stay: '<path d="M3 11l9-7 9 7v9H3z"/>',
  beach: '<path d="M3 20c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M12 4a8 8 0 0 1 8 8H4a8 8 0 0 1 8-8zM12 12l-3 7"/>',
  hike: '<path d="M3 20l6-10 4 6 3-4 5 8z"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5zM3 16h18M7 19v-3M17 19v-3M5 11h14"/>',
  ski: '<path d="M4 18l16-6M14 5a2 2 0 1 0 0 .1M9 11l3-3 3 4-4 2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  tent: '<path d="M3 20L12 4l9 16zM12 4v16M9 20l3-6 3 6"/>',
  boat: '<path d="M3 16h18l-3 4H6zM12 3v13M12 4l6 9h-6"/>',
  heart: '<path d="M12 20s-8-5-8-11a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z"/>',
  star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  trail: '<path d="M6 21c0-4 4-4 4-8s-4-4-4-8M14 21c0-4 4-4 4-8s-4-4-4-8"/>',
  peak: '<path d="M2 20l7-12 4 6 2-3 7 9zM9 8l2 3"/>',
  water: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  hut: '<path d="M3 12l9-8 9 8M5 10v10h14V10M10 20v-5h4v5"/>',
  flower:
    '<circle cx="12" cy="9" r="2.5"/><path d="M12 6.5a3 3 0 1 1 3 3 3 3 0 1 1-3 3 3 3 0 1 1-3-3 3 3 0 1 1 3-3zM12 12v9M12 17c-2 0-4-1-4-3M12 18c2 0 4-1 4-3"/>',
  parking: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>',
  fuel: '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8l3 2v7a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
  kids: '<circle cx="12" cy="5" r="2.5"/><path d="M12 8v7M8 11l4-2 4 2M9 21l3-6 3 6"/>',
  lift: '<path d="M2 5l20-2M12 4v6M7 10h10v7a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM7 14h10"/>',
  snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10M9 4l3 3 3-3M9 20l3-3 3 3"/>',
  bike: '<circle cx="6" cy="16" r="4"/><circle cx="18" cy="16" r="4"/><path d="M6 16l4-8h5l3 8M10 8l2 8h-6M14 5h2"/>',
  train:
    '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l1.5-4M15 21l-1.5-4M9 14h.01M15 14h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
};
/** Icon names the app can draw, for the category editor. */
export const ICON_KEYS = Object.keys(ICONS);
/** The inside of a 24×24 icon: the drawing, or one emoji as text (validated as an emoji, so never markup). */
const iconInner = (icon: string) =>
  isEmoji(icon)
    ? `<text x="12" y="18" font-size="17" text-anchor="middle" stroke="none" fill="currentColor">${icon}</text>`
    : ICONS[icon] || ICONS.star;
type Cat = {
  n: string;
  i: string;
  color?: string;
  indoor: boolean;
  tr?: Record<string, { name?: string; subs?: Record<string, string> }>;
};
/** This trip's categories (defaults plus trip/config.categories), rebuilt by setCategories when the settings change. */
export const CATS: Record<string, Cat> = Object.create(null); // (keys come from data: see own.ts)
/** Sub-categories: a second row of chips when a category is open. Keys are stored in place.sub. */
export const SUBS: Record<string, [string, string][]> = Object.create(null);
const SUB_IO: Record<string, Record<string, "in" | "out" | undefined>> = Object.create(null);
/** The trip's own search ideas (trip/config.ideas), or null for the app's city ones. */
export let TRIP_IDEAS: [string, string][] | null = null;
/** The trip's own quick filters (trip/config.filters). */
let OWN_FILTERS: TripFilter[] = [];
/** One of the trip's own quick filters (trip/config.filters). */
export type TripFilter = {
  key: string;
  emoji: string;
  label: string;
  tags?: string[];
  subs?: string[];
  field?: FieldRule;
  tr?: Record<string, string>;
};
/** The trip's own place fields (trip/config.fields), e.g. distance, ascent, difficulty. */
export let FIELDS: TripField[] = [];
/** The fields a place of this category has (stays have none unless a field names "stay"). */
export const fieldsFor = (cat?: string) => {
  const k = catOf(cat);
  return FIELDS.filter((f) => (f.cats?.length ? f.cats.includes(k) : k !== "stay"));
};
/** The name of a trip's own field, in the person's language. */
export const fieldLabel = (f: TripField) => f.tr?.[lang()]?.label || t(f.label);
/** The name of one of its choices. */
export const optLabel = (f: TripField, key: string) => {
  const o = f.options?.find(([k]) => k === key);
  return o ? f.tr?.[lang()]?.options?.[key] || t(o[1]) : key;
};
/** A field's value as shown: "12.5 km", "Moderate", "Yes". Empty when the place has none. */
export const fieldText = (f: TripField, v: unknown) =>
  v == null || v === ""
    ? ""
    : f.type === "number" && typeof v === "number"
      ? `${Number(v.toFixed(2)).toLocaleString(lang())}${f.unit ? " " + f.unit : ""}`
      : f.type === "yesno"
        ? v
          ? t("Yes")
          : t("No")
        : f.type === "choice"
          ? optLabel(f, String(v))
          : String(v);
/** Does a place pass a filter's field rule (equal to a choice / yes-no, or within min…max)? */
export const ruleOk = (p: Place, r: FieldRule) => {
  const v = p.extra?.[r.key];
  if (v == null) return false;
  if (r.eq !== undefined && v !== r.eq) return false;
  if (r.min !== undefined && !(typeof v === "number" && v >= r.min)) return false;
  if (r.max !== undefined && !(typeof v === "number" && v <= r.max)) return false;
  return true;
};
/** Take the categories, fields and filters from the trip's settings. Changes CATS, SUBS, FIELDS, QUICK and TRIP_IDEAS; the store must change after it, or no screen shows it. */
export function setCategories(cfg: unknown) {
  const c = tripCategories(cfg);
  for (const o of [CATS, SUBS, SUB_IO]) for (const k of Object.keys(o)) delete (o as Record<string, unknown>)[k];
  for (const [k, v] of Object.entries(c)) {
    CATS[k] = { n: v.name, i: iconInner(v.icon), color: v.color, indoor: v.indoor, tr: v.tr };
    if (v.subs.length) SUBS[k] = v.subs.map(([s, n]) => [s, n]);
    SUB_IO[k] = Object.fromEntries(v.subs.map(([s, , io]) => [s, io]));
  }
  OWN_FILTERS = tripFilters(cfg) as TripFilter[];
  FIELDS = tripFields(cfg);
  // Which built-in filters this trip shows: its list (trip/config.quick), or all of them on a city-defaults trip.
  const o = (cfg && typeof cfg === "object" ? cfg : {}) as {
    base?: string;
    quick?: string[];
    ideas?: [string, string][];
  };
  const show = Array.isArray(o.quick) ? o.quick : o.base === "none" ? [] : BUILT_IN_QUICK;
  QUICK = [...BUILT_IN.filter((q) => show.includes(q.k)), ...OWN_FILTERS.map(ownFilter)];
  TRIP_IDEAS = Array.isArray(o.ideas) ? o.ideas : o.base === "none" ? [] : null;
}
const local = (c: string) => CATS[catOf(c)]?.tr?.[lang()];
/** The name of a sub-category, or "". */
export const subName = (c?: string, s?: string) => {
  const k = catOf(c);
  const x = SUBS[k]?.find(([key]) => key === s);
  return x ? local(k)?.subs?.[x[0]] || t(x[1]) : "";
};

/* Quick filters that work across categories (derived from tags, so old places work too). */
const has = (p: Place, ...w: string[]) => (p.tags || []).some((x) => w.includes(String(x).toLowerCase()));
/** Indoors: tagged so, or the sub-category says so, or else the category's default. */
export const isIndoor = (p: Place) => {
  if (has(p, "indoor", "rainy day")) return true;
  if (has(p, "outdoor")) return false;
  const k = catOf(p.cat);
  const io = own(SUB_IO[k] || {}, p.sub);
  return io ? io === "in" : !!CATS[k]?.indoor;
};
/** Costs nothing (by its tag). */
export const isFree = (p: Place) => has(p, "free");
/** Good for vegetarians. */
export const vegOk = (p: Place) => p.veg === "great" || p.veg === "ok" || has(p, "vegetarian", "vegan");
/** Quiet or moderate. */
export const notCrowded = (p: Place) => p.crowd === "quiet" || p.crowd === "moderate";
/** A quick filter: a chip that shows only the places that pass its test. own: the trip's own one. */
export type Quick = { k: string; emoji: string; label: string; test: (p: Place) => boolean; own?: TripFilter };
const BUILT_IN: Quick[] = [
  { k: "veg", emoji: "🌱", label: tk("Vegetarian"), test: vegOk },
  { k: "indoor", emoji: "☔", label: tk("Indoor"), test: isIndoor },
  { k: "free", emoji: "🆓", label: tk("Free"), test: isFree },
  { k: "calm", emoji: "🤫", label: tk("Not crowded"), test: notCrowded },
];
const ownFilter = (f: TripFilter): Quick => {
  const tags = (f.tags || []).map((x) => x.toLowerCase());
  const subs = new Set(f.subs || []);
  return {
    k: `f_${f.key}`,
    emoji: f.emoji,
    label: f.label,
    own: f,
    test: (p) => (tags.length > 0 && has(p, ...tags)) || subs.has(p.sub || "") || (!!f.field && ruleOk(p, f.field)),
  };
};
/** The "Only" quick filters, in the order shown: the built-in ones, then the trip's own (e.g. 🎄 Christmas on a December
 *  trip). A filter only appears when some place of the trip passes it. Keys are the on/off switches in the store (Fx). */
export let QUICK: Quick[] = [...BUILT_IN];
/** Its name in the person's language. */
export const quickLabel = (q: Quick) => q.own?.tr?.[lang()] || t(q.label);
/** How full a place gets: [name, colour]. */
export const CROWD: Record<string, [string, string]> = {
  quiet: [tk("Quiet"), "#2f9e44"],
  moderate: [tk("Moderate"), "#f08c00"],
  busy: [tk("Busy"), "#e8590c"],
  packed: [tk("Packed"), "#e03131"],
};
/** A stable pastel colour per person, by id (an assistant is always purple). */
const PASTELS = ["#cfe3ff", "#ffd6e5", "#d3f9d8", "#fff3bf", "#ffe8cc", "#d0ebff", "#f3d9fa", "#c5f6fa"];
/** The colour of what assistants did. */
export const ASSISTANT_COLOR = "#eadcff";
/** The colour of a person. */
export const personColor = (id: string) =>
  PASTELS[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PASTELS.length];
/** Who it suits best, as person ids. */
export const forWho = (p: Place) => (Array.isArray(p.for) ? p.for : []);
/** Suggested by an assistant ("claude" is what they were called before). */
export const byAssistant = (p: Place) => p.by === "assistant" || p.by === "claude";

/** A place's category key (an unknown or hidden one shows as the first category). */
export const catOf = (c?: string) =>
  c === "trip" ? "stay" : c && Object.hasOwn(CATS, c) ? c : Object.keys(CATS)[0] || "stay";
/** The name of a category in the person's language. */
export const catName = (c?: string) => {
  const k = catOf(c);
  return local(k)?.name || t(CATS[k]?.n || k);
};
/** Colours for categories that have none of their own: picked from the key, so each keeps its colour. */
const AUTO = [
  "#2f5fd0",
  "#c2461f",
  "#0b7a69",
  "#c63c80",
  "#7a49c2",
  "#8f6208",
  "#237433",
  "#e03131",
  "#1c7ed6",
  "#7b5e3b",
  "#c0396b",
  "#495057",
];
/** A colour for a category without its own. */
export const autoColor = (k: string) =>
  AUTO[[...k].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % AUTO.length];
/** The category colour: its own (the defaults have theirs in lib/shared.js), else one picked from its key. Stays follow
 *  the theme (styles.css --c-stay). */
export const col = (c?: string) => {
  const k = catOf(c);
  return k === "stay" ? CATS[k]?.color || "var(--c-stay)" : CATS[k]?.color || autoColor(k);
};
/** The icon of a category, as SVG text. */
export const catSvg = (c?: string, stroke = "currentColor") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CATS[catOf(c)]?.i || ICONS.star}</svg>`;
/** One icon by name or emoji (the category editor's picker). */
export const iconSvg = (icon: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconInner(icon)}</svg>`;

/** The place has a real position (a bad value from an import must not break the map). */
export const hasPos = (p?: Place | null): p is Place & { lat: number; lng: number } =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
/** Straight-line distance from origin() (the phone, or the viewer's stay) ×1.3 (streets aren't straight), in metres.
 *  null: the place, or where to measure from, is not known. */
export const walk = (p: Place) => {
  if (!hasPos(p) || (!PHONE.at && !hasStart())) return null;
  const R = 6371000;
  const r = (x: number) => (x * Math.PI) / 180;
  const o = origin();
  const dLa = r(p.lat - o.lat);
  const dLo = r(p.lng - o.lng);
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(r(o.lat)) * Math.cos(r(p.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a)) * 1.3;
};
/** Kept, because making one costs more than drawing a card, and every card has a number. */
const formats = new Map<string, Intl.NumberFormat>();
function number(v: number, digits: number) {
  const key = `${locale()} ${digits}`;
  const f = formats.get(key) || new Intl.NumberFormat(locale(), { maximumFractionDigits: digits });
  formats.set(key, f);
  return f.format(v);
}
const dist = (m: number) => {
  const mi = TRIP.units === "mi";
  const v = mi ? m / 1609.344 : m / 1000;
  const n = number(v, v < 10 ? 1 : 0);
  return mi ? t("{n} mi", { n }) : t("{km} km", { km: n });
};
/** Too near for a number. */
export const isNextDoor = (m: number | null) => m != null && m < (TRIP.travel === "drive" ? 500 : 120);
/** How far, the trip's way: walking minutes (and transport beyond ~35 min), or by car. */
export const walkTxt = (m: number | null) => {
  if (m == null) return "";
  if (isNextDoor(m)) return t("next door");
  if (TRIP.travel === "drive") {
    const min = Math.max(1, Math.round(m < 15_000 ? m / 500 : 30 + (m - 15_000) / 1100)); // ~30 km/h in town, ~65 km/h beyond
    return min < 60
      ? t("{dist} · {n} min drive", { dist: dist(m), n: String(min) })
      : t("{dist} · {h} h {n} min drive", { dist: dist(m), h: String(Math.floor(min / 60)), n: String(min % 60) });
  }
  if (TRIP.travel === "hike") return t("{dist} away", { dist: dist(m) }); // straight line: trails wind
  return m < 2800 ? t("{n} min walk", { n: Math.round(m / 80) }) : t("{dist} · public transport", { dist: dist(m) });
};
/** Too far to walk (over about 35 minutes). */
export const far = (p: Place) => TRIP.travel === "walk" && (walk(p) ?? 0) > 2800;

/** Only http(s) links ever reach an href (data comes from people and from Claude). */
export const safeUrl = (u?: string) => (typeof u === "string" && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined);
/** Directions to the place in Google Maps. */
export const dirUrl = (p: Place) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=${TRIP.travel === "drive" ? "driving" : far(p) ? "transit" : "walking"}`;
/** The place in Google Maps: its own link, or a search for it. */
export const gmapsUrl = (p: Place) =>
  safeUrl(p.gmaps) ||
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(wholeText(`${p.name || ""}, ${p.address || TRIP.city}`))}`;
/** The place's links, with the Instagram posts older versions kept as codes. Without a title: the site's name, numbered
 *  when there are several of one site. */
export function linksOf(p: Place): { url: string; title: string }[] {
  const old = (Array.isArray(p.reels) ? p.reels : [])
    .filter((c) => typeof c === "string")
    .map((c) => ({ url: `https://www.instagram.com/p/${encodeURIComponent(c)}/`, title: "" }));
  const all = [...(Array.isArray(p.links) ? p.links : []), ...old].flatMap((l) => {
    const url = safeUrl(l?.url);
    return url ? [{ url, title: l.title || "" }] : [];
  });
  const site = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return url;
    }
  };
  const sites = all.map((l) => (l.title ? "" : site(l.url)));
  const nth: Record<string, number> = {};
  return all.map((l, i) => {
    const s = sites[i];
    if (!s) return l;
    nth[s] = (nth[s] || 0) + 1;
    return { url: l.url, title: sites.filter((x) => x === s).length > 1 ? `${s} ${nth[s]}` : s };
  });
}

/** What changed in a place's lists, as the $add and $remove of a patch, so that two people's edits of one list both land.
 *  lists: {field: [before, after]}. {} when nothing changed. */
export function listChanges(lists: Partial<Record<"tags" | "for" | "guests" | "imgs", [string[], string[]]>>) {
  const add: Record<string, string[]> = {};
  const remove: Record<string, string[]> = {};
  for (const [k, [was, now]] of Object.entries(lists)) {
    const plus = now.filter((x) => !was.includes(x));
    const minus = was.filter((x) => !now.includes(x));
    if (plus.length) add[k] = plus;
    if (minus.length) remove[k] = minus;
  }
  return {
    ...(Object.keys(add).length ? { $add: add } : {}),
    ...(Object.keys(remove).length ? { $remove: remove } : {}),
  };
}

let photos = "/";
/** Where this trip's photos are: /t/<tripId>/api/blob/ (set once at the start, when the trip is known). */
export const setPhotoBase = (path: string) => {
  photos = path;
};
/** A photo's address ("asset:<id>" → <base><id>, or its small version). */
export const blobUrl = (a: string, small = false) => `${photos}${a.slice(6)}${small ? "-s" : ""}`;
const isAsset = (a: unknown): a is string => typeof a === "string" && /^asset:[0-9a-f]{32}$/.test(a);
/** The gallery: up to MAX_GALLERY more photos besides the main one (place.imgs). */
export const MAX_GALLERY = 6;
/** The photos besides the main one. */
export const galleryOf = (p: Place) => (Array.isArray(p.imgs) ? p.imgs.filter(isAsset).slice(0, MAX_GALLERY) : []);
/** A change of a place's photos in words ("2 photos added"): their ids say nothing to people. Each side is a photo, a list or nothing. */
export function photosSaid(before: unknown, after: unknown): string {
  const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : [v]).filter((x) => x && typeof x === "string"))];
  const a = list(before);
  const b = list(after);
  const added = b.filter((x) => !a.includes(x)).length;
  const removed = a.filter((x) => !b.includes(x)).length;
  return (
    [
      added && tn(added, "{n} photo added", "{n} photos added"),
      removed && tn(removed, "{n} photo removed", "{n} photos removed"),
    ]
      .filter(Boolean)
      .join(", ") || t("in a new order")
  );
}
/** Full-size and small image URLs. Uploaded photos (asset:<id>) have unique ids, so they never get stuck in a cache. */
export function imgSrc(p: Place, small = false): string {
  const i = p.img;
  if (!i || typeof i !== "string") return "";
  return i.startsWith("asset:") ? blobUrl(i, small) : "";
}

/** Who made a photo ("asset:<id>") and where it is from, when that is known. */
export function creditOf(p: Place, asset: string) {
  const c = p.credits?.[asset.slice(6)];
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  if (!c) return null;
  const out = { author: text(c.author), license: text(c.license), source: safeUrl(c.source) };
  return out.author || out.license || out.source ? out : null;
}

/** "2027-04-12" → "12 April", in the person's language. */
export const niceDate = (d?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
  if (!m) return d || "";
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long" }).format(new Date(+m[1], +m[2] - 1, +m[3]));
};
/** The place's keywords, whatever an import left there. */
export const tagsOf = (p: Place) => (Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === "string") : []);
/** The keywords typed in the form (comma separated). One that is stored already stays exactly as stored: imported ones can
 *  have capitals, commas or more than 40 characters. Only new ones are made lower case and cut, and only while there is room. */
export function typedTags(text: string, stored: string[]): string[] {
  const parts = (x: string) =>
    x
      .toLowerCase()
      .split(",")
      .map((y) => y.trim())
      .filter(Boolean);
  const words = parts(text);
  const known = stored
    .map((tag) => ({ tag, its: parts(tag) }))
    .filter((k) => k.its.length)
    .sort((a, b) => b.its.length - a.its.length);
  const keep: string[] = [];
  const fresh: string[] = [];
  for (let i = 0; i < words.length;) {
    const hit = known.find((k) => k.its.every((w, n) => w === words[i + n]));
    if (hit) keep.push(hit.tag);
    else fresh.push(words[i].slice(0, 40).trim());
    i += hit ? hit.its.length : 1;
  }
  const old = new Set(keep);
  return [...old, ...[...new Set(fresh)].filter((x) => !old.has(x)).slice(0, Math.max(0, 40 - old.size))];
}

setCategories(null); // the defaults, until the trip's settings arrive
