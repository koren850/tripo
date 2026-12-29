// The tools' input schemas for a place. Fields, limits and what a field is come from PLACE_FIELDS (lib/place-fields.ts),
// the category keys and the trip's own fields from its settings. Only keys: names and descriptions
// people wrote stay out of the tools' texts.
import { type AnyDoc, PLACE_FIELDS, PLACE_TR_FIELDS, placeJsonSchema } from "../../lib/schema.ts";
import { type TripField, tripCategories, tripFields } from "../../lib/shared.ts";
import { BASE_VERSION } from "./common.ts";

const NAMES = "names exactly as in the app (get_instructions lists the people)";
/** What an assistant needs to know of a field besides what it is (`about` in PLACE_FIELDS). */
const HOW: Record<string, string> = {
  for: NAMES,
  guests: NAMES,
  img: "set_place_photo sets it",
  imgs: "set_place_photo {add: true} adds one, update_place takes away or changes the order",
  open: "an empty list is closed, a day left out is unknown; only confirmed ones",
  by: "leave it out: create_place sets it",
  order: "leave it out: new places come last",
};
/** What a field is, for an assistant: the same words in the tools' schemas and in the instructions. */
export const describeField = (field: string) => [PLACE_FIELDS[field].about, HOW[field]].filter(Boolean).join("; ");
/** The fields whose name says too little. Only these have a description in the schemas, which are sent with every
 *  conversation; the instructions describe all. */
const DESCRIBED = ["sub", "short", "srcLang", "day", ...Object.keys(HOW)];
/** Still taken, but there are better ways: links, and set_place_photo. */
export const OLD_FIELDS = ["reels", "credits"];

/** The schema of a value of a trip's own field. */
function valueSchema(field: TripField) {
  switch (field.type) {
    case "number":
      return { type: "number" };
    case "yesno":
      return { type: "boolean" };
    case "choice":
      return { type: "string", enum: field.options!.map(([key]) => key) };
    default:
      return { type: "string", maxLength: 200 };
  }
}
/** The schema of place.extra on this trip. */
function extraSchema(config: unknown) {
  if (!config) return { type: "object", description: "the trip's own fields (get_instructions names them)" };
  const fields = tripFields(config);
  return {
    type: "object",
    description: fields.length ? "the trip's own fields" : "this trip has no fields of its own",
    properties: Object.fromEntries(fields.map((field) => [field.key, valueSchema(field)])),
  };
}
/** The same schema, but null is right too. */
const orNull = (schema: AnyDoc) => ({
  ...schema,
  type: [schema.type, "null"],
  ...(schema.enum ? { enum: [...schema.enum, null] } : {}),
});

/**
 * A place's fields. patch: null removes a field. Without additionalProperties: the server refuses unknown fields
 * itself, and says which. @param config the trip's settings; null: of any trip, so without its category keys and fields
 * @param o id: an item of upsert_places, which names its place itself
 */
export function placeSchema(config: any, { patch = false, id = false }: { patch?: boolean; id?: boolean } = {}) {
  const { properties } = placeJsonSchema(Object.keys(tripCategories(config)));
  const all = {
    ...properties,
    ...(config ? {} : { cat: { type: "string", description: "one of the trip's category keys (get_instructions)" } }),
    extra: extraSchema(config),
    tr: {
      type: "object",
      description: `translations: {<language code>: {<field>: text}}, for ${PLACE_TR_FIELDS.join(", ")}`,
      additionalProperties: { type: "object" },
    },
  };
  const fields = Object.entries(all)
    .filter(([key]) => !OLD_FIELDS.includes(key))
    .map(([key, schema]) => [
      key,
      {
        ...(patch && key !== "name" ? orNull(schema) : schema),
        ...(DESCRIBED.includes(key) ? { description: describeField(key) } : {}),
      },
    ]);
  const base = { ...BASE_VERSION, description: "for a place the trip has: the version you read; guards its notes" };
  return {
    type: "object",
    properties: {
      ...(id ? { id: ID } : {}),
      ...Object.fromEntries(fields),
      ...(id ? { base_version: base } : {}),
    },
  };
}
/** The input id of a new place. */
export const ID = { type: "string", description: 'short lowercase slug (a-z, 0-9, dashes), e.g. "blue-door-cafe"' };
