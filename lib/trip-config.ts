// The trip's settings (the document trip/config): every key, what each may hold, and the trip's own place fields.
import type { Bounds } from "./geo.ts";
import { BUILT_IN_QUICK, CATEGORIES, ICON_NAMES, okIcon } from "./categories.ts";
import { isLangCode } from "./languages.ts";
import { isDate, isObject } from "./util.ts";

/** One of the trip's own place fields (trip/config.fields). options of a choice: [key, label]. cats: only for places
 *  of these categories. */
export type TripField = {
  key: string;
  label: string;
  type: "number" | "text" | "choice" | "yesno";
  unit?: string;
  options?: [string, string][];
  cats?: string[];
  tr?: Record<string, { label?: string; options?: Record<string, string> }>;
};
/** What a quick filter asks of one of the trip's own fields: a value (eq), or a number from min to max. */
export type FieldRule = { key: string; eq?: string | boolean; min?: number; max?: number };

/** Every key of the trip settings (trip/config). */
export const CONFIG_KEYS: string[] = [
  "title",
  "city",
  "start",
  "end",
  "tz",
  "center",
  "bounds",
  "offline",
  "local",
  "travel",
  "units",
  "idleDays",
  "categories",
  "filters",
  "base",
  "quick",
  "ideas",
  "preset",
  "fields",
  "mapStyle",
  "color",
  "assistant",
];
/** Settings older versions wrote. Ignored: old exports, and phones that have not been updated, still send them. */
export const OLD_CONFIG_KEYS: string[] = ["name", "tr"];

/**
 * Check a change to the trip settings (doc trip/config). Returns an error message, or null when it is fine. All settings are
 * optional; null removes one. What each means is also in docs/CONTRACTS.md, "Trip settings".
 *
 * - title, city: names shown in the app (at most 60 characters)
 * - start, end: the trip's dates, YYYY-MM-DD
 * - tz: the time zone for times in the app, such as "Europe/Lisbon"
 * - center {lat, lng}: where the map starts
 * - bounds [[s, w], [n, e]]: how far the map goes; "where am I" only shows inside. It can't cross the 180° meridian (west
 *   must be less than east)
 * - offline {bounds}: the part that "Save map offline" saves, inside bounds. Zooms and limits: OFFLINE in lib/geo.ts.
 *   minZoom and maxZoom are still accepted, and have no effect
 * - local {<code>: {title, city}}: the names in other languages
 * - travel "walk" | "drive" | "hike": how distances are shown: walking times (far: public transport), driving times, or just
 *   the distance; units "km" | "mi"
 * - idleDays: devices unused for so many days are signed out (0, the default: never)
 * - base "city" | "none": the built-in categories plus changes, or only the trip's own, in their order
 * - categories {<key>: {…}}: the categories (tripCategories); with base "none" the whole ordered list
 * - filters [{key, emoji, label, tags, subs, field, tr}]: the trip's own quick filters; a place matches by any tag, any sub
 *   or the rule about a field
 * - quick [keys]: which built-in quick filters show (BUILT_IN_QUICK)
 * - ideas [[emoji, word]]: search ideas under an empty search box
 * - fields [{key, label, type, unit, options, cats, tr}]: the trip's own place fields (their values: place.extra)
 * - mapStyle "streets" | "topo": the map; on topo paths and peaks stand out (no contour lines)
 * - preset: the template the trip started from (lib/presets.ts); only information
 * - color "#rrggbb": the trip's colour, for its card on the home screen
 * - assistant {delete, settings}: what a connected assistant may do besides; both off unless the owner turns them on
 *
 * local, categories, filters, quick, ideas and fields are replaced as a whole: send all of each.
 */
export function checkTripConfig(config: unknown): string | null {
  if (!isObject(config)) return "send an object";
  const unknown = Object.keys(config).find((key) => !CONFIG_KEYS.includes(key) && !OLD_CONFIG_KEYS.includes(key));
  if (unknown !== undefined) return `unknown setting "${unknown}" (allowed: ${CONFIG_KEYS.join(", ")})`;
  for (const [key, check] of Object.entries(CONFIG_CHECKS)) {
    if (config[key] === undefined || config[key] === null) continue;
    const message = check(config[key], config);
    if (message) return message;
  }
  return null;
}

