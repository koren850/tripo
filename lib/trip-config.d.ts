// Types for lib/trip-config.js.
/** Every key of the trip settings (trip/config). */
export const CONFIG_KEYS: string[];
/** Settings older versions wrote. Ignored. */
export const OLD_CONFIG_KEYS: string[];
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
/** The types a trip's own place field can have. */
export const FIELD_TYPES: string[];
/** The trip's own place fields (trip/config.fields). Damaged ones are left out. */
export function tripFields(cfg: unknown): TripField[];
/** Check place.extra against the trip's fields (omit fields to check only the shape): what is wrong, or null. */
export function checkExtra(x: unknown, fields?: TripField[]): string | null;
/** What a quick filter asks of one of the trip's own fields: a value (eq), or a number from min to max. */
export type FieldRule = { key: string; eq?: string | boolean; min?: number; max?: number };
