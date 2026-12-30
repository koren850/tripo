// Places: their shape, categories (names shared with the server in lib/shared.ts, icons here), the trip's own fields, the
// quick filters, colours and keywords. Stays, distances, and links with photos have files of their own (stays.ts,
// distance.ts, links.ts); this one passes them on, so that a screen needs only one import.
import { t, tk, lang, locale } from "../i18n";
import {
  BUILT_IN_QUICK,
  isEmoji,
  tripCategories,
  tripFields,
  tripFilters,
  type FieldRule,
  type TripField,
} from "../../../lib/shared.ts";
import type { OpenHours } from "./open";
import { own } from "./own";

export {
  HOME,
  PHONE,
  tooFarToWalk,
  hasPos,
  hasStart,
  isNextDoor,
  origin,
  setHome,
  walkingDistance,
  distanceText,
} from "./distance";
export {
  STAY_TYPES,
  homeOf,
  isOthers,
  isStay,
  niceDate,
  plannedFor,
  stayDates,
  stayKind,
  stayLabel,
  tripToday,
} from "./stays";
export {
  MAX_GALLERY,
  blobUrl,
  creditOf,
  dirUrl,
  galleryOf,
  gmapsUrl,
  imgSrc,
  linksOf,
  photosSaid,
  safeUrl,
  setPhotoBase,
} from "./links";

/** A place as the database holds it (docs/CONTRACTS.md, "Fields of a place"). People are person ids (names: lib/roster.ts). */
export type Place = {
  name: string;
  cat: string;
  sub?: string; // sub-category key (SUBS[cat])
  address?: string;
  lat?: number | null;
  lng?: number | null;
  gmaps?: string;
  // texts, their language, and their translations: {language: {field: text}}
  about?: string;
  tips?: string;
  hours?: string;
  notes?: string;
  note?: string;
  short?: string;
  srcLang?: string;
  tr?: Record<string, Record<string, string>>;
  // where it comes from
  status?: string;
  confidence?: string;
  verified?: string;
  sources?: { title?: string; url?: string }[];
  by?: string;
  why?: string;
  whyFrom?: string;
  // the trip's plans
  must?: boolean;
  done?: boolean;
  day?: string; // when we go (YYYY-MM-DD)
  time?: string;
  for?: string[]; // who it suits best
  book?: boolean;
  bookPri?: number;
  bookHow?: string;
  bookUrl?: string;
  booked?: boolean;
  bookedFor?: string; // the day and time of the booking (lib/booking.ts)
  bookRef?: string; // the booking's reference
  // what it is like
  tags?: string[];
  extra?: Record<string, string | number | boolean | null>; // the trip's own fields (trip/config.fields)
  open?: OpenHours; // opening hours (lib/open.ts)
  veg?: "great" | "ok" | "limited" | "no"; // how good it is for vegetarians
  vegDish?: string;
  rating?: number | null; // public stars out of 5
  ratingCount?: number | null;
  ratingSrc?: string | null;
  crowd?: "quiet" | "moderate" | "busy" | "packed";
  crowdTimes?: string; // how busy on the trip dates, and when
  // links and photos
  links?: { url: string; title?: string; kind?: string }[];
  reels?: string[]; // Instagram codes from older versions: read (linksOf), never written
  img?: string;
  imgs?: string[];
  credits?: Record<string, { author?: string; license?: string; source?: string }>; // of its photos, by their id
  // stays
  guests?: string[];
  stayType?: string;
  from?: string; // check-in day (YYYY-MM-DD)
  to?: string; // check-out day
  // among the others of its kind, and who changed it last (set by the server)
  order?: number;
  updatedAt?: number;
  updatedBy?: string;
  // the ids of who gave it the star, and of who said that the group has been there (set by the server)
  mustBy?: string;
  doneBy?: string;
  [k: string]: unknown;
};