/** What is wrong with a setting, or null. In this order: the first message is the one people see. A check gets the
 *  value and the whole change. */
const CONFIG_CHECKS: Record<string, (value: any, config: any) => string | null> = {
  title: (value) => (isText(value, 60) ? null : "title: text up to 60 characters"),
  city: (value) => (isText(value, 60) ? null : "city: text up to 60 characters"),
  start: (value) => (isDate(value) ? null : "start: YYYY-MM-DD"),
  end(value, { start }) {
    if (!isDate(value)) return "end: YYYY-MM-DD";
    return start !== undefined && start !== null && value < start ? "end is before start" : null;
  },
  tz(value) {
    try {
      if (typeof value !== "string") throw new TypeError("not a text"); // Intl takes a list of one
      new Intl.DateTimeFormat("en", { timeZone: value });
      return null;
    } catch {
      return `tz: unknown time zone "${value}"`;
    }
  },
  center: (value) => (isPosition(value) ? null : "center: {lat, lng}"),
  bounds: (value) => (isBounds(value) ? null : "bounds: [[south, west], [north, east]]"),
  offline: checkOffline,
  local: checkLocal,
  travel: (value) =>
    ["walk", "drive", "hike"].includes(value)
      ? null
      : 'travel: "walk" (distances as walking times), "drive" or "hike" (just the distance)',
  units: (value) => (["km", "mi"].includes(value) ? null : 'units: "km" or "mi"'),
  idleDays: (value) =>
    Number.isInteger(value) && value >= 0 && value <= 365
      ? null
      : "idleDays: whole days 0–365 (devices unused this long are signed out; 0 = never)",
  base: (value) =>
    value === "none" || value === "city"
      ? null
      : 'base: "city" (the built-in categories plus yours) or "none" (only yours)',
  quick: (value) =>
    Array.isArray(value) && value.every((key) => BUILT_IN_QUICK.includes(key))
      ? null
      : `quick: a list of built-in filters to show (${BUILT_IN_QUICK.join(", ")})`,
  ideas: (value) =>
    Array.isArray(value) && value.length <= 16 && value.every(isIdea)
      ? null
      : "ideas: up to 16 search ideas as [emoji, word]",
  preset: (value) => (isText(value, 30) ? null : "preset: the template's name"),
  color: (value) => (isColor(value) ? null : 'color: "#rrggbb"'),
  assistant: (value) =>
    isObject(value) &&
    Object.entries(value).every(([key, on]) => (key === "delete" || key === "settings") && typeof on === "boolean")
      ? null
      : "assistant: {delete: true|false, settings: true|false}",
  categories: checkCategories,
  fields: checkFields,
  mapStyle: (value) =>
    value === "streets" || value === "topo"
      ? null
      : 'mapStyle: "streets" (default) or "topo" (paths and peaks stand out, for nature trips)',
  filters: checkFilters,
};

const isPosition = (value: any) =>
  typeof value === "object" &&
  typeof value.lat === "number" &&
  typeof value.lng === "number" &&
  isFinite(value.lat) &&
  isFinite(value.lng) &&
  Math.abs(value.lat) <= 90 &&
  Math.abs(value.lng) <= 180;
const isIdea = (idea: unknown) => Array.isArray(idea) && idea.length === 2 && isText(idea[0], 8) && isText(idea[1], 30);

/** [[south, west], [north, east]] */
const isBounds = (value: any): value is Bounds =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every(
    (corner) =>
      Array.isArray(corner) && corner.length === 2 && corner.every((n) => typeof n === "number" && isFinite(n)),
  ) &&
  value[0][0] < value[1][0] &&
  value[0][1] < value[1][1] &&
  value[0][0] >= -90 &&
  value[1][0] <= 90 &&
  value[0][1] >= -180 &&
  value[1][1] <= 180;
/** A text with something in it, up to max characters. */
const isText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;
const isColor = (value: string) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

