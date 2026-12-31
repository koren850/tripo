// What a place can hold: every field with its rule, the checks of a value against its rule, and what a place that was sent
// becomes. The rules also make the JSON schema for the connector's tools.
import type { Doc, Failure, Mode } from "./types.ts";
import { STAY_TYPES, CATEGORIES, tripCategories } from "./categories.ts";
import { PERSON_ID } from "./ids.ts";
import { TR_FIELDS, isLangCode } from "./languages.ts";
import { fail } from "./limits.ts";
import { LIST_OPS } from "./merge.ts";
import { type TripField, checkExtra, tripFields } from "./trip-config.ts";
import { isDate, isObject, pick } from "./util.ts";

/** What a field of a place can hold. about: what it is, in words for whoever fills it in. hard: out of
 *  range is refused also when an old version is brought back, because it would break the map. */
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
/** What the trip's settings say about places: its categories and its own fields. */
export type PlaceContext = { cats?: string[]; fields?: TripField[] };

/* ---------- the rules ---------- */
// about: what the field is, in words for whoever fills it in. An assistant gets them (worker/mcp/schemas.ts).
export const text = (max: number, about?: string): FieldSpec => ({ type: "string", max, about });
const bool = (about: string) => ({ type: "boolean", about });
const number = (min: number, max: number, about: string) => ({ type: "number", min, max, about });
/** A rule: a whole number from min to max. */
export const integer = (min: number, max: number, about?: string): FieldSpec => ({ type: "integer", min, max, about });
// hard: out of range is wrong on a restore too (it breaks the map)
export const LAT: FieldSpec = {
  ...number(-90, 90, "latitude in degrees; without a position a place has no pin"),
  hard: true,
};
/** The other half of a position; `hard` as for LAT. */
export const LNG: FieldSpec = { ...number(-180, 180, "longitude in degrees"), hard: true };
const oneOf = (values: string[], about: string) => ({ type: "enum", values, about });
const list = (of: FieldSpec, max?: number, about?: string) => ({ type: "list", of, max, about });
const date = (about: string) => ({ type: "date", about });
const PERSON = { type: "string", max: 64, pattern: PERSON_ID }; // an id, never a name
export const BRIEF_MAX = 100_000;

