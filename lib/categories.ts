// The categories of places: the built-in ones, what a trip makes of them, icons, quick filters and kinds of stay.
import type { FieldRule } from "./trip-config.ts";
import { isObject } from "./util.ts";

/** A sub-category: [key, name], and whether it is indoors or outdoors when that differs from its category. */
export type Sub = [string, string] | [string, string, "in" | "out"];
/** A built-in category. */
export type Category = { name: string; about?: string; color?: string; indoor: boolean; subs: Sub[] };
/** A category of a trip, with everything filled in. */
export type TripCategory = {
  name: string;
  about?: string;
  icon: string;
  color?: string;
  indoor: boolean;
  subs: Sub[];
  tr?: Record<string, { name?: string; subs?: Record<string, string> }>;
};
/** One of a trip's own quick filters. A place matches by any tag, sub or the field rule. */
export type TripFilter = {
  key: string;
  emoji: string;
  label: string;
  tags?: string[];
  subs?: string[];
  field?: FieldRule;
  tr?: Record<string, string>;
};

/** Marks English text the app shows (the build lists it for translation; see scripts/build/i18n-keys.ts). */
const tk = (en: string) => en;

/**
 * The default categories and sub-categories (place.cat, place.sub), for the app and for the assistant's instructions
 * alike. Each trip can rename, hide, extend or add categories in its settings (trip/config.categories: see
 * tripCategories below). name: shown in the app (translated per trip) · about: a hint for the assistant · indoor:
 * places are indoors unless tagged or their sub says otherwise · subs: [key, name, "in"|"out"?] (keys are stored in
 * places) · color: the pins' colour. Icons: ICON_NAMES, drawn by the app (web/src/lib/places.ts). These are the "city"
 * defaults; a trip with base "none" (set by a template, lib/presets.ts, or in Settings → Categories and filters) uses
 * only its own categories.
 */
export const CATEGORIES: Record<string, Category> = {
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
export const ICON_NAMES: string[] = [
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
export const isEmoji = (s: unknown): boolean =>
  (typeof s === "string" &&
    s.length <= 16 &&
    /^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F?\u20E3)*$/u.test(
      s,
    )) ||
  /^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test((s as string) ?? "");
/** Whether a category can have this icon: a name from the list, or one emoji. */
export const okIcon = (s: unknown): boolean => ICON_NAMES.includes(s as string) || isEmoji(s);
/** The quick filters the app has built in (a trip chooses which to show: trip/config.quick). */
export const BUILT_IN_QUICK: string[] = ["veg", "indoor", "free", "calm"];
/** Kinds of stay (place.stayType). */
export const STAY_TYPES: string[] = ["apartment", "hotel", "house", "airbnb", "hostel", "camping", "hut"];
/** Tags the built-in quick filters read (besides category and fields); a trip's own filters add theirs. */
export const FILTER_TAGS: string[] = ["indoor", "outdoor", "free"];

/**
 * A trip's categories: the defaults with the trip's own changes (trip/config.categories), in order (defaults first, the
 * trip's new ones after, "stay" last). Per key: {name, about, icon, color "#rrggbb", indoor, subs [[key, name,
 * "in"|"out"]] (added, or replacing a sub with the same key), hideSubs [keys], hidden (a default the trip doesn't use;
 * not "stay"), tr {<lang>: {name, subs: {<key>: name}}} (names in the trip's languages, for names the app doesn't
 * know)}.
 */
export function tripCategories(cfg: any): Record<string, TripCategory> {
  const own = isObject(cfg?.categories) ? cfg.categories : {};
  // the trip's own categories only (a template, or Settings → Categories and filters), in their order
  const onlyOwn = cfg?.base === "none";
  const out: Record<string, TripCategory> = {};
  const add = (key: string, base: Category | null, changes: any) => {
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
function mergeCategory(key: string, base: Category | null, changes: any): TripCategory {
  const hidden = new Set(Array.isArray(changes.hideSubs) ? changes.hideSubs : []);
  const subs = (base?.subs || []).filter(([subKey]) => !hidden.has(subKey)).map((sub): Sub => [...sub]);
  for (const sub of Array.isArray(changes.subs) ? changes.subs : []) {
    const i = subs.findIndex(([subKey]) => subKey === sub[0]);
    if (i < 0) subs.push([...sub] as Sub);
    else subs[i] = [...sub] as Sub;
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
export const tripFilters = (cfg: any): TripFilter[] => (Array.isArray(cfg?.filters) ? cfg.filters : []);
/** The tags an assistant should use on places of this trip. */
export const tripTags = (cfg: any): string[] => [
  ...new Set([...FILTER_TAGS, ...tripFilters(cfg).flatMap((f) => f.tags || [])]),
];