/** The part of the map people save: a box, and optionally its zooms. Like every check here: what is wrong, or null. */
function checkOffline(offline: any) {
  if (typeof offline !== "object" || !isBounds(offline.bounds)) return "offline.bounds: [[south, west], [north, east]]";
  const { minZoom, maxZoom } = offline;
  const isZoom = (value: any) => value === undefined || (Number.isInteger(value) && value >= 1 && value <= 16);
  return isZoom(minZoom) && isZoom(maxZoom) && (minZoom ?? 12) <= (maxZoom ?? 16)
    ? null
    : "offline zooms: whole numbers 1–16, minZoom ≤ maxZoom";
}

/** The trip's title and city in other languages. */
function checkLocal(local: any) {
  if (typeof local !== "object" || Array.isArray(local)) return "local: {<language code>: {title, city}}";
  for (const [lang, names] of Object.entries(local)) {
    if (!isLangCode(lang) || !names || typeof names !== "object") return `local.${lang}: {title, city}`;
    for (const [key, name] of Object.entries(names))
      if (!["title", "city"].includes(key) || !isText(name, 60))
        return `local.${lang}.${key}: title or city, up to 60 characters`;
  }
  return null;
}

/** The key of a category, sub-category, filter or field. ("constructor": every object has something by that name.) */
const KEY = /^(?!constructor$)[a-z][a-z0-9_]{1,23}$/;
/** (A pattern alone takes a missing key too: as the text "undefined".) */
const isKey = (value: string) => typeof value === "string" && KEY.test(value);
/** tr of a category, filter or field: {<lang>: what isRight says}. */
const isTranslations = (tr: unknown, isRight: (value: unknown) => boolean) =>
  isObject(tr) && Object.entries(tr).every(([lang, value]) => isLangCode(lang) && isRight(value));
/** An object whose values are all texts up to max characters. */
const isTexts = (value: unknown, max: number) =>
  isObject(value) && Object.values(value).every((text) => isText(text, max));

/** All categories together: how many there are and how many are shown, and then each one. */
function checkCategories(categories: unknown) {
  if (!isObject(categories) || Object.keys(categories).length > 30) return "categories: {<key>: {...}}, up to 30";
  if (Object.keys(categories).filter((key) => key !== "stay" && categories[key]?.hidden !== true).length > 24)
    return "categories: up to 24 shown";
  for (const [key, category] of Object.entries(categories)) {
    const message = checkCategory(key, category);
    if (message) return message;
  }
  return null;
}

const CATEGORY_KEYS = ["name", "about", "icon", "color", "indoor", "subs", "hideSubs", "hidden", "tr"];
/** [key, name] or [key, name, "in"|"out"] */
const isSub = (sub: unknown) =>
  Array.isArray(sub) &&
  isKey(sub[0]) &&
  isText(sub[1], 40) &&
  (sub[2] === undefined || sub[2] === "in" || sub[2] === "out") &&
  sub.length <= 3;
const isCategoryTranslation = (value: unknown) =>
  isObject(value) &&
  (value.name === undefined || isText(value.name, 40)) &&
  (value.subs === undefined || isTexts(value.subs, 40));

/** One category. A key that isn't built in is a new category, so it needs a name. */
function checkCategory(key: string, category: unknown) {
  const at = `categories.${key}`;
  if (!isKey(key) || key === "all" || key === "trip")
    return `${at}: keys are lowercase letters, digits and _ (2–24), not "all", "trip" or "constructor"`;
  if (!isObject(category)) return `${at}: an object`;
  for (const setting of Object.keys(category))
    if (!CATEGORY_KEYS.includes(setting)) return `${at}.${setting}: unknown (${CATEGORY_KEYS.join(", ")})`;
  const { name, about, icon, color, indoor, subs, hideSubs, hidden, tr } = category;
  const isNew = !Object.hasOwn(CATEGORIES, key);
  if (isNew && !isText(name, 40)) return `${at}: a new category needs a name (up to 40 characters)`;
  if (name !== undefined && !isText(name, 40)) return `${at}.name: text up to 40 characters`;
  if (about !== undefined && !isText(about, 200)) return `${at}.about: text up to 200 characters`;
  if (icon !== undefined && !okIcon(icon)) return `${at}.icon: one emoji, or one of ${ICON_NAMES.join(", ")}`;
  if (color !== undefined && !isColor(color)) return `${at}.color: "#rrggbb"`;
  if (indoor !== undefined && typeof indoor !== "boolean") return `${at}.indoor: true or false`;
  if (hidden !== undefined && (typeof hidden !== "boolean" || (hidden && key === "stay")))
    return `${at}.hidden: true or false (stays can't be hidden)`;
  if (subs !== undefined && !(Array.isArray(subs) && subs.length <= 20 && subs.every(isSub)))
    return `${at}.subs: up to 20 of [key, name] or [key, name, "in"|"out"]`;
  if (hideSubs !== undefined && !(Array.isArray(hideSubs) && hideSubs.every((sub) => isKey(sub))))
    return `${at}.hideSubs: [sub keys]`;
  if (tr !== undefined && !isTranslations(tr, isCategoryTranslation))
    return `${at}.tr: {<lang>: {name, subs: {<key>: name}}}`;
  return null;
}

