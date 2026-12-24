// Rules shared by the app (web/src) and the server (worker/), so they are written once.
// Types for the app: lib/shared.d.ts.
import { isObject } from "./util.js";

/** A language code: "en", "pt", or with a region, "pt-BR". */
export const LANG_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
/** Whether it looks like a language code (not whether there is such a language). */
export const isLangCode = (l) => typeof l === "string" && LANG_RE.test(l);

/** Languages written right to left (the app turns its layout around for them). */
export const RTL = new Set(["ar", "he", "fa", "ur", "yi"]);
/** Whether a language is written right to left. */
export const isRtl = (l) => RTL.has(String(l).split("-")[0]);
/** Which of the ready-made translations (their codes) serves a language: its own, or that of the language without its region. */
export const packFor = (l, codes) => [l, String(l).split("-")[0]].find((c) => codes.includes(c));

/** Text fields of a place (and the brief: text) that have translations in data.tr[<code>]. */
export const TR_FIELDS = [
  "name",
  "about",
  "tips",
  "hours",
  "bookHow",
  "why",
  "whyFrom",
  "short",
  "notes",
  "note",
  "text",
  "vegDish",
  "crowdTimes",
];

/** The visitor's languages from an Accept-Language header, best first ("pt-BR,pt;q=0.9,en" → ["pt-BR", "pt", "en"]). */
export function acceptedLangs(header) {
  return String(header || "")
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { tag: tag.trim(), q: q === undefined ? 1 : Number(q) || 0 };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((x) =>
      x.tag
        .replace(/^([a-z]+)-([a-z]+)$/i, (m, a, b) => `${a.toLowerCase()}-${b.toUpperCase()}`)
        .replace(/^[A-Z]+$/, (m) => m.toLowerCase()),
    );
}

/** Pick the best of `have` for the visitor: exact match first ("pt-BR"), then the base language ("pt"). */
export function bestLang(header, have) {
  for (const tag of acceptedLangs(header)) {
    if (have.includes(tag)) return tag;
    const base = tag.split("-")[0];
    if (have.includes(base)) return base;
  }
  return "en";
}

/** [[south, west], [north, east]] */
const isBounds = (value) =>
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
/** Whether it is a real calendar date, "YYYY-MM-DD" (2026-02-30 is not). */
export const isDate = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !isNaN(Date.parse(value + "T00:00:00Z")) &&
  new Date(value + "T00:00:00Z").toISOString().startsWith(value);
/** A text with something in it, up to max characters. */
const isText = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const isColor = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

/** Every key of the trip settings (trip/config). "name" and "tr" belong to the document, not to the settings. */
export const CONFIG_KEYS = [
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
  "name",
  "tr",
];

/**
 * Check a change to the trip settings (doc trip/config). Returns an error message, or null when it is fine.
 * Fields (all optional; null removes one):
 *   title, city            names shown in the app (≤ 60 characters)
 *   start, end             trip dates, YYYY-MM-DD
 *   tz                     time zone for times in the app, e.g. "Europe/Lisbon"
 *   center {lat, lng}      where the map starts
 *   bounds [[s, w], [n, e]] how far the map pans; "where am I" only shows inside
 *   offline {bounds}       the part "Save map offline" saves, inside bounds. Zooms and limits: OFFLINE in lib/geo.js (zooms 8 to
 *                          14, 3,000 tiles, 50 MB). minZoom and maxZoom are still accepted, and have no effect
 *   local {<code>: {title, city}}       the names in other languages
 *   travel "walk"|"drive"|"hike", units "km"|"mi"   how distances are shown: walking times (far: public transport),
 *                          driving times, or just the distance (hiking and nature trips); in km or miles
 *   idleDays               devices unused this many days are signed out (default 0: never)
 *   base "city"|"none"     "none": only the trip's own categories, in their order; "city" (default): the built-in ones plus changes
 *   categories {<key>: {...}}         the categories (tripCategories; with base "none" the whole ordered list)
 *   filters [{key, emoji, label, tags, subs, field, tr}]  the trip's own quick filters; a place matches by ANY tag, sub or the field rule
 *   quick [keys]           which built-in quick filters show (BUILT_IN_QUICK)
 *   ideas [[emoji, word]]  search ideas under an empty search box
 *   fields [{key, label, type, unit, options, cats, tr}]  the trip's own place fields (values in place.extra)
 *   mapStyle "streets"|"topo"  the map (topo: paths and peaks stand out; no contour lines)
 *   preset                 the template the trip started from (lib/presets.js; information only)
 *   color "#rrggbb"        the trip's colour (its card on the home screen)
 *   assistant {delete, settings}  what a connected assistant may also do (both off unless the owner turns them on)
 * local, categories, filters, quick, ideas and fields are replaced as a whole: send all of each.
 * The map area can't cross the 180° meridian (west must be less than east).
 */
