// Types for lib/shared.js (used by the app).
export const LANG_RE: RegExp;
/** Whether it looks like a language code (not whether there is such a language). */
export function isLangCode(l: unknown): l is string;
/** Languages written right to left (the app turns its layout around for them). */
export const RTL: Set<string>;
/** Whether a language is written right to left. */
export function isRtl(l: string): boolean;
/** The ready-made translation for a language, out of the codes there are; undefined when there is none. */
export function packFor(l: string, codes: string[]): string | undefined;
/** Text fields of a place (and the brief: text) that have translations in data.tr[<code>]. */
export const TR_FIELDS: readonly [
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
export function acceptedLangs(header: string | null | undefined): string[];
/** Pick the best of `have` for the visitor: exact match first ("pt-BR"), then the base language ("pt"). */
export function bestLang(header: string | null | undefined, have: string[]): string;
/** Whether it is a real calendar date, "YYYY-MM-DD" (2026-02-30 is not). */
export function isDate(s: unknown): boolean;
/** Every key of the trip settings (trip/config). "name" and "tr" belong to the document, not to the settings. */
export const CONFIG_KEYS: string[];
/** Check a change to the trip settings (doc trip/config). */
export function checkTripConfig(c: unknown): string | null;
/** Checks across settings, on the whole config as it will be after a change (a patch may send only one field). */
export function checkTripConfigWhole(c: unknown): string | null;
/** One of the trip's own place fields (trip/config.fields). options of a choice: [key, label]. cats: only for places of these categories. */
export type TripField = {
  key: string;
  label: string;
  type: "number" | "text" | "choice" | "yesno";
  unit?: string;
  options?: [string, string][];
  cats?: string[];
  tr?: Record<string, { label?: string; options?: Record<string, string> }>;
};
/** The trip's own place fields (trip/config.fields): e.g. a hike's distance, ascent and difficulty. */
export const FIELD_TYPES: string[];
/** The trip's own place fields (trip/config.fields). Damaged ones are left out. */
export function tripFields(cfg: unknown): TripField[];
/** Check place.extra against the trip's fields (omit fields to check only the shape): what is wrong, or null. */
export function checkExtra(x: unknown, fields?: TripField[]): string | null;
/** What a quick filter asks of one of the trip's own fields: a value (eq), or a number from min to max. */
export type FieldRule = { key: string; eq?: string | boolean; min?: number; max?: number };
/** A sub-category: [key, name], and whether it is indoors or outdoors when that differs from its category. */
export type Sub = [string, string] | [string, string, "in" | "out"];
/** The categories the app has built in. What a trip really shows: tripCategories. */
export const CATEGORIES: Record<string, { name: string; about?: string; color?: string; indoor: boolean; subs: Sub[] }>;
/** Icons a category can use (the app has a drawing for each). */
export const ICON_NAMES: string[];
/** A category icon may also be one emoji (drawn as text, never as markup). */
export function isEmoji(s: unknown): boolean;
/** Whether a category can have this icon: a name from the list, or one emoji. */
export function okIcon(s: unknown): boolean;
/** The quick filters the app has built in (a trip chooses which to show: trip/config.quick). */
export const BUILT_IN_QUICK: string[];
/** Kinds of stay (place.stayType). */
export const STAY_TYPES: string[];
/** Tags the built-in quick filters read (besides category and fields); a trip's own filters add theirs. */
export const FILTER_TAGS: string[];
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
/**
 * A trip's categories: the defaults with the trip's own changes (trip/config.categories), in order (defaults first, the
 * trip's new ones after, "stay" last). Per key: {name, about, icon, color "#rrggbb", indoor, subs [[key, name, "in"|"out"]]
 * (added, or replacing a sub with the same key), hideSubs [keys], hidden (a default the trip doesn't use; not "stay"),
 * tr {<lang>: {name, subs: {<key>: name}}} (names in the trip's languages, for names the app doesn't know)}.
 */
export function tripCategories(cfg: unknown): Record<string, TripCategory>;
/** A trip's own quick filters (trip/config.filters): [{key, emoji, label, tags, subs, tr: {<lang>: label}}]. */
export function tripFilters(cfg: unknown): {
  key: string;
  emoji: string;
  label: string;
  tags?: string[];
  subs?: string[];
  field?: FieldRule;
  tr?: Record<string, string>;
}[];
/** The tags an assistant should use on places of this trip. */
export function tripTags(cfg: unknown): string[];
