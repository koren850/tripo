// Rules shared by the app (web/src) and the server (worker/), so they are written once.
// Types for the app: lib/shared.d.ts.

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

const box = (b) =>
  Array.isArray(b) &&
  b.length === 2 &&
  b.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && isFinite(n))) &&
  b[0][0] < b[1][0] &&
  b[0][1] < b[1][1] &&
  b[0][0] >= -90 &&
  b[1][0] <= 90 &&
  b[0][1] >= -180 &&
  b[1][1] <= 180;
// A real calendar date (2026-02-30 is not).
const date = (s) =>
  typeof s === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !isNaN(Date.parse(s + "T00:00:00Z")) &&
  new Date(s + "T00:00:00Z").toISOString().startsWith(s);
/** Whether it is a real calendar date, "YYYY-MM-DD". */
export const isDate = date;
const text = (s, n) => typeof s === "string" && s.trim().length > 0 && s.length <= n;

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
export function checkTripConfig(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return "send an object";
  for (const k of Object.keys(c))
    if (!CONFIG_KEYS.includes(k))
      return `unknown setting "${k}" (allowed: ${CONFIG_KEYS.filter((x) => x !== "name" && x !== "tr").join(", ")})`;
  const set = (k) => c[k] !== undefined && c[k] !== null;
  if (set("title") && !text(c.title, 60)) return "title: text up to 60 characters";
  if (set("city") && !text(c.city, 60)) return "city: text up to 60 characters";
  for (const k of ["start", "end"]) if (set(k) && !date(c[k])) return `${k}: YYYY-MM-DD`;
  if (set("start") && set("end") && c.end < c.start) return "end is before start";
  if (set("tz")) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: c.tz });
    } catch {
      return `tz: unknown time zone "${c.tz}"`;
    }
  }
  if (
    set("center") &&
    !(
      typeof c.center === "object" &&
      typeof c.center.lat === "number" &&
      typeof c.center.lng === "number" &&
      isFinite(c.center.lat) &&
      isFinite(c.center.lng) &&
      Math.abs(c.center.lat) <= 90 &&
      Math.abs(c.center.lng) <= 180
    )
  )
    return "center: {lat, lng}";
  if (set("bounds") && !box(c.bounds)) return "bounds: [[south, west], [north, east]]";
  if (set("offline")) {
    const o = c.offline;
    const z = (v) => Number.isInteger(v) && v >= 1 && v <= 16;
    if (typeof o !== "object" || !box(o.bounds)) return "offline.bounds: [[south, west], [north, east]]";
    if (
      (o.minZoom !== undefined && !z(o.minZoom)) ||
      (o.maxZoom !== undefined && !z(o.maxZoom)) ||
      (o.minZoom ?? 12) > (o.maxZoom ?? 16)
    )
      return "offline zooms: whole numbers 1–16, minZoom ≤ maxZoom";
  }
  if (set("local")) {
    if (typeof c.local !== "object" || Array.isArray(c.local)) return "local: {<language code>: {title, city}}";
    for (const [l, v] of Object.entries(c.local)) {
      if (!isLangCode(l) || !v || typeof v !== "object") return `local.${l}: {title, city}`;
      for (const [k, s] of Object.entries(v))
        if (!["title", "city"].includes(k) || !text(s, 60))
          return `local.${l}.${k}: title or city, up to 60 characters`;
    }
  }
  if (set("travel") && !["walk", "drive", "hike"].includes(c.travel))
    return 'travel: "walk" (distances as walking times), "drive" or "hike" (just the distance)';
  if (set("units") && !["km", "mi"].includes(c.units)) return 'units: "km" or "mi"';
  if (set("idleDays") && !(Number.isInteger(c.idleDays) && c.idleDays >= 0 && c.idleDays <= 365))
    return "idleDays: whole days 0–365 (devices unused this long are signed out; 0 = never)";
  if (set("base") && c.base !== "none" && c.base !== "city")
    return 'base: "city" (the built-in categories plus yours) or "none" (only yours)';
  if (set("quick") && !(Array.isArray(c.quick) && c.quick.every((q) => BUILT_IN_QUICK.includes(q))))
    return `quick: a list of built-in filters to show (${BUILT_IN_QUICK.join(", ")})`;
  if (
    set("ideas") &&
    !(
      Array.isArray(c.ideas) &&
      c.ideas.length <= 16 &&
      c.ideas.every((x) => Array.isArray(x) && x.length === 2 && text(x[0], 8) && text(x[1], 30))
    )
  )
    return "ideas: up to 16 search ideas as [emoji, word]";
  if (set("preset") && !text(c.preset, 30)) return "preset: the template's name";
  if (set("color") && !(typeof c.color === "string" && /^#[0-9a-f]{6}$/i.test(c.color))) return 'color: "#rrggbb"';
  if (
    set("assistant") &&
    !(
      plainObj(c.assistant) &&
      Object.entries(c.assistant).every(([k, v]) => (k === "delete" || k === "settings") && typeof v === "boolean")
    )
  )
    return "assistant: {delete: true|false, settings: true|false}";
  if (set("categories")) {
    const bad = checkCategories(c.categories);
    if (bad) return bad;
  }
  if (set("fields")) {
    const bad = checkFields(c.fields);
    if (bad) return bad;
  }
  if (set("mapStyle") && c.mapStyle !== "streets" && c.mapStyle !== "topo")
    return 'mapStyle: "streets" (default) or "topo" (contours and trails, for nature trips)';
  if (set("filters")) {
    const bad = checkFilters(c.filters);
    if (bad) return bad;
  }
  return null;
}

const KEY = /^(?!constructor$)[a-z][a-z0-9_]{1,23}$/; // "constructor": every object has something by that name
const plainObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const trNames = (tr, inner) => plainObj(tr) && Object.entries(tr).every(([l, v]) => isLangCode(l) && inner(v));
function checkCategories(cats) {
  if (!plainObj(cats) || Object.keys(cats).length > 30) return "categories: {<key>: {...}}, up to 30";
  if (Object.keys(cats).filter((k) => k !== "stay" && cats[k]?.hidden !== true).length > 24)
    return "categories: up to 24 shown";
  for (const [k, o] of Object.entries(cats)) {
    const at = `categories.${k}`;
    const isNew = !Object.hasOwn(CATEGORIES, k);
    if (!KEY.test(k) || k === "all" || k === "trip")
      return `${at}: keys are lowercase letters, digits and _ (2–24), not "all", "trip" or "constructor"`;
    if (!plainObj(o)) return `${at}: an object`;
    for (const f of Object.keys(o))
      if (!["name", "about", "icon", "color", "indoor", "subs", "hideSubs", "hidden", "tr"].includes(f))
        return `${at}.${f}: unknown (name, about, icon, color, indoor, subs, hideSubs, hidden, tr)`;
    if (isNew && !text(o.name, 40)) return `${at}: a new category needs a name (up to 40 characters)`;
    if (o.name !== undefined && !text(o.name, 40)) return `${at}.name: text up to 40 characters`;
    if (o.about !== undefined && !text(o.about, 200)) return `${at}.about: text up to 200 characters`;
    if (o.icon !== undefined && !okIcon(o.icon)) return `${at}.icon: one emoji, or one of ${ICON_NAMES.join(", ")}`;
    if (o.color !== undefined && !(typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color)))
      return `${at}.color: "#rrggbb"`;
    if (o.indoor !== undefined && typeof o.indoor !== "boolean") return `${at}.indoor: true or false`;
    if (o.hidden !== undefined && (typeof o.hidden !== "boolean" || (o.hidden && k === "stay")))
      return `${at}.hidden: true or false (stays can't be hidden)`;
    if (
      o.subs !== undefined &&
      !(
        Array.isArray(o.subs) &&
        o.subs.length <= 20 &&
        o.subs.every(
          (x) =>
            Array.isArray(x) &&
            KEY.test(x[0]) &&
            text(x[1], 40) &&
            (x[2] === undefined || x[2] === "in" || x[2] === "out") &&
            x.length <= 3,
        )
      )
    )
      return `${at}.subs: up to 20 of [key, name] or [key, name, "in"|"out"]`;
    if (o.hideSubs !== undefined && !(Array.isArray(o.hideSubs) && o.hideSubs.every((x) => KEY.test(x))))
      return `${at}.hideSubs: [sub keys]`;
    if (
      o.tr !== undefined &&
      !trNames(
        o.tr,
        (v) =>
          plainObj(v) &&
          (v.name === undefined || text(v.name, 40)) &&
          (v.subs === undefined || (plainObj(v.subs) && Object.values(v.subs).every((n) => text(n, 40)))),
      )
    )
      return `${at}.tr: {<lang>: {name, subs: {<key>: name}}}`;
  }
  return null;
}
function checkFilters(fs) {
  if (!Array.isArray(fs) || fs.length > 12) return "filters: a list of up to 12";
  const seen = new Set();
  for (const [i, f] of fs.entries()) {
    const at = `filters[${i}]`;
    if (!plainObj(f) || !KEY.test(f.key) || seen.has(f.key))
      return `${at}: {key, emoji, label, tags, subs, tr} with a unique key (lowercase letters, digits, _)`;
    seen.add(f.key);
    if (!text(f.label, 30) || !text(f.emoji, 8)) return `${at}: label (up to 30 characters) and emoji`;
    const list = (v) => v === undefined || (Array.isArray(v) && v.length <= 12 && v.every((x) => text(x, 40)));
    if (!list(f.tags) || !list(f.subs)) return `${at}: tags and subs are lists of up to 12`;
    const r = f.field;
    if (
      r !== undefined &&
      !(
        plainObj(r) &&
        KEY.test(r.key) &&
        Object.keys(r).every((k) => ["key", "eq", "min", "max"].includes(k)) &&
        (r.eq === undefined || text(r.eq, 40) || typeof r.eq === "boolean") &&
        [r.min, r.max].every((n) => n === undefined || Number.isFinite(n)) &&
        (r.eq !== undefined || r.min !== undefined || r.max !== undefined)
      )
    )
      return `${at}.field: {key, eq (a choice key, or true/false)} or {key, min, max} (numbers)`;
    if (!((f.tags || []).length + (f.subs || []).length) && !r) return `${at}: tags, subs and/or a field rule`;
    if (f.tr !== undefined && !trNames(f.tr, (v) => text(v, 30))) return `${at}.tr: {<lang>: label}`;
  }
  return null;
}