export function checkTripConfig(config) {
  if (!isObject(config)) return "send an object";
  for (const key of Object.keys(config))
    if (!CONFIG_KEYS.includes(key))
      return `unknown setting "${key}" (allowed: ${CONFIG_KEYS.filter((k) => k !== "name" && k !== "tr").join(", ")})`;
  for (const [key, check] of Object.entries(CONFIG_CHECKS)) {
    if (config[key] === undefined || config[key] === null) continue;
    const message = check(config[key], config);
    if (message) return message;
  }
  return null;
}

/** What is wrong with a setting, or null. In this order: the first message is the one people see. A check gets the value
 *  and the whole change. @type {Record<string, (value: any, config: any) => string | null>} */
const CONFIG_CHECKS = {
  title: (value) => (isText(value, 60) ? null : "title: text up to 60 characters"),
  city: (value) => (isText(value, 60) ? null : "city: text up to 60 characters"),
  start: (value) => (isDate(value) ? null : "start: YYYY-MM-DD"),
  end(value, { start }) {
    if (!isDate(value)) return "end: YYYY-MM-DD";
    return start !== undefined && start !== null && value < start ? "end is before start" : null;
  },
  tz(value) {
    try {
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

const isPosition = (value) =>
  typeof value === "object" &&
  typeof value.lat === "number" &&
  typeof value.lng === "number" &&
  isFinite(value.lat) &&
  isFinite(value.lng) &&
  Math.abs(value.lat) <= 90 &&
  Math.abs(value.lng) <= 180;
const isIdea = (idea) => Array.isArray(idea) && idea.length === 2 && isText(idea[0], 8) && isText(idea[1], 30);

function checkOffline(offline) {
  if (typeof offline !== "object" || !isBounds(offline.bounds)) return "offline.bounds: [[south, west], [north, east]]";
  const { minZoom, maxZoom } = offline;
  const isZoom = (value) => value === undefined || (Number.isInteger(value) && value >= 1 && value <= 16);
  return isZoom(minZoom) && isZoom(maxZoom) && (minZoom ?? 12) <= (maxZoom ?? 16)
    ? null
    : "offline zooms: whole numbers 1–16, minZoom ≤ maxZoom";
}

function checkLocal(local) {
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
/** tr of a category, filter or field: {<lang>: what isRight says}. */
const isTranslations = (tr, isRight) =>
  isObject(tr) && Object.entries(tr).every(([lang, value]) => isLangCode(lang) && isRight(value));
/** An object whose values are all texts up to max characters. */
const isTexts = (value, max) => isObject(value) && Object.values(value).every((text) => isText(text, max));

function checkCategories(categories) {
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
const isSub = (sub) =>
  Array.isArray(sub) &&
  KEY.test(sub[0]) &&
  isText(sub[1], 40) &&
  (sub[2] === undefined || sub[2] === "in" || sub[2] === "out") &&
  sub.length <= 3;
const isCategoryTranslation = (value) =>
  isObject(value) &&
  (value.name === undefined || isText(value.name, 40)) &&
  (value.subs === undefined || isTexts(value.subs, 40));

function checkCategory(key, category) {
  const at = `categories.${key}`;
  if (!KEY.test(key) || key === "all" || key === "trip")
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
  if (hideSubs !== undefined && !(Array.isArray(hideSubs) && hideSubs.every((sub) => KEY.test(sub))))
    return `${at}.hideSubs: [sub keys]`;
  if (tr !== undefined && !isTranslations(tr, isCategoryTranslation))
    return `${at}.tr: {<lang>: {name, subs: {<key>: name}}}`;
  return null;
}

function checkFilters(filters) {
  if (!Array.isArray(filters) || filters.length > 12) return "filters: a list of up to 12";
  const seen = new Set();
  for (const [i, filter] of filters.entries()) {
    const message = checkFilter(`filters[${i}]`, filter, seen);
    if (message) return message;
  }
  return null;
}

/** What a filter asks of one of the trip's own fields: {key, eq} or {key, min, max}. */
const isFieldRule = (rule) =>
  isObject(rule) &&
  KEY.test(rule.key) &&
  Object.keys(rule).every((key) => ["key", "eq", "min", "max"].includes(key)) &&
  (rule.eq === undefined || isText(rule.eq, 40) || typeof rule.eq === "boolean") &&
  [rule.min, rule.max].every((n) => n === undefined || Number.isFinite(n)) &&
  (rule.eq !== undefined || rule.min !== undefined || rule.max !== undefined);

/** at: where it is, for the message. seen: the keys so far; this one is added. */
function checkFilter(at, filter, seen) {
  if (!isObject(filter) || !KEY.test(filter.key) || seen.has(filter.key))
    return `${at}: {key, emoji, label, tags, subs, tr} with a unique key (lowercase letters, digits, _)`;
  seen.add(filter.key);
  const { label, emoji, tags, subs, field, tr } = filter;
  if (!isText(label, 30) || !isText(emoji, 8)) return `${at}: label (up to 30 characters) and emoji`;
  const isShortList = (value) =>
    value === undefined || (Array.isArray(value) && value.length <= 12 && value.every((item) => isText(item, 40)));
  if (!isShortList(tags) || !isShortList(subs)) return `${at}: tags and subs are lists of up to 12`;
  if (field !== undefined && !isFieldRule(field))
    return `${at}.field: {key, eq (a choice key, or true/false)} or {key, min, max} (numbers)`;
  if (!((tags || []).length + (subs || []).length) && !field) return `${at}: tags, subs and/or a field rule`;
  if (tr !== undefined && !isTranslations(tr, (value) => isText(value, 30))) return `${at}.tr: {<lang>: label}`;
  return null;
}

/** The trip's own place fields (trip/config.fields): e.g. a hike's distance, ascent and difficulty. A place keeps the
 *  values in place.extra {<key>: value}. type: number (with unit) | text | choice (options [key, label]) | yesno;
 *  cats: only for those categories (none: all, except stays). */
export const FIELD_TYPES = ["number", "text", "choice", "yesno"];
function checkFields(fields) {
  if (!Array.isArray(fields) || fields.length > 12) return "fields: a list of up to 12";
  const seen = new Set();
  for (const [i, field] of fields.entries()) {
    const message = checkField(`fields[${i}]`, field, seen);
    if (message) return message;
  }
  return null;
}

/** The options of a choice: [[key, label], …]. */
const isOptions = (options) =>
  Array.isArray(options) &&
  options.length >= 2 &&
  options.length <= 12 &&
  options.every((o) => Array.isArray(o) && o.length === 2 && KEY.test(o[0]) && isText(o[1], 30));
const isFieldTranslation = (value) =>
  isObject(value) &&
  (value.label === undefined || isText(value.label, 30)) &&
  (value.options === undefined || isTexts(value.options, 30));

/** Like checkFilter. */
function checkField(at, field, seen) {
  if (!isObject(field) || !KEY.test(field.key) || seen.has(field.key))
    return `${at}: {key, label, type, unit, options, cats, tr} with a unique key (lowercase letters, digits, _)`;
  seen.add(field.key);
  const { label, type, unit, options, cats, tr } = field;
  if (!isText(label, 30)) return `${at}.label: up to 30 characters`;
  if (!FIELD_TYPES.includes(type)) return `${at}.type: one of ${FIELD_TYPES.join(", ")}`;
  if (unit !== undefined && !(type === "number" && typeof unit === "string" && unit.length <= 8))
    return `${at}.unit: up to 8 characters, numbers only`;
  if (type === "choice" ? !isOptions(options) : options !== undefined)
    return `${at}.options: 2–12 of [key, label], for a choice`;
  if (cats !== undefined && !(Array.isArray(cats) && cats.length <= 30 && cats.every((key) => KEY.test(key))))
    return `${at}.cats: [category keys]`;
  if (tr !== undefined && !isTranslations(tr, isFieldTranslation))
    return `${at}.tr: {<lang>: {label, options: {<key>: label}}}`;
  return null;
}

/** The trip's own place fields (trip/config.fields). Damaged ones are left out. */
export function tripFields(cfg) {
  if (!Array.isArray(cfg?.fields)) return [];
  return cfg.fields.filter((field) => field && KEY.test(field.key) && FIELD_TYPES.includes(field.type));
}

/** A value of one of the trip's own fields: what it should be, or null when it is right. No field: any kind will do. */
function checkFieldValue(value, field) {
  const isNumber = Number.isFinite(value);
  const isYesNo = typeof value === "boolean";
  const isShortText = typeof value === "string" && value.length <= 200;
  switch (field?.type) {
    case "number":
      return isNumber ? null : "a number";
    case "yesno":
      return isYesNo ? null : "true or false";
    case "choice":
      return field.options.some(([key]) => key === value)
        ? null
        : `one of ${field.options.map(([key]) => key).join(", ")}`;
    case "text":
      return isShortText ? null : "text (up to 200)";
  }
  return isNumber || isYesNo || isShortText ? null : "text (up to 200)";
}

/** place.extra checked against the trip's fields (omit fields to check only the shape). */
export function checkExtra(extra, fields) {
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
export function checkTripConfigWhole(config) {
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

/** Marks English text the app shows (the build lists it for translation; see scripts/build/i18n-keys.ts). */
const tk = (en) => en;

/**
 * The default categories and sub-categories (place.cat, place.sub), for the app and for the assistant's instructions alike. Each
 * trip can rename, hide, extend or add categories in its settings (trip/config.categories: see tripCategories below).
 * name: shown in the app (translated per trip) · about: a hint for the assistant · indoor: places are indoors unless tagged or
 * their sub says otherwise · subs: [key, name, "in"|"out"?] (keys are stored in places) · color: the pins' colour.
 * Icons: ICON_NAMES, drawn by the app (web/src/lib/places.ts). These are the "city" defaults; a trip with base "none"
 * (set by a template, lib/presets.js, or in Settings → Categories and filters) uses only its own categories.
 */
export const CATEGORIES = {
  food: {
    color: "#c2461f",
    name: tk("Food"),
    indoor: true,
    subs: [
      ["local", tk("Local food")],
      ["meat", tk("Meat & grill")],
      ["asian", tk("Asian")],
      ["veggie", tk("Vegetarian")],
      ["brunch", tk("Brunch & breakfast")],
      ["fine", tk("Fine dining")],
      ["quick", tk("Quick & cheap")],
      ["intl", tk("International")],
    ],
  },
  sweets: {
    color: "#c63c80",
    name: tk("Cafés & sweets"),
    indoor: true,
    subs: [
      ["cakes", tk("Cakes & pastry")],
      ["grand", tk("Historic cafés")],
      ["coffee", tk("Coffee")],
      ["bakery", tk("Bakeries")],
      ["icecream", tk("Ice cream & bubble tea")],
      ["animals", tk("Animal cafés")],
    ],
  },
  drinks: {
    color: "#8f6208",
    name: tk("Bars & nightlife"),
    indoor: true,
    subs: [
      ["cocktails", tk("Cocktails")],
      ["themed", tk("Themed bars")],
      ["beer", tk("Beer & pubs")],
      ["wine", tk("Wine")],
      ["music", tk("Live music & jazz")],
      ["clubs", tk("Clubs")],
      ["views", tk("Rooftops & views"), "out"],
    ],
  },
  activity: {
    color: "#0b7a69",
    name: tk("Experiences"),
    about: "tours, shows, nature, beaches, hikes, rides, seasonal fun, day trips",
    indoor: true,
    subs: [
      ["shows", tk("Shows & concerts")],
      ["nature", tk("Animals & nature"), "out"],
      ["beach", tk("Beaches & water"), "out"],
      ["hiking", tk("Hiking & outdoors"), "out"],
      ["rides", tk("Rides & transport")],
      ["seasonal", tk("Seasonal & festivals"), "out"],
      ["tours", tk("Tours")],
      ["trips", tk("Day trips")],
    ],
  },
  action: {
    color: "#e03131",
    name: tk("Action & fun"),
    about: "playful and adrenaline fun: karting, shooting, axe throwing, bowling, mini golf",
    indoor: true,
    subs: [
      ["games", tk("Games & arenas")],
      ["golf", tk("Mini golf & bowling")],
      ["karting", tk("Karting")],
      ["shooting", tk("Shooting & paintball")],
      ["smash", tk("Smash & throw")],
      ["flying", tk("Flying")],
    ],
  },
  sight: {
    color: "#2f5fd0",
    name: tk("Sights"),
    indoor: true,
    subs: [
      ["landmarks", tk("Landmarks"), "out"],
      ["churches", tk("Churches & temples")],
      ["views", tk("Towers & views"), "out"],
      ["towns", tk("Towns & villages"), "out"],
      ["libraries", tk("Libraries")],
    ],
  },
  museum: {
    color: "#7b5e3b",
    name: tk("Museums & art"),
    indoor: true,
    subs: [
      ["museums", tk("Museums")],
      ["galleries", tk("Galleries & art")],
      ["fun", tk("Fun museums")],
    ],
  },
  hidden: {
    color: "#7a49c2",
    name: tk("Hidden gems"),
    indoor: false,
    subs: [
      ["statues", tk("Quirky art & statues")],
      ["places", tk("Secret places")],
      ["views", tk("Secret views")],
      ["gardens", tk("Gardens & parks")],
    ],
  },
  market: {
    color: "#237433",
    name: tk("Markets"),
    indoor: false,
    subs: [
      ["food", tk("Food markets")],
      ["flea", tk("Flea markets")],
      ["seasonal", tk("Seasonal markets")],
    ],
  },
  shopping: {
    color: "#c0396b",
    name: tk("Shopping"),
    indoor: true,
    subs: [
      ["antiques", tk("Antiques")],
      ["fashion", tk("Fashion & vintage")],
      ["souvenirs", tk("Souvenirs & crafts")],
      ["books", tk("Books & records")],
      ["streets", tk("Streets & malls"), "out"],
    ],
  },
  stay: { name: tk("Stay"), about: "where people sleep", indoor: true, subs: [] },
};
/** Icons a category can use (the app has a drawing for each). */
export const ICON_NAMES = [
  "food",
  "sweets",
  "drinks",
  "activity",
  "action",
  "sight",
  "museum",
  "hidden",
  "market",
  "shopping",
  "stay",
  "beach",
  "hike",
  "car",
  "ski",
  "camera",
  "music",
  "tent",
  "boat",
  "heart",
  "star",
  "trail",
  "peak",
  "water",
  "hut",
  "flower",
  "parking",
  "fuel",
  "kids",
  "lift",
  "snow",
  "bike",
  "train",
  "sun",
];
/** A category icon may also be one emoji (drawn as text, never as markup). */
export const isEmoji = (s) =>
  (typeof s === "string" &&
    s.length <= 16 &&
    /^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F?\u20E3)*$/u.test(
      s,
    )) ||
  /^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(s ?? "");
/** Whether a category can have this icon: a name from the list, or one emoji. */
export const okIcon = (s) => ICON_NAMES.includes(s) || isEmoji(s);
/** The quick filters the app has built in (a trip chooses which to show: trip/config.quick). */
export const BUILT_IN_QUICK = ["veg", "indoor", "free", "calm"];
/** Kinds of stay (place.stayType). */
export const STAY_TYPES = ["apartment", "hotel", "house", "airbnb", "hostel", "camping", "hut"];
/** Tags the built-in quick filters read (besides category and fields); a trip's own filters add theirs. */
export const FILTER_TAGS = ["indoor", "outdoor", "free"];

/**
 * A trip's categories: the defaults with the trip's own changes (trip/config.categories), in order (defaults first, the
 * trip's new ones after, "stay" last). Per key: {name, about, icon, color "#rrggbb", indoor, subs [[key, name, "in"|"out"]]
 * (added, or replacing a sub with the same key), hideSubs [keys], hidden (a default the trip doesn't use; not "stay"),
 * tr {<lang>: {name, subs: {<key>: name}}} (names in the trip's languages, for names the app doesn't know)}.
 */
export function tripCategories(cfg) {
  const own = isObject(cfg?.categories) ? cfg.categories : {};
  // the trip's own categories only (a template, or Settings → Categories and filters), in their order
  const onlyOwn = cfg?.base === "none";
  const out = {};
  const add = (key, base, changes) => {
    if (changes.hidden !== true || key === "stay") out[key] = mergeCategory(key, base, changes);
  };
  if (!onlyOwn)
    for (const [key, base] of Object.entries(CATEGORIES)) if (key !== "stay") add(key, base, own[key] || {});
  for (const [key, category] of Object.entries(own)) {
    const isExtra = key !== "stay" && (onlyOwn || !Object.hasOwn(CATEGORIES, key));
    if (isExtra && category && typeof category === "object") add(key, null, category);
  }
  add("stay", CATEGORIES.stay, own.stay || {});
  return out;
}
/** One category: a default one (base; null for the trip's own) with the trip's changes. */
function mergeCategory(key, base, changes) {
  const hidden = new Set(Array.isArray(changes.hideSubs) ? changes.hideSubs : []);
  const subs = (base?.subs || []).filter(([subKey]) => !hidden.has(subKey)).map((sub) => [...sub]);
  for (const sub of Array.isArray(changes.subs) ? changes.subs : []) {
    const i = subs.findIndex(([subKey]) => subKey === sub[0]);
    if (i < 0) subs.push([...sub]);
    else subs[i] = [...sub];
  }
  return {
    name: changes.name || base?.name || key,
    about: changes.about ?? base?.about,
    icon: changes.icon || (base ? key : "star"),
    color: changes.color || base?.color,
    indoor: changes.indoor ?? base?.indoor ?? false,
    subs,
    tr: changes.tr,
  };
}
/** A trip's own quick filters (trip/config.filters): [{key, emoji, label, tags, subs, tr: {<lang>: label}}]. */
export const tripFilters = (cfg) => (Array.isArray(cfg?.filters) ? cfg.filters : []);
/** The tags an assistant should use on places of this trip. */
export const tripTags = (cfg) => [...new Set([...FILTER_TAGS, ...tripFilters(cfg).flatMap((f) => f.tags || [])])];