/* ---------- categories ---------- */
/** Category icons (SVG paths), by the names in ICON_NAMES (lib/shared.ts). */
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
  name: string; // its name
  icon: string; // the inside of its icon (iconInner)
  color?: string;
  indoor: boolean;
  tr?: Record<string, { name?: string; subs?: Record<string, string> }>;
};
/** This trip's categories (defaults plus trip/config.categories), rebuilt by setCategories when the settings change. */
export const CATS: Record<string, Cat> = Object.create(null); // (keys come from data: see own.ts)
/** Sub-categories: a second row of chips when a category is open. Keys are stored in place.sub. */
export const SUBS: Record<string, [string, string][]> = Object.create(null);
/** Whether a sub-category is indoors or outdoors, where the trip says so. */
const SUB_IO: Record<string, Record<string, "in" | "out" | undefined>> = Object.create(null);
/** The trip's own search ideas (trip/config.ideas), or null for the app's city ones. */
export let TRIP_IDEAS: [string, string][] | null = null;

/** Which built-in filters this trip shows: its list (trip/config.quick), or all of them on a city-defaults trip. */
const shownBuiltIn = (quick: unknown, noDefaults: boolean): string[] => {
  if (Array.isArray(quick)) return quick;
  return noDefaults ? [] : BUILT_IN_QUICK;
};
const shownIdeas = (ideas: unknown, noDefaults: boolean): [string, string][] | null => {
  if (Array.isArray(ideas)) return ideas;
  return noDefaults ? [] : null;
};
/** Take the categories, fields and filters from the trip's settings. Changes CATS, SUBS, FIELDS, QUICK and TRIP_IDEAS;
 *  the store must change after it, or no screen shows it. */
export function setCategories(cfg: unknown) {
  const categories = tripCategories(cfg);
  for (const table of [CATS, SUBS, SUB_IO] as Record<string, unknown>[])
    for (const key of Object.keys(table)) delete table[key];
  for (const [key, { name, icon, color, indoor, tr, subs }] of Object.entries(categories)) {
    CATS[key] = { name, icon: iconInner(icon), color, indoor, tr };
    if (subs.length) SUBS[key] = subs.map(([sub, subName]) => [sub, subName]);
    SUB_IO[key] = Object.fromEntries(subs.map(([sub, , inOrOut]) => [sub, inOrOut]));
  }
  FIELDS = tripFields(cfg);
  const { base, quick, ideas } = (cfg && typeof cfg === "object" ? cfg : {}) as Record<string, unknown>;
  const noDefaults = base === "none";
  const shown = shownBuiltIn(quick, noDefaults);
  const ownFilters = tripFilters(cfg) as TripFilter[];
  QUICK = [...BUILT_IN.filter((q) => shown.includes(q.key)), ...ownFilters.map(ownFilter)];
  TRIP_IDEAS = shownIdeas(ideas, noDefaults);
}

/** The chips that are no category, but a group of places from all of them (which places: lib/visible.ts). */
export const GROUP_KEYS = ["all", "must", "book", "claude"] as const;
/** One of GROUP_KEYS. */
export type GroupKey = (typeof GROUP_KEYS)[number];
/** Whether a chip is one of them. */
export const isGroup = (key: string): key is GroupKey => (GROUP_KEYS as readonly string[]).includes(key);
/** A place's category key (an unknown or hidden one shows as the first category). */
export const catOf = (c?: string) => {
  if (c === "trip") return "stay";
  return c && Object.hasOwn(CATS, c) ? c : Object.keys(CATS)[0] || "stay";
};
/** What the trip calls a category in the person's language. */
const translated = (key: string) => CATS[catOf(key)]?.tr?.[lang()];
/** The name of a category in the person's language. */
export const catName = (c?: string) => {
  const key = catOf(c);
  return translated(key)?.name || t(CATS[key]?.name || key);
};
/** The name of a sub-category, or "". */
export const subName = (c?: string, s?: string) => {
  const key = catOf(c);
  const found = SUBS[key]?.find(([sub]) => sub === s);
  if (!found) return "";
  const [sub, name] = found;
  return translated(key)?.subs?.[sub] || t(name);
};

/** A number made from a text, always the same one: it picks a colour that stays. */
const hash = (text: string) => [...text].reduce((h, letter) => (h * 31 + letter.charCodeAt(0)) >>> 0, 7);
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
export const autoColor = (key: string) => AUTO[hash(key) % AUTO.length];
/** The category colour: its own (the defaults have theirs in lib/shared.ts), else one picked from its key. Stays follow
 *  the theme (styles/tokens.css --c-stay). */