/** The trip's own place fields (trip/config.fields): e.g. a hike's distance, ascent and difficulty. A place keeps the
 *  values in place.extra {<key>: value}. type: number (with unit) | text | choice (options [key, label]) | yesno;
 *  cats: only for those categories (none: all, except stays). */
export const FIELD_TYPES = ["number", "text", "choice", "yesno"];
function checkFields(fs) {
  if (!Array.isArray(fs) || fs.length > 12) return "fields: a list of up to 12";
  const seen = new Set();
  for (const [i, f] of fs.entries()) {
    const at = `fields[${i}]`;
    if (!plainObj(f) || !KEY.test(f.key) || seen.has(f.key))
      return `${at}: {key, label, type, unit, options, cats, tr} with a unique key (lowercase letters, digits, _)`;
    seen.add(f.key);
    if (!text(f.label, 30)) return `${at}.label: up to 30 characters`;
    if (!FIELD_TYPES.includes(f.type)) return `${at}.type: one of ${FIELD_TYPES.join(", ")}`;
    if (f.unit !== undefined && !(f.type === "number" && typeof f.unit === "string" && f.unit.length <= 8))
      return `${at}.unit: up to 8 characters, numbers only`;
    if (
      f.type === "choice"
        ? !(
            Array.isArray(f.options) &&
            f.options.length >= 2 &&
            f.options.length <= 12 &&
            f.options.every((o) => Array.isArray(o) && o.length === 2 && KEY.test(o[0]) && text(o[1], 30))
          )
        : f.options !== undefined
    )
      return `${at}.options: 2–12 of [key, label], for a choice`;
    if (f.cats !== undefined && !(Array.isArray(f.cats) && f.cats.length <= 30 && f.cats.every((c) => KEY.test(c))))
      return `${at}.cats: [category keys]`;
    if (
      f.tr !== undefined &&
      !trNames(
        f.tr,
        (v) =>
          plainObj(v) &&
          (v.label === undefined || text(v.label, 30)) &&
          (v.options === undefined || (plainObj(v.options) && Object.values(v.options).every((n) => text(n, 30)))),
      )
    )
      return `${at}.tr: {<lang>: {label, options: {<key>: label}}}`;
  }
  return null;
}
/** The trip's own place fields (trip/config.fields). Damaged ones are left out. */
export function tripFields(cfg) {
  return Array.isArray(cfg?.fields)
    ? cfg.fields.filter((f) => f && KEY.test(f.key) && FIELD_TYPES.includes(f.type))
    : [];
}
/** place.extra checked against the trip's fields (omit fields to check only the shape). */
export function checkExtra(x, fields) {
  if (!plainObj(x) || Object.keys(x).length > 12) return "extra: {<field key>: value}, up to 12";
  for (const [k, v] of Object.entries(x)) {
    if (v === null) continue;
    const f = fields?.find((y) => y.key === k);
    if (fields && !f)
      return `extra.${k}: not one of the trip's fields (${fields.map((y) => y.key).join(", ") || "none"})`;
    const type = f?.type;
    const good =
      type === "number"
        ? Number.isFinite(v)
        : type === "yesno"
          ? typeof v === "boolean"
          : type === "choice"
            ? f.options.some((o) => o[0] === v)
            : type === "text"
              ? typeof v === "string" && v.length <= 200
              : Number.isFinite(v) || typeof v === "boolean" || (typeof v === "string" && v.length <= 200);
    if (!good)
      return `extra.${k}: ${type === "choice" ? `one of ${f.options.map((o) => o[0]).join(", ")}` : type === "yesno" ? "true or false" : type === "number" ? "a number" : "text (up to 200)"}`;
  }
  return null;
}