/** Every field a place can have, with its type and limit. More: docs/CONTRACTS.md, "Fields of a place". */
export const PLACE_FIELDS: Record<string, FieldSpec> = {
  name: text(200, "what it is called"), // the only one that is required
  cat: text(40, 'the key of its category; "stay" is where people sleep'),
  sub: text(40, "the key of a sub-category of cat"),
  short: text(300, "one plain line of 3 to 8 words: what you see, eat or do there"),
  address: text(300, "the full address: street with house number, postcode and city"),
  lat: LAT,
  lng: LNG,
  gmaps: text(2000, "a Google Maps link of its own; without one the app makes a search link"),
  about: text(4000, "what it is and why one would like it, in 1 or 2 sentences"),
  tips: text(6000, "practical advice: what to order, the best time, how to get there"),
  hours: text(1000, "opening hours in words, as they are on the trip's dates"), // open: to calculate with
  notes: text(6000, "what the group writes about it"), // members may change this too
  note: text(1000, "what is not confirmed yet, and why"),
  status: oneOf(
    ["ok", "check", "closed"],
    "ok: confirmed, open and in the right place; check: something is not confirmed yet; closed: for now or for good",
  ),
  confidence: oneOf(["high", "medium", "low"], "how sure the research is"),
  verified: text(40, "the day when address and hours were checked, YYYY-MM-DD"),
  sources: { type: "sources", max: 20, about: "the pages the facts come from: [{title, url}]" },
  must: bool("recommended to the group (★), a must-do: one star for everybody"),
  done: bool("somebody went there"),
  book: bool("needs a booking"),
  booked: bool("is booked"),
  bookPri: integer(1, 9, "how urgent booking is: 1 = now … 4 = optional"),
  bookHow: text(1000, "where and when to book"),
  bookUrl: text(2000, "the page to book on"),
  by: text(40, '"assistant" when an assistant suggested it'),
  why: text(1000, "one sentence: why it fits this group"),
  whyFrom: text(500, "where it was found"),
  tags: list(text(40), 40, "keywords, for the search and the quick filters"),
  for: list(PERSON, 200, "who it suits best"),
  guests: list(PERSON, 200, "of a stay: who sleeps there"),
  veg: oneOf(
    ["great", "ok", "limited", "no"],
    "how good it is for vegetarians (great: mostly vegetarian; ok: real mains)",
  ),
  vegDish: text(300, "the best vegetarian dish"),
  rating: number(0, 5, "public stars out of 5"),
  ratingCount: integer(0, 1e9, "from how many ratings"),
  ratingSrc: text(60, 'whose ratings: "Google", "Tripadvisor"…'),
  crowd: oneOf(["quiet", "moderate", "busy", "packed"], "how full it gets on the trip's dates"),
  crowdTimes: text(300, "when it is fullest, and the best time to go"),
  stayType: text(30, "of a stay: which kind"), // a word of STAY_TYPES; the app shows another word as it is
  from: date("of a stay: the day of check-in"),
  to: date("of a stay: the day of check-out"),
  img: { type: "asset", about: "the main photo" },
  imgs: list({ type: "asset" }, 6, "more photos of what it offers: the inside, a dish, the view"),
  credits: { type: "credits", max: 20, about: "who made each photo: {<photo id>: {author, license, source}}" },
  links: { type: "links", max: 20, about: "more pages or videos about it: [{url, title, kind}]" },
  reels: list(text(60), 20, "replaced by links, still read"),
  open: {
    type: "open",
    about: 'opening hours to calculate with: {mon…sun: [["09:00","18:00"]], except: {"YYYY-MM-DD": []}}',
  },
  day: date("the day it is planned for"),
  time: { type: "time", about: "the time it is planned for" },
  bookedAt: integer(0, 1e14, "when it was booked (ms)"),
  bookedFor: text(
    40,
    'the day, and the time, that the booking is for: "2027-04-12 19:30". Noted by itself when booked is switched on; booked: true sent again says that the booking is for the day it is planned for now',
  ),
  bookRef: text(100, "the booking's reference"),
  // decides which stay comes first when nothing else does
  order: number(-1e15, 1e15, "when it was added (ms): its place in the list"),
  srcLang: { type: "lang", about: "the language the texts are written in, when it is not English" },
  extra: { type: "extra", about: "values of the trip's own fields: {<field key>: value}" }, // trip/config.fields
  tr: { type: "tr", about: "translations: {<language code>: {<field>: text}}" },
};
/** The fields that list people of the trip. */
export const PEOPLE_LISTS: string[] = Object.keys(PLACE_FIELDS).filter((field) => PLACE_FIELDS[field].of === PERSON);
/** Fields older versions wrote. Refused on new writes, dropped when an old version is restored or imported. */
export const REMOVED_FIELDS: string[] = ["id", "_check", "fav", "sugg", "approx"];
/** Set by the store, whatever a caller sends. */
export const SERVER_FIELDS: string[] = ["updatedAt", "updatedBy", "createdAt", "createdBy", "mustBy", "doneBy"];
/** Two of them say who: the id of the person who switched the field on. */
export const WHO_SET: { must: "mustBy"; done: "doneBy" } = { must: "mustBy", done: "doneBy" };
/** The fields of a place that can be translated ("text" is the trip info's). */
export const PLACE_TR_FIELDS: string[] = TR_FIELDS.filter((f) => f !== "text");
/** "claude" is what assistants were called before. */
export const byAssistant = (p: { by?: unknown } | null | undefined): boolean =>
  p?.by === "assistant" || p?.by === "claude";

/* ---------- value checks: a message ("text, up to 40 characters") or null. strict: also lengths and ranges ---------- */
export const isText = (value: unknown, max: number, strict: boolean): boolean =>
  typeof value === "string" && (!strict || value.length <= max);
const isWebAddress = (value: string) => typeof value === "string" && /^https?:\/\/\S+$/i.test(value);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const isTime = (value: unknown, pattern: RegExp) => typeof value === "string" && pattern.test(value); // (a pattern alone takes ["09:00"] too)
const PHOTO_ID = /^[0-9a-f]{32}$/;
const ASSET = /^asset:[0-9a-f]{32}$/;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
/** The opening times of one day: [["09:00", "12:00"], …]. */
const isOpenTimes = (value: unknown) =>
  Array.isArray(value) &&
  value.length <= 6 &&
  value.every(
    (range) => Array.isArray(range) && range.length === 2 && isTime(range[0], TIME) && isTime(range[1], END_TIME),
  );