/** The trip's own quick filters. seen: the keys so far, because each may be there only once. */
function checkFilters(filters: unknown) {
  if (!Array.isArray(filters) || filters.length > 12) return "filters: a list of up to 12";
  const seen = new Set<string>();
  for (const [i, filter] of filters.entries()) {
    const message = checkFilter(`filters[${i}]`, filter, seen);
    if (message) return message;
  }
  return null;
}

/** What a filter asks of one of the trip's own fields: {key, eq} or {key, min, max}. */
const isFieldRule = (rule: unknown) =>
  isObject(rule) &&
  isKey(rule.key) &&
  Object.keys(rule).every((key) => ["key", "eq", "min", "max"].includes(key)) &&
  (rule.eq === undefined || isText(rule.eq, 40) || typeof rule.eq === "boolean") &&
  [rule.min, rule.max].every((n) => n === undefined || Number.isFinite(n)) &&
  (rule.eq !== undefined || rule.min !== undefined || rule.max !== undefined);

/** at: where it is, for the message. seen: the keys so far; this one is added. */
function checkFilter(at: string, filter: unknown, seen: Set<string>) {
  if (!isObject(filter) || !isKey(filter.key) || seen.has(filter.key))
    return `${at}: {key, emoji, label, tags, subs, tr} with a unique key (lowercase letters, digits, _)`;
  seen.add(filter.key);
  const { label, emoji, tags, subs, field, tr } = filter;
  if (!isText(label, 30) || !isText(emoji, 8)) return `${at}: label (up to 30 characters) and emoji`;
  const isShortList = (value: unknown) =>
    value === undefined || (Array.isArray(value) && value.length <= 12 && value.every((item) => isText(item, 40)));
  if (!isShortList(tags) || !isShortList(subs)) return `${at}: tags and subs are lists of up to 12`;
  if (field !== undefined && !isFieldRule(field))
    return `${at}.field: {key, eq (a choice key, or true/false)} or {key, min, max} (numbers)`;
  if (!((tags || []).length + (subs || []).length) && !field) return `${at}: tags, subs and/or a field rule`;
  if (tr !== undefined && !isTranslations(tr, (value: unknown) => isText(value, 30)))
    return `${at}.tr: {<lang>: label}`;
  return null;
}

/** The trip's own place fields (trip/config.fields): e.g. a hike's distance, ascent and difficulty. A place keeps the
 *  values in place.extra {<key>: value}. type: number (with unit) | text | choice (options [key, label]) | yesno;
 *  cats: only for those categories (none: all, except stays). */
// A new type is known in all these places, and no test fails for one that is forgotten: TripField above,
// checkField below, checkExtra, worker/mcp/{schemas,instructions}.ts, and in the app: web/src/lib/places.ts (how a value is shown),
// ui/add/{MoreFields.tsx,formValues.ts} (the form), ui/admin/{PlaceFieldRow,FilterRow}.tsx, ui/admin/categoryDraft.ts.
export const FIELD_TYPES: string[] = ["number", "text", "choice", "yesno"];
/** The trip's own place fields. seen: the keys so far, because each may be there only once. */
function checkFields(fields: unknown) {
  if (!Array.isArray(fields) || fields.length > 12) return "fields: a list of up to 12";
  const seen = new Set<string>();
  for (const [i, field] of fields.entries()) {
    const message = checkField(`fields[${i}]`, field, seen);
    if (message) return message;
  }
  return null;
}