/** Checks across settings, on the whole config as it will be after a change (a patch may send only one field). */
export function checkTripConfigWhole(c) {
  if (!c || typeof c !== "object") return null;
  if (date(c.start) && date(c.end) && c.end < c.start) return "end is before start";
  if (c.offline && typeof c.offline === "object") {
    if (!box(c.bounds)) return "offline needs bounds (the map area) set first";
    const [[s, w], [n, e]] = c.offline.bounds || [
      [0, 0],
      [0, 0],
    ];
    const [[S, W], [N, E]] = c.bounds;
    if (s < S || w < W || n > N || e > E)
      return "offline.bounds must lie inside bounds (tiles outside the map area are never fetched)";
  }
  return null;
}

/**
 * Not used any more: places are checked by checkWrite in lib/schema.js.
 * Check the fields of a place (all of them, or only those in a patch). Returns an error message or null.
 * cats: the trip's category keys, to check cat (omit to skip that check); fields: the trip's fields (tripFields), to check extra.
 */
export function checkPlace(p, cats, fields) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return "a place is an object";
  if ("id" in p) return "id is the document's id, not a field";
  const has = (k) => p[k] !== undefined && p[k] !== null;
  const str = (k, n) => !has(k) || (typeof p[k] === "string" && p[k].length <= n);
  const strs = (k) => !has(k) || (Array.isArray(p[k]) && p[k].every((x) => typeof x === "string"));
  if ("name" in p && !(typeof p.name === "string" && p.name.trim())) return "name: text";
  if ("cat" in p && !(typeof p.cat === "string" && (!cats || cats.includes(p.cat) || p.cat === "trip")))
    return `cat: one of ${cats ? cats.join(", ") : "the trip's categories"}`;
  if (has("lat") && !(typeof p.lat === "number" && Math.abs(p.lat) <= 90)) return "lat: a number (−90…90)";
  if (has("lng") && !(typeof p.lng === "number" && Math.abs(p.lng) <= 180)) return "lng: a number (−180…180)";
  for (const k of ["tags", "for", "guests", "reels", "imgs"]) if (!strs(k)) return `${k}: a list of texts`;
  if (has("sources") && !(Array.isArray(p.sources) && p.sources.every((s) => s && typeof s === "object")))
    return "sources: a list of {title, url}";
  for (const k of ["must", "done", "fav", "book", "booked"])
    if (has(k) && typeof p[k] !== "boolean") return `${k}: true or false`;
  if (has("rating") && !(typeof p.rating === "number" && p.rating >= 0 && p.rating <= 5)) return "rating: a number 0–5";
  for (const k of ["short", "sub", "stayType", "img", "srcLang"]) if (!str(k, 300)) return `${k}: text`;
  if (has("tr") && !(typeof p.tr === "object" && !Array.isArray(p.tr))) return "tr: {<lang>: {field: text}}";
  if (has("extra")) {
    const bad = checkExtra(p.extra, fields);
    if (bad) return bad;
  }
  for (const k of ["from", "to"])
    if (has(k) && !date(p[k])) return `${k}: a date, YYYY-MM-DD (a stay's check-in / check-out day)`;
  if (has("from") && has("to") && p.to < p.from) return "to (check-out) is before from (check-in)";
  return null;
}