/** The texts in the items of sources and links, and in each credit, with their limits. */
const TEXTS: Record<string, Record<string, number>> = {
  sources: { title: 300, url: 2000 },
  links: { url: 2000, title: 200, kind: 30 },
  credits: { author: 300, license: 100, source: 2000 },
};
/** Whether an item of sources, links or credits holds only the texts it may. */
const hasOnlyTexts = (item: unknown, type: string, strict: boolean) =>
  isObject(item) &&
  Object.entries(item).every(([key, value]) =>
    Object.hasOwn(TEXTS[type], key) ? isText(value, TEXTS[type][key], strict) : !strict,
  );

/** Special opening times: {"YYYY-MM-DD": times}. */
const isExceptions = (value: unknown, strict: boolean) =>
  isObject(value) &&
  (!strict || Object.keys(value).length <= 60) &&
  Object.entries(value).every(([day, times]) => isDate(day) && isOpenTimes(times));
const isOpeningHours = (value: unknown, strict: boolean) =>
  isObject(value) &&
  Object.entries(value).every(([key, times]) =>
    DAYS.includes(key) ? isOpenTimes(times) : key === "except" && isExceptions(times, strict),
  );
const isCredits = (value: unknown, max: number, strict: boolean) =>
  isObject(value) &&
  (!strict || Object.keys(value).length <= max) &&
  Object.entries(value).every(([photo, credit]) => PHOTO_ID.test(photo) && hasOnlyTexts(credit, "credits", strict));

/** A value against its rule: what it should be, or null when it is right. */
export function checkValue(rule: FieldSpec, value: any, strict: boolean): string | null {
  const { type, max, min } = rule as FieldSpec & { max: number; min: number }; // (the types that read them have them)
  switch (type) {
    case "string":
      if (isText(value, max, strict) && (!rule.pattern || rule.pattern.test(value))) return null;
      return rule.pattern ? "a person's id" : `text, up to ${max} characters`;
    case "boolean":
      return typeof value === "boolean" ? null : "true or false";
    case "true":
      return value === true ? null : "true (delete the document to unmark)";
    case "number":
    case "integer": {
      const isKind = type === "integer" ? Number.isInteger(value) : Number.isFinite(value);
      const mustBeInRange = strict || rule.hard;
      if (isKind && (!mustBeInRange || (value >= min && value <= max))) return null;
      return `a ${type === "integer" ? "whole " : ""}number, ${min}…${max}`;
    }
    case "enum":
      return typeof value === "string" && (!strict || rule.values!.includes(value))
        ? null
        : `one of ${rule.values!.join(", ")}`;
    case "date":
      return isDate(value) ? null : "a date, YYYY-MM-DD";
    case "time":
      return isTime(value, TIME) ? null : 'a time, "HH:MM"';
    case "lang":
      return isLangCode(value) ? null : "a language code";
    case "asset":
      return value === "" || (typeof value === "string" && ASSET.test(value))
        ? null
        : '"asset:<id>" (upload the photo first)';
    case "list":
      if (!Array.isArray(value) || (strict && value.length > max)) return `a list, up to ${max}`;
      return value.every((item) => !checkValue(rule.of!, item, strict) && item !== "")
        ? null
        : `a list of: ${checkValue(rule.of!, null, true)}`;
    case "sources":
      return Array.isArray(value) &&
        (!strict || value.length <= max) &&
        value.every((source) => hasOnlyTexts(source, "sources", strict))
        ? null
        : `a list of {title, url}, up to ${max}`;
    case "links":
      return Array.isArray(value) &&
        (!strict || value.length <= max) &&
        value.every((link) => hasOnlyTexts(link, "links", strict) && isWebAddress(link.url))
        ? null
        : `a list of {url (http or https), title, kind}, up to ${max}`;
    case "credits":
      return isCredits(value, max, strict) ? null : "{<photo id>: {author, license, source}}";
    case "open":
      return isOpeningHours(value, strict) ? null : '{mon…sun: [["09:00", "18:00"]], except: {"YYYY-MM-DD": []}}';
  }
  return "not allowed";
}