export const categoryColor = (c?: string) => {
  const key = catOf(c);
  return CATS[key]?.color || (key === "stay" ? "var(--c-stay)" : autoColor(key));
};
const iconAround = (inner: string, stroke: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
/** The icon of a category, as SVG text. */
export const catSvg = (c?: string, stroke = "currentColor") => iconAround(CATS[catOf(c)]?.icon || ICONS.star, stroke);
/** One icon by name or emoji (the category editor's picker). */
export const iconSvg = (icon: string) => iconAround(iconInner(icon), "currentColor");

/* ---------- the trip's own fields ---------- */
/** The trip's own place fields (trip/config.fields), e.g. distance, ascent, difficulty. */
export let FIELDS: TripField[] = [];
/** The fields a place of this category has (stays have none unless a field names "stay"). */
export const fieldsFor = (cat?: string) => {
  const key = catOf(cat);
  return FIELDS.filter((f) => (f.cats?.length ? f.cats.includes(key) : key !== "stay"));
};
/** The name of a trip's own field, in the person's language. */
export const fieldLabel = (f: TripField) => f.tr?.[lang()]?.label || t(f.label);
/** The name of one of its choices. */
export const optionLabel = (f: TripField, key: string) => {
  const option = f.options?.find(([k]) => k === key);
  return option ? f.tr?.[lang()]?.options?.[key] || t(option[1]) : key;
};
/** A field's value as shown: "12.5 km", "Moderate", "Yes". Empty when the place has none. */
export const fieldText = (f: TripField, value: unknown) => {
  if (value == null || value === "") return "";
  if (f.type === "number" && typeof value === "number")
    return `${Number(value.toFixed(2)).toLocaleString(locale())}${f.unit ? " " + f.unit : ""}`;
  if (f.type === "yesno") return value ? t("Yes") : t("No");
  if (f.type === "choice") return optionLabel(f, String(value));
  return String(value);
};
/** Does a place pass a filter's field rule (equal to a choice / yes-no, or within min…max)? */
export const passesRule = (p: Place, rule: FieldRule) => {
  const value = p.extra?.[rule.key];
  if (value == null) return false;
  if (rule.eq !== undefined && value !== rule.eq) return false;
  if (rule.min !== undefined && !(typeof value === "number" && value >= rule.min)) return false;
  if (rule.max !== undefined && !(typeof value === "number" && value <= rule.max)) return false;
  return true;
};

/* ---------- quick filters: they work across categories (derived from tags, so old places work too) ---------- */
/** Whether it has one of these tags. */
const tagged = (p: Place, ...tags: string[]) => (p.tags || []).some((x) => tags.includes(String(x).toLowerCase()));
/** Indoors: tagged so, or the sub-category says so, or else the category's default. */
export const isIndoor = (p: Place) => {
  if (tagged(p, "indoor", "rainy day")) return true;
  if (tagged(p, "outdoor")) return false;
  const key = catOf(p.cat);
  const inOrOut = own(SUB_IO[key] || {}, p.sub);
  return inOrOut ? inOrOut === "in" : !!CATS[key]?.indoor;
};
/** Costs nothing (by its tag). */
export const isFree = (p: Place) => tagged(p, "free");
/** Good for vegetarians. */
export const vegOk = (p: Place) => p.veg === "great" || p.veg === "ok" || tagged(p, "vegetarian", "vegan");
/** Quiet or moderate. */
export const notCrowded = (p: Place) => p.crowd === "quiet" || p.crowd === "moderate";
/** One of the trip's own quick filters (trip/config.filters). A place passes by a tag, a sub-category or a field. */
export type TripFilter = {
  key: string;
  emoji: string;
  label: string;
  tags?: string[];
  subs?: string[];
  field?: FieldRule;
  tr?: Record<string, string>;
};
/** The drawings of the app's own quick filters (ui/icons.tsx). The trip's own have the emoji that somebody chose. */
type QuickIcon = "leaf" | "umbrella" | "tag" | "quiet";
/** A quick filter: a chip that shows only the places that pass its test. own: the trip's own one. */
export type Quick = {
  key: string;
  emoji: string;
  icon?: QuickIcon;
  label: string;
  test: (p: Place) => boolean;
  own?: TripFilter;
};
const BUILT_IN: Quick[] = [
  { key: "veg", emoji: "", icon: "leaf", label: tk("Vegetarian"), test: vegOk },
  { key: "indoor", emoji: "", icon: "umbrella", label: tk("Indoor"), test: isIndoor },
  { key: "free", emoji: "", icon: "tag", label: tk("Free"), test: isFree },
  { key: "calm", emoji: "", icon: "quiet", label: tk("Not crowded"), test: notCrowded },
];
const ownFilter = (filter: TripFilter): Quick => {
  const { key, emoji, label, field } = filter;
  const tags = (filter.tags || []).map((tag) => tag.toLowerCase());
  const subs = new Set(filter.subs || []);
  const test = (p: Place) => tagged(p, ...tags) || subs.has(p.sub || "") || (!!field && passesRule(p, field));
  return { key: `f_${key}`, emoji, label, own: filter, test };
};
/** The "Only" quick filters, in the order shown: the built-in ones, then the trip's own (e.g. 🎄 Christmas on a December
 *  trip). A filter only appears when some place of the trip passes it. Keys are the on/off switches in the store (Filters). */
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

/* ---------- people ---------- */
const PASTELS = ["#cfe3ff", "#ffd6e5", "#d3f9d8", "#fff3bf", "#ffe8cc", "#d0ebff", "#f3d9fa", "#c5f6fa"];
/** The colour of a person: a pastel one, by id, so that it stays the same. */
export const personColor = (id: string) => PASTELS[hash(id) % PASTELS.length];
/** The colour of what assistants did. */
export const ASSISTANT_COLOR = "#eadcff";
/** Who it suits best, as person ids. */
export const forWho = (p: Place) => (Array.isArray(p.for) ? p.for : []);
/** Suggested by an assistant ("claude" is what they were called before). */
export const byAssistant = (p: Place) => p.by === "assistant" || p.by === "claude";

/* ---------- lists: keywords, and what an edit changed ---------- */
/** The place's keywords, whatever an import left there. */
export const tagsOf = (p: Place) => (Array.isArray(p.tags) ? p.tags.filter((tag) => typeof tag === "string") : []);
/** A keyword as typed can hold commas: "Kids, small" is two parts. */
const partsOf = (text: string) =>
  text
    .toLowerCase()
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
/** At most so many keywords, and so many characters in a new one. */
const MAX_TAGS = 40;
const MAX_TAG = 40;
/** The keywords typed in the form (comma separated). One that is stored already stays exactly as stored: imported ones can
 *  have capitals, commas or more than 40 characters. Only new ones are made lower case and cut, and only while there is room. */
export function typedTags(text: string, stored: string[]): string[] {
  const typed = partsOf(text);
  const known = stored
    .map((tag) => ({ tag, parts: partsOf(tag) }))
    .filter(({ parts }) => parts.length)
    .sort((a, b) => b.parts.length - a.parts.length); // the longest first, or "a" would take a part of "a, b"
  const kept = new Set<string>();
  const added = new Set<string>();
  for (let i = 0; i < typed.length;) {
    const same = known.find(({ parts }) => parts.every((part, n) => part === typed[i + n]));
    if (same) kept.add(same.tag);
    else added.add(typed[i].slice(0, MAX_TAG).trim());
    i += same ? same.parts.length : 1;
  }
  const room = Math.max(0, MAX_TAGS - kept.size);
  return [...kept, ...[...added].filter((tag) => !kept.has(tag)).slice(0, room)];
}
/** What changed in a place's lists, as the $add and $remove of a patch, so that two people's edits of one list both land.
 *  lists: {field: [before, after]}. {} when nothing changed. */
export function listChanges(
  lists: Partial<Record<"tags" | "for" | "guests" | "imgs" | "links", [string[], string[]]>>,
) {
  const add: Record<string, string[]> = {};
  const remove: Record<string, string[]> = {};
  for (const [field, [was, now]] of Object.entries(lists)) {
    const more = now.filter((x) => !was.includes(x));
    const less = was.filter((x) => !now.includes(x));
    if (more.length) add[field] = more;
    if (less.length) remove[field] = less;
  }
  return {
    ...(Object.keys(add).length ? { $add: add } : {}),
    ...(Object.keys(remove).length ? { $remove: remove } : {}),
  };
}

setCategories(null); // the defaults, until the trip's settings arrive