/** Marks English text the app shows (the build lists it for translation; see i18n-keys in vite.config.ts). */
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
  const own =
    cfg && typeof cfg.categories === "object" && cfg.categories && !Array.isArray(cfg.categories) ? cfg.categories : {};
  const only = cfg?.base === "none"; // the trip's own categories only (a template, or Settings → Categories and filters), in their order
  const out = {};
  const build = (k, base, o) => {
    if (o.hidden === true && k !== "stay") return;
    const hide = new Set(Array.isArray(o.hideSubs) ? o.hideSubs : []);
    const subs = (base?.subs || []).filter(([s]) => !hide.has(s)).map((x) => [...x]);
    for (const x of Array.isArray(o.subs) ? o.subs : []) {
      const i = subs.findIndex(([s]) => s === x[0]);
      if (i < 0) subs.push([...x]);
      else subs[i] = [...x];
    }
    out[k] = {
      name: o.name || base?.name || k,
      about: o.about ?? base?.about,
      icon: o.icon || (base ? k : "star"),
      color: o.color || base?.color,
      indoor: o.indoor ?? base?.indoor ?? false,
      subs,
      tr: o.tr,
    };
  };
  if (!only) for (const [k, base] of Object.entries(CATEGORIES)) if (k !== "stay") build(k, base, own[k] || {});
  for (const [k, o] of Object.entries(own))
    if (k !== "stay" && (only || !Object.hasOwn(CATEGORIES, k)) && o && typeof o === "object") build(k, null, o);
  build("stay", CATEGORIES.stay, own.stay || {});
  return out;
}
/** A trip's own quick filters (trip/config.filters): [{key, emoji, label, tags, subs, tr: {<lang>: label}}]. */
export const tripFilters = (cfg) => (Array.isArray(cfg?.filters) ? cfg.filters : []);
/** The tags an assistant should use on places of this trip. */
export const tripTags = (cfg) => [...new Set([...FILTER_TAGS, ...tripFilters(cfg).flatMap((f) => f.tags || [])])];
