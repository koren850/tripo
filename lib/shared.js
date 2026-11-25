// Rules shared by the app (web/src) and the server (functions/, lib/), so they are written once.
// Types for the app: lib/shared.d.ts.

/** A language code: "en", "pt", or with a region, "pt-BR". */
export const LANG_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
export const isLangCode = (l) => typeof l === "string" && LANG_RE.test(l);

/** Languages written right to left (the app turns its layout around for them). */
export const RTL = new Set(["ar", "he", "fa", "ur", "yi"]);
export const isRtl = (l) => RTL.has(String(l).split("-")[0]);

/** Text fields of a place (and the brief: text) that have translations in data.tr[<code>]. */
export const TR_FIELDS = ["name", "about", "tips", "hours", "bookHow", "why", "whyFrom", "short", "notes", "note", "text", "vegDish", "crowdTimes"];

/** The visitor's languages from an Accept-Language header, best first ("pt-BR,pt;q=0.9,en" → ["pt-BR", "pt", "en"]). */
export function acceptedLangs(header) {
  return String(header || "").split(",")
    .map((part) => { const [tag, q] = part.trim().split(";q="); return { tag: tag.trim(), q: q === undefined ? 1 : Number(q) || 0 }; })
    .filter((x) => x.tag && x.q > 0).sort((a, b) => b.q - a.q)
    .map((x) => x.tag.replace(/^([a-z]+)-([a-z]+)$/i, (m, a, b) => `${a.toLowerCase()}-${b.toUpperCase()}`).replace(/^[A-Z]+$/, (m) => m.toLowerCase()));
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

const box = (b) => Array.isArray(b) && b.length === 2 && b.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && isFinite(n)))
  && b[0][0] < b[1][0] && b[0][1] < b[1][1] && b[0][0] >= -90 && b[1][0] <= 90 && b[0][1] >= -180 && b[1][1] <= 180;
const date = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const text = (s, n) => typeof s === "string" && s.trim().length > 0 && s.length <= n;

/**
 * Check a change to the trip settings (doc trip/config). Returns an error message, or null when it is fine.
 * Fields (all optional; null removes one):
 *   title, city            names shown in the app (≤ 60 characters)
 *   start, end             trip dates, YYYY-MM-DD
 *   tz                     time zone for times in the app, e.g. "Europe/Lisbon"
 *   center {lat, lng}      where the map starts
 *   bounds [[s, w], [n, e]] how far the map pans; "where am I" only shows inside; new map tiles only inside
 *   offline {bounds, minZoom, maxZoom}  map tiles kept on phones for offline use (zoom 1–16; ~90 KB a tile; at most 1500)
 *   local {<code>: {title, city}}       the names in other languages
 */
export function checkTripConfig(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return "send an object";
  const allowed = ["title", "city", "start", "end", "tz", "center", "bounds", "offline", "local", "name", "tr"];
  for (const k of Object.keys(c)) if (!allowed.includes(k)) return `unknown setting "${k}" (allowed: ${allowed.slice(0, 9).join(", ")})`;
  const set = (k) => c[k] !== undefined && c[k] !== null;
  if (set("title") && !text(c.title, 60)) return "title: text up to 60 characters";
  if (set("city") && !text(c.city, 60)) return "city: text up to 60 characters";
  for (const k of ["start", "end"]) if (set(k) && !date(c[k])) return `${k}: YYYY-MM-DD`;
  if (set("start") && set("end") && c.end < c.start) return "end is before start";
  if (set("tz")) { try { new Intl.DateTimeFormat("en", { timeZone: c.tz }); } catch { return `tz: unknown time zone "${c.tz}"`; } }
  if (set("center") && !(typeof c.center === "object" && isFinite(c.center.lat) && isFinite(c.center.lng) && Math.abs(c.center.lat) <= 90 && Math.abs(c.center.lng) <= 180)) return "center: {lat, lng}";
  if (set("bounds") && !box(c.bounds)) return "bounds: [[south, west], [north, east]]";
  if (set("offline")) {
    const o = c.offline, z = (v) => Number.isInteger(v) && v >= 1 && v <= 16;
    if (typeof o !== "object" || !box(o.bounds)) return "offline.bounds: [[south, west], [north, east]]";
    if ((o.minZoom !== undefined && !z(o.minZoom)) || (o.maxZoom !== undefined && !z(o.maxZoom)) || (o.minZoom ?? 12) > (o.maxZoom ?? 16)) return "offline zooms: whole numbers 1–16, minZoom ≤ maxZoom";
  }
  if (set("local")) {
    if (typeof c.local !== "object" || Array.isArray(c.local)) return "local: {<language code>: {title, city}}";
    for (const [l, v] of Object.entries(c.local)) {
      if (!isLangCode(l) || !v || typeof v !== "object") return `local.${l}: {title, city}`;
      for (const [k, s] of Object.entries(v)) if (!["title", "city"].includes(k) || !text(s, 60)) return `local.${l}.${k}: title or city, up to 60 characters`;
    }
  }
  return null;
}