/** The options of a choice: [[key, label], …]. */
const isOptions = (options: unknown) =>
  Array.isArray(options) &&
  options.length >= 2 &&
  options.length <= 12 &&
  options.every((o) => Array.isArray(o) && o.length === 2 && isKey(o[0]) && isText(o[1], 30));
const isFieldTranslation = (value: unknown) =>
  isObject(value) &&
  (value.label === undefined || isText(value.label, 30)) &&
  (value.options === undefined || isTexts(value.options, 30));

/** Like checkFilter. */
function checkField(at: string, field: unknown, seen: Set<string>) {
  if (!isObject(field) || !isKey(field.key) || seen.has(field.key))
    return `${at}: {key, label, type, unit, options, cats, tr} with a unique key (lowercase letters, digits, _)`;
  seen.add(field.key);
  const { label, type, unit, options, cats, tr } = field;
  if (!isText(label, 30)) return `${at}.label: up to 30 characters`;
  if (!FIELD_TYPES.includes(type)) return `${at}.type: one of ${FIELD_TYPES.join(", ")}`;
  if (unit !== undefined && !(type === "number" && typeof unit === "string" && unit.length <= 8))
    return `${at}.unit: up to 8 characters, numbers only`;
  if (type === "choice" ? !isOptions(options) : options !== undefined)
    return `${at}.options: 2–12 of [key, label], for a choice`;
  if (cats !== undefined && !(Array.isArray(cats) && cats.length <= 30 && cats.every((key) => isKey(key))))
    return `${at}.cats: [category keys]`;
  if (tr !== undefined && !isTranslations(tr, isFieldTranslation))
    return `${at}.tr: {<lang>: {label, options: {<key>: label}}}`;
  return null;
}

/** The trip's own place fields (trip/config.fields). Damaged ones are left out. */
export function tripFields(cfg: any): TripField[] {
  if (!Array.isArray(cfg?.fields)) return [];
  return cfg.fields.filter((field: any) => field && isKey(field.key) && FIELD_TYPES.includes(field.type));
}

/** A value of one of the trip's own fields: what it should be, or null when it is right. No field: any kind will do. */
function checkFieldValue(value: unknown, field?: TripField) {
  const isNumber = Number.isFinite(value);
  const isYesNo = typeof value === "boolean";
  const isShortText = typeof value === "string" && value.length <= 200;
  switch (field?.type) {
    case "number":
      return isNumber ? null : "a number";
    case "yesno":
      return isYesNo ? null : "true or false";
    case "choice":
      return field.options!.some(([key]) => key === value)
        ? null
        : `one of ${field.options!.map(([key]) => key).join(", ")}`;
    case "text":
      return isShortText ? null : "text (up to 200)";
  }
  return isNumber || isYesNo || isShortText ? null : "text (up to 200)";
}

/** place.extra checked against the trip's fields (omit fields to check only the shape). */
export function checkExtra(extra: unknown, fields?: TripField[]): string | null {
  if (!isObject(extra) || Object.keys(extra).length > 12) return "extra: {<field key>: value}, up to 12";
  for (const [key, value] of Object.entries(extra)) {
    if (value === null) continue;
    const field = fields?.find((f) => f.key === key);
    if (fields && !field)
      return `extra.${key}: not one of the trip's fields (${fields.map((f) => f.key).join(", ") || "none"})`;
    const message = checkFieldValue(value, field);
    if (message) return `extra.${key}: ${message}`;
  }
  return null;
}

/** Checks across settings, on the whole config as it will be after a change (a patch may send only one field). */
export function checkTripConfigWhole(config: any): string | null {
  if (!config || typeof config !== "object") return null;
  const { start, end, offline, bounds } = config;
  if (isDate(start) && isDate(end) && end < start) return "end is before start";
  if (offline && typeof offline === "object") {
    if (!isBounds(bounds)) return "offline needs bounds (the map area) set first";
    const [[south, west], [north, east]] = offline.bounds || [
      [0, 0],
      [0, 0],
    ];
    const [[mapSouth, mapWest], [mapNorth, mapEast]] = bounds;
    if (south < mapSouth || west < mapWest || north > mapNorth || east > mapEast)
      return "offline.bounds must lie inside bounds (tiles outside the map area are never fetched)";
  }
  return null;
}
