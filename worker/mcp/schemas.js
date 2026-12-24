// The tools' input schemas for a place. Fields and limits come from PLACE_FIELDS (lib/schema.js), the category keys and
// the trip's own fields from its settings. Only keys: names and descriptions people wrote stay out of the tools' texts.
import { PLACE_TR_FIELDS, placeJsonSchema } from "../../lib/schema.js";
import { tripCategories, tripFields } from "../../lib/shared.js";
import { BASE_VERSION } from "./common.js";

const NAMES = "names as in the app (get_instructions lists the people)";
const ABOUT = {
  sub: "a sub-category of cat",
  short: "one plain line, 3 to 8 words",
  for: `who it suits: ${NAMES}`,
  guests: `who sleeps there: ${NAMES}`,
  img: "the main photo; set_place_photo sets it",
  imgs: "the gallery; set_place_photo adds to it",
  srcLang: "the language the texts are written in, when it is not English",
  open: '{mon…sun: [["09:00","18:00"]], except: {"YYYY-MM-DD": []}}; an empty list is closed, a day left out is unknown',
  day: "the day it is planned for",
  by: "leave it out: create_place sets it",
  order: "leave it out: new places come last",
};
const OLD = ["reels", "credits"]; // still taken, but there are better ways

const extra = (config) => {
  const fields = tripFields(config);
  return {
    type: "object",
    description: fields.length ? "the trip's own fields" : "this trip has no fields of its own",
    properties: Object.fromEntries(
      fields.map((f) => [
        f.key,
        f.type === "number"
          ? { type: "number" }
          : f.type === "yesno"
            ? { type: "boolean" }
            : f.type === "choice"
              ? { type: "string", enum: f.options.map((o) => o[0]) }
              : { type: "string", maxLength: 200 },
      ]),
    ),
  };
};
const orNull = (s) => ({ ...s, type: [s.type, "null"], ...(s.enum ? { enum: [...s.enum, null] } : {}) });

/**
 * A place's fields. patch: null removes a field. Without additionalProperties: the server refuses unknown fields itself,
 * and says which. @param {any} config @param {{patch?: boolean, id?: boolean}} [o] id: an item of upsert_places, which names its place itself
 */
export function placeSchema(config, { patch = false, id = false } = {}) {
  const { properties } = placeJsonSchema(Object.keys(tripCategories(config)));
  const all = {
    ...properties,
    extra: extra(config),
    tr: {
      type: "object",
      description: `translations: {<language code>: {<field>: text}}, for ${PLACE_TR_FIELDS.join(", ")}`,
      additionalProperties: { type: "object" },
    },
  };
  const fields = Object.entries(all)
    .filter(([k]) => !OLD.includes(k))
    .map(([k, s]) => [
      k,
      { ...(patch && k !== "name" ? orNull(s) : s), ...(ABOUT[k] ? { description: ABOUT[k] } : {}) },
    ]);
  return {
    type: "object",
    properties: {
      ...(id ? { id: ID } : {}),
      ...Object.fromEntries(fields),
      ...(id
        ? {
            base_version: {
              ...BASE_VERSION,
              description: "for a place the trip has: the version you read; guards its notes",
            },
          }
        : {}),
    },
  };
}
/** The input id of a new place. */
export const ID = { type: "string", description: 'short lowercase slug (a-z, 0-9, dashes), e.g. "blue-door-cafe"' };
