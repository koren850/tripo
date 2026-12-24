// Types for lib/categories.js.
import type { FieldRule } from "./trip-config.js";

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
