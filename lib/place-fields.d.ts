// Types for lib/place-fields.js.
import type { Doc, Failure, Mode } from "./schema.js";
import type { TripField } from "./trip-config.js";

/** What a field of a place can hold. about: what it is, in words for whoever fills it in. */
export type FieldSpec = {
  type: string;
  max?: number;
  min?: number;
  values?: string[];
  of?: FieldSpec;
  pattern?: RegExp;
  hard?: boolean;
  about?: string;
};
/** Every field a place can have, with its type and limit. */
export const PLACE_FIELDS: Record<string, FieldSpec>;
/** The fields that list people of the trip. */
export const PEOPLE_LISTS: string[];
/** Fields older versions wrote. */
export const REMOVED_FIELDS: string[];
/** Set by the store, whatever a caller sends. */
export const SERVER_FIELDS: string[];
/** Two of them say who: the id of the person who switched the field on. */
export const WHO_SET: { must: "mustBy"; done: "doneBy" };
/** The fields of a place that can be translated ("text" is the trip info's). */
export const PLACE_TR_FIELDS: string[];
/** Whether an assistant suggested this place ("claude" is what assistants were called before). */
export function byAssistant(p: { by?: unknown } | null | undefined): boolean;
/** What the trip's settings say about places: its categories and its own fields. */
export type PlaceContext = { cats?: string[]; fields?: TripField[] };
/** The trip's category keys and own fields, for checking places. */
export function placeContext(config: unknown): Required<PlaceContext>;
/** A place's fields as a JSON schema. cats: the trip's category keys (default: the built-in ones). */
export function placeJsonSchema(cats?: string[]): {
  type: "object";
  properties: Record<string, object>;
  additionalProperties: false;
};

/* ---------- for lib/check-doc.js, which checks the other documents with the same rules ---------- */
/** The two halves of a position, in degrees. Out of range is refused on a restore too: it would break the map. */
export const LAT: FieldSpec;
export const LNG: FieldSpec;
/** The longest trip info, in characters. */
export const BRIEF_MAX: number;
/** A rule: text of at most max characters. */
export function text(max: number, about?: string): FieldSpec;
/** A rule: a whole number from min to max. */
export function integer(min: number, max: number, about?: string): FieldSpec;
/** Whether it is text. strict: also not longer than max. */
export function isText(value: unknown, max: number, strict: boolean): boolean;
/** A value against its rule: what it should be, or null when it is right. strict: also lengths and ranges. */
export function checkValue(rule: FieldSpec, value: unknown, strict: boolean): string | null;
/** Translations, {<lang>: {<field>: text}}, for these fields. In a patch, null removes. */
export function cleanTr(
  tr: unknown,
  fields: string[],
  strict: boolean,
  patch: boolean,
): { value: Doc; message?: undefined } | { message: string; value?: undefined };
/** A place as sent, cleaned. */
export function cleanPlace(body: Doc, mode: Mode, context: PlaceContext): { body: Doc; error?: undefined } | Failure;