/** Marks English text the app shows (the build lists it for translation; see i18n-keys in vite.config.ts). */
const tk = (en) => en;

/**
 * Categories and their sub-categories (place.cat, place.sub), for the app and for Claude's instructions alike.
 * name: shown in the app (translated per trip) · about: a hint for Claude · subs: [key, name] (keys are stored in places).
 * Icons and colours are in the app (web/src/lib/places.ts, styles.css --c-<cat>).
 */
export const CATEGORIES = {
  food: { name: tk("Food"), subs: [["local", tk("Local food")], ["meat", tk("Meat & grill")], ["asian", tk("Asian")], ["veggie", tk("Vegetarian")], ["brunch", tk("Brunch & breakfast")], ["fine", tk("Fine dining")], ["quick", tk("Quick & cheap")], ["intl", tk("International")]] },
  sweets: { name: tk("Cafés & sweets"), subs: [["cakes", tk("Cakes & pastry")], ["grand", tk("Historic cafés")], ["coffee", tk("Coffee")], ["bakery", tk("Bakeries")], ["icecream", tk("Ice cream & bubble tea")], ["animals", tk("Animal cafés")]] },
  drinks: { name: tk("Bars & nightlife"), subs: [["cocktails", tk("Cocktails")], ["themed", tk("Themed bars")], ["beer", tk("Beer & pubs")], ["wine", tk("Wine")], ["music", tk("Live music & jazz")], ["clubs", tk("Clubs")], ["views", tk("Rooftops & views")]] },
  activity: { name: tk("Experiences"), about: "tours, shows, nature, rides, seasonal fun, day trips", subs: [["shows", tk("Shows & concerts")], ["nature", tk("Animals & nature")], ["rides", tk("Rides & transport")], ["winter", tk("Winter fun")], ["tours", tk("Tours")], ["trips", tk("Day trips")]] },
  action: { name: tk("Action & fun"), about: "playful and adrenaline fun: karting, shooting, axe throwing, bowling, mini golf", subs: [["games", tk("Games & arenas")], ["golf", tk("Mini golf & bowling")], ["karting", tk("Karting")], ["shooting", tk("Shooting & paintball")], ["smash", tk("Smash & throw")], ["flying", tk("Flying")]] },
  sight: { name: tk("Sights"), subs: [["landmarks", tk("Landmarks")], ["churches", tk("Churches & temples")], ["views", tk("Towers & views")], ["libraries", tk("Libraries")]] },
  museum: { name: tk("Museums & art"), subs: [["museums", tk("Museums")], ["galleries", tk("Galleries & art")], ["fun", tk("Fun museums")]] },
  hidden: { name: tk("Hidden gems"), subs: [["statues", tk("Quirky art & statues")], ["places", tk("Secret places")], ["views", tk("Secret views")], ["gardens", tk("Gardens & parks")]] },
  market: { name: tk("Markets"), subs: [["xmas", tk("Christmas markets")], ["food", tk("Food markets")], ["flea", tk("Flea markets")]] },
  shopping: { name: tk("Shopping"), subs: [["antiques", tk("Antiques")], ["fashion", tk("Fashion & vintage")], ["souvenirs", tk("Souvenirs & crafts")], ["books", tk("Books & records")], ["streets", tk("Streets & malls")]] },
  stay: { name: tk("Stay"), about: "where people sleep", subs: [] },
};
/** Tags the quick filters read (besides category and fields): see QUICK in web/src/lib/places.ts. */
export const FILTER_TAGS = ["indoor", "outdoor", "free", "christmas"];