/** For a restore: the parts of a list or object that are right, so that one bad item doesn't lose the others. */
function salvage(rule: FieldSpec, value: any) {
  const { type } = rule;
  const textsOf = (item: object) =>
    pick(item, (key, text) => Object.hasOwn(TEXTS[type], key) && typeof text === "string");
  if (type === "list" && Array.isArray(value))
    return value.filter((item) => item !== "" && !checkValue(rule.of!, item, false));
  if (type === "sources" && Array.isArray(value))
    return value
      .filter(isObject)
      .map(textsOf)
      .filter((source) => Object.keys(source).length);
  if (type === "links" && Array.isArray(value))
    return value
      .filter(isObject)
      .map(textsOf)
      .filter((link) => isWebAddress(link.url));
  if (type === "credits" && isObject(value)) {
    const credits = pick(value, (photo, credit) => PHOTO_ID.test(photo) && isObject(credit));
    return Object.fromEntries(Object.entries(credits).map(([photo, credit]) => [photo, textsOf(credit)]));
  }
  if (type === "open" && isObject(value)) {
    const week = pick(value, (key, times) => DAYS.includes(key) && isOpenTimes(times));
    if (!isObject(value.except)) return week;
    return { ...week, except: pick(value.except, (day, times) => isDate(day) && isOpenTimes(times)) };
  }
  return value;
}

/** What a check of one field gives: the value to keep, or in words what is wrong. Neither: leave the field out. */
export type Cleaned = { value?: any; message?: string };
/** tr: {<lang>: {<field>: text}}. Returns {value} (cleaned) or {message}. In a patch, null removes. */
export function cleanTr(tr: unknown, fields: string[], strict: boolean, patch: boolean): Cleaned {
  if (!isObject(tr)) return { message: "{<language>: {<field>: text}}" };
  const out: Record<string, any> = {};
  for (const [lang, texts] of Object.entries(tr)) {
    if (texts === null && isLangCode(lang)) {
      if (patch) out[lang] = null;
      continue;
    }
    if (!isLangCode(lang) || !isObject(texts)) {
      if (strict) return { message: `${lang}: a language code with {<field>: text}` };
      continue;
    }
    for (const [field, text] of Object.entries(texts)) {
      const max = field === "text" ? BRIEF_MAX : PLACE_FIELDS[field]?.max;
      const isTranslated = fields.includes(field);
      if (isTranslated && (text === null ? patch : isText(text, max!, strict))) (out[lang] ||= {})[field] = text;
      else if (strict && text !== null)
        return {
          message: `${lang}.${field}: ${isTranslated ? `text, up to ${max} characters` : "not a translated field"}`,
        };
    }
  }
  return { value: out };
}

/** extra: {<field key>: value}; fields: the trip's (omit to check only the shape). Returns like cleanTr. */
function cleanExtra(extra: any, fields: TripField[] | undefined, strict: boolean, patch: boolean): Cleaned {
  if (strict) {
    const message = checkExtra(extra, fields);
    if (message) return { message: message.replace(/^extra[.:]? ?/, "") };
  } else if (!isObject(extra)) return { message: "{<field key>: value}" };
  return { value: pick(extra, (key, value) => (value === null ? patch : !checkExtra({ [key]: value }))) };
}

/** $add or $remove in a patch of a place: what is wrong with it, or null. */
function checkListChange(op: string, change: unknown, body: Doc) {
  if (!isObject(change)) return `${op}: {<list field>: [values]}`;
  for (const [field, values] of Object.entries(change)) {
    if (!LIST_OPS.includes(field)) return `${op}.${field}: not a list (${LIST_OPS.join(", ")})`;
    if (Object.hasOwn(body, field)) return `${field}: send the whole list or ${op}, not both`;
    if (!Array.isArray(values)) return `${op}.${field}: a list`;
    const rule = PLACE_FIELDS[field];
    // $remove names links by their url, and texts as they are stored: an import keeps ones that are too long today
    const holdsTexts = field === "links" || (rule.of?.type === "string" && !rule.of.pattern);
    const message = checkValue(op === "$remove" && holdsTexts ? list(text(2000), rule.max) : rule, values, true);
    if (message) return `${op}.${field}: ${message}`;
  }
  return null;
}

/** One field of a place as it will be stored: {value}, {} to leave it out, or {message}: what is wrong. */
function cleanPlaceField(
  field: string,
  value: unknown,
  { strict, patch, context }: { strict: boolean; patch: boolean; context: PlaceContext },
): Cleaned {
  const rule = Object.hasOwn(PLACE_FIELDS, field) ? PLACE_FIELDS[field] : null;
  if (!rule) return { message: `unknown field "${field}"` };
  // null: a patch removes the field; a new document simply doesn't have it
  if (value === null) {
    if (!patch) return {};
    return field === "name" ? { message: "name: can't be removed" } : { value: null };
  }
  if (rule.type === "tr" || rule.type === "extra") {
    const cleaned =
      rule.type === "tr"
        ? cleanTr(value, PLACE_TR_FIELDS, strict, patch)
        : cleanExtra(value, context.fields, strict, patch);
    return cleaned.message ? { message: `${field}: ${cleaned.message}` } : cleaned;
  }
  const kept = strict ? value : salvage(rule, value);
  const message = checkValue(rule, kept, strict);
  if (message) return { message: `${field}: ${message}` };
  if (strict && field === "cat" && context.cats && !context.cats.includes(kept) && kept !== "trip")
    return { message: `cat: one of ${context.cats.join(", ")}` };
  return { value: field === "by" && kept === "claude" ? "assistant" : kept };
}

/**
 * A place as sent. context: {cats, fields} from placeContext(config), both optional.
 * New writes (create, set, patch) are refused when anything is wrong; restore keeps what it can and drops the rest.
 */
export function cleanPlace(body: Doc, mode: Mode, context: PlaceContext): { body: Doc; error?: undefined } | Failure {
  const strict = mode !== "restore";
  const patch = mode === "patch";
  const out: Record<string, any> = {};
  for (const [field, value] of Object.entries(body)) {
    if (SERVER_FIELDS.includes(field)) continue;
    if (patch && (field === "$add" || field === "$remove")) {
      const message = checkListChange(field, value, body);
      if (message) return fail("invalid_field", message);
      out[field] = value;
      continue;
    }
    const cleaned = cleanPlaceField(field, value, { strict, patch, context });
    if (cleaned.message && strict) return fail("invalid_field", cleaned.message);
    if ("value" in cleaned) out[field] = cleaned.value;
  }
  const needsName = mode === "create" || mode === "set" || (patch && "name" in out);
  if (needsName && !String(out.name ?? "").trim()) return fail("invalid_field", "name: required");
  return { body: out };
}

/** The trip's category keys and own fields, for checking places. */
export const placeContext = (config: unknown): Required<PlaceContext> => ({
  cats: Object.keys(tripCategories(config)),
  fields: tripFields(config),
});

/* ---------- JSON schema (the connector's tool inputs) ---------- */
function schemaOf(rule: FieldSpec): object {
  const { type, max, min } = rule;
  if (type === "string") return { type, maxLength: max };
  if (type === "boolean") return { type };
  if (type === "number" || type === "integer") return { type, minimum: min, maximum: max };
  if (type === "enum") return { type: "string", enum: rule.values };
  if (type === "list") return { type: "array", maxItems: max, items: schemaOf(rule.of!) };
  if (type === "date") return { type: "string", format: "date" };
  if (type === "time") return { type: "string", pattern: TIME.source };
  if (type === "asset") return { type: "string", pattern: `^$|${ASSET.source}` };
  if (type === "lang") return { type: "string" };
  if (type === "sources" || type === "links") {
    const keys = type === "links" ? ["url", "title", "kind"] : ["title", "url"];
    return {
      type: "array",
      maxItems: max,
      items: {
        type: "object",
        properties: Object.fromEntries(keys.map((k) => [k, { type: "string" }])),
        additionalProperties: false,
        ...(type === "links" ? { required: ["url"] } : {}),
      },
    };
  }
  return { type: "object" };
}
/** A place's fields as a JSON schema. cats: the trip's category keys (default: the built-in ones). */
export function placeJsonSchema(cats: string[] = Object.keys(CATEGORIES)): {
  type: "object";
  properties: Record<string, object>;
  additionalProperties: false;
} {
  const properties = Object.fromEntries(Object.entries(PLACE_FIELDS).map(([k, r]) => [k, schemaOf(r)]));
  properties.cat = { type: "string", enum: cats };
  properties.stayType = { ...properties.stayType, description: STAY_TYPES.join(", ") };
  return { type: "object", properties, additionalProperties: false };
}
