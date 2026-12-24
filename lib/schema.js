// The data model of one trip: collections, roles, limits, the tables, and what each document may hold. Used by the
// Worker (every write goes through checkWrite, canWrite, then checkDoc) and by the app. docs/CONTRACTS.md explains it.
// Types: lib/schema.d.ts. Server messages are plain English (the app shows its own, translated, texts by error code).
import {
  CATEGORIES,
  CONFIG_KEYS,
  ICON_NAMES,
  STAY_TYPES,
  TR_FIELDS,
  checkExtra,
  checkTripConfig,
  checkTripConfigWhole,
  isDate,
  isLangCode,
  tripCategories,
  tripFields,
} from "./shared.js";
import { PRESETS } from "./presets.js";
import { LIST_OPS, touches } from "./merge.js";
import { differs, isObject } from "./util.js";

export { REGISTRY_SQL, TABLES_SQL } from "./tables.js";

/** How many migrations a trip has when it is up to date (worker/trip/migrations.js counts them itself; a test compares the two). */
export const SCHEMA_VERSION = 1;
/** The kinds of documents (docs.col). */
export const COLLECTIONS = ["trip", "places", "marks", "meet", "i18n"];
/** The ids in the collection "trip": the settings and the trip info. */
export const TRIP_DOCS = ["config", "brief"];
/** What the doc route takes. Meet pins (POST meet) and languages (admin/strings) have their own routes. */
export const DOC_COLLECTIONS = ["trip", "places", "marks"];
/** What a person can be in a trip. What each may do: canWrite below, and docs/CONTRACTS.md, "Roles". */
export const ROLES = ["owner", "editor", "member", "viewer", "assistant"];
/** A trip's state (meta.status). archived: everything reads, nothing writes. deleted: every trip route answers 410. */
export const STATUSES = ["active", "archived", "deleted"];
/** Icon and template names, taken from where they are defined (the connector's tool schemas use these). */
export const ICONS = ICON_NAMES;
/** The names of the templates (lib/presets.js). */
export const TEMPLATES = Object.keys(PRESETS);

/** Every size, number and time that is limited, for the Worker, the app and the scripts. Listed in docs/CONTRACTS.md, "Limits". */
export const LIMITS = {
  tripBytes: 250 * 1024 * 1024, // photos, history and documents together (507 quota)
  versions: [10, 3], // of each document, the newest that stay when a full trip drops old ones: at first, and at least
  docChars: 200_000, // one document as JSON, in characters (413)
  requestBytes: 250_000, // one doc request body (413)
  photoBytes: 1_800_000,
  thumbBytes: 200_000,
  opDays: 30, // how long an x-op-id is remembered (sent again, it changes nothing), and a photo that nothing uses is kept
  devices: { min: 1, max: 5, default: 3 },
  inviteDays: { min: 1, max: 30, default: 7 }, // a personal invitation works once, and this long
  challengeMs: 5 * 60_000, // a passkey challenge: single use
  freshMs: 5 * 60_000, // how long a passkey check counts for the actions that ask for it again (isFresh)
  importMs: 60 * 60_000, // the one-trip credential for scripts/import-trip.mjs
  idleDays: 0, // a trip without config.idleDays: devices are never signed out for being idle
  note: 80, // the note on a meet pin
  number: 1e12, // history ids and versions in an archive: far above any real one, far below where counting gets inexact
};
/** The code of "Add a phone". No 0, 1, I and O: they are easily mixed up. */
export const CODE = { length: 8, ttlMs: 10 * 60_000, alphabet: "23456789ABCDEFGHJKLMNPQRSTUVWXYZ" };

/** Error code → HTTP status. The body is {error, message?, current?}. */
export const ERRORS = {
  invalid_field: 400,
  invalid_config: 400,
  invalid_argument: 400,
  bad_path: 400,
  unauthorized: 401,
  read_only: 403,
  owner_only: 403,
  bad_origin: 403,
  passkey_needed: 403,
  forbidden: 403,
  not_found: 404,
  exists: 409,
  conflict: 409,
  trip_deleted: 410,
  too_large: 413,
  rate_limited: 429,
  quota: 507,
};
/** An error result, as write() returns it and routes send it. */
export const fail = (error, message, more) => ({
  error,
  status: ERRORS[error] || 400,
  ...(message ? { message } : {}),
  ...more,
});

/* ---------- ids, tokens, cookies ---------- */
/** A trip's id. */
export const TRIP_ID = /^[a-z0-9]{6,24}$/;
export const PERSON_ID = /^[A-Za-z0-9_-]{1,64}$/; // no dots: a mark's id is <placeId>.<personId>
/** A document's id (the languages, marks and pins have stricter ones: validId). */
export const DOC_ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
/** x-op-id: random, made by the app once per edit. */
export const OP_ID = /^[A-Za-z0-9_-]{8,64}$/;
/** A photo's id; with -s its small version. */
export const BLOB_ID = /^[0-9a-f]{32}(-s)?$/;
const ASSET = /^asset:[0-9a-f]{32}$/;
const SECRET = /^[A-Za-z0-9_-]{16,100}$/;
/** "<tripId>~<secret>" (invitations, session cookies, assistants' tokens) → {tripId, secret}, or null. */
export function parseToken(token) {
  const [tripId, secret, more] = typeof token === "string" ? token.split("~") : [];
  return more === undefined && TRIP_ID.test(tripId || "") && SECRET.test(secret || "") ? { tripId, secret } : null;
}
/** The cookie of one trip. __Host- : only over https, only for this address, for all of its paths. */
export const cookieName = (tripId) => `__Host-tm_${tripId}`;
/** The cookie of the site's host. */
export const HOST_COOKIE = "__Host-tm_host";
/** The id of someone's "want to go" on a place. */
export const markId = (placeId, personId) => `${placeId}.${personId}`;
/** The two ids in a mark's id, or null. Split at the last dot: a place's id may have dots, a person's never has. */
export function parseMarkId(id) {
  const at = String(id).lastIndexOf(".");
  const placeId = String(id).slice(0, at);
  const personId = String(id).slice(at + 1);
  return at > 0 && DOC_ID.test(placeId) && PERSON_ID.test(personId) ? { placeId, personId } : null;
}

/* ---------- a trip's page: /<slug>/ ---------- */
/** First path parts that mean something else. Files need no entry: a slug has no dot. */
export const RESERVED_SLUGS = [
  "t",
  "api",
  "join",
  "setup",
  "mcp",
  "assets",
  "home",
  "new",
  "admin",
  "settings",
  "people",
  "login",
  "signin",
  "about",
  "help",
  "privacy",
  "static",
  "public",
  "cdn-cgi",
  "index",
  "sw",
  "manifest",
  "favicon",
];
/** The shape of a page address. okSlug also refuses the reserved words. */
export const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
/** Whether a trip may be called this (that no other trip is: ask the Registry). */
export const okSlug = (s) => typeof s === "string" && SLUG.test(s) && !RESERVED_SLUGS.includes(s);
/** A first suggestion from the trip's city and start date: "lisbon-2027". The Registry adds -2, -3… when it is taken. */
export function suggestSlug(city, start) {
  const words = String(city || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 30)
    .replace(/^-+|-+$/g, "");
  const year = /^\d{4}/.exec(String(start || ""))?.[0];
  const slug = [words || "trip", year].filter(Boolean).join("-");
  return okSlug(slug) ? slug : `trip-${slug}`;
}

/* ---------- owners prove who they are with a passkey ---------- */
/** The role a session acts with. Only a session that has checked the owner's passkey is an owner; until then an owner
 *  can only look. person: {role}, session: {passkey_at}. */
export const actingRole = (person, session) =>
  person.role === "owner" && !session?.passkey_at ? "viewer" : person.role;
/** Whether the passkey was checked in the last few minutes (the actions that need this are listed in docs/CONTRACTS.md). */
export const isFresh = (session, now) =>
  !!session?.passkey_at && now >= session.passkey_at && now - session.passkey_at <= LIMITS.freshMs;

/* ---------- what a place holds ---------- */
// One rule per field; validation (below) and the JSON schema (placeJsonSchema) both come from this table.
const text = (max) => ({ type: "string", max });
const bool = { type: "boolean" };
const number = (min, max) => ({ type: "number", min, max });
const integer = (min, max) => ({ type: "integer", min, max });
// hard: out of range is wrong on a restore too (it breaks the map)
const LAT = { ...number(-90, 90), hard: true };
const LNG = { ...number(-180, 180), hard: true };
const oneOf = (...values) => ({ type: "enum", values });
const list = (of, max) => ({ type: "list", of, max });
const date = { type: "date" };
const person = { type: "string", max: 64, pattern: PERSON_ID };
const BRIEF_MAX = 100_000;

/** Every field a place can have, with its type and limit. More: docs/CONTRACTS.md, "Fields of a place". */
export const PLACE_FIELDS = {
  name: text(200), // the only one that is required
  cat: text(40), // the key of a category; "stay" is where people sleep
  sub: text(40), // the key of a sub-category
  short: text(300), // one plain line about it, 3 to 8 words
  address: text(300),
  lat: LAT, // without a position it has no pin
  lng: LNG,
  gmaps: text(2000), // a Google Maps link of its own; without one the app makes a search link
  about: text(4000), // what it is
  tips: text(6000), // practical advice
  hours: text(1000), // opening hours in words (open: to calculate with)
  notes: text(6000), // what the group writes about it; members may change this too
  note: text(1000), // what is not confirmed yet, and why
  status: oneOf("ok", "check", "closed"), // check: something is not confirmed yet
  confidence: oneOf("high", "medium", "low"), // how sure the research is
  verified: text(40), // the date when address and hours were checked
  sources: { type: "sources", max: 20 }, // where the facts come from: [{title, url}]
  must: bool, // on the wishlist
  done: bool, // somebody went there
  book: bool, // needs a booking
  booked: bool, // is booked
  bookPri: integer(1, 9), // how urgent booking is: 1 = now … 4 = optional
  bookHow: text(1000), // where and when to book
  bookUrl: text(2000), // the page to book on
  by: text(40), // "assistant" when an assistant suggested it
  why: text(1000), // why it fits this group
  whyFrom: text(500), // where it was found
  tags: list(text(40), 40), // keywords, for the search and the quick filters
  for: list(person, 60), // who it suits best: ids, never names
  guests: list(person, 60), // of a stay: who sleeps there
  veg: oneOf("great", "ok", "limited", "no"), // how good it is for vegetarians
  vegDish: text(300), // what to order as a vegetarian
  rating: number(0, 5), // stars
  ratingCount: integer(0, 1e9), // from how many ratings
  ratingSrc: text(60), // whose ratings
  crowd: oneOf("quiet", "moderate", "busy", "packed"), // how full it gets
  crowdTimes: text(300), // when it is full and when not
  stayType: text(30), // of a stay: a word of STAY_TYPES; the app shows another word as it is
  from: date, // of a stay: check-in
  to: date, // of a stay: check-out
  img: { type: "asset" }, // the main photo
  imgs: list({ type: "asset" }, 6), // more photos
  credits: { type: "credits", max: 20 }, // who made each photo: {<photo id>: {author, license, source}}
  links: { type: "links", max: 20 }, // more pages about it: [{url, title, kind}]
  reels: list(text(60), 20), // replaced by links, still read
  open: { type: "open" }, // opening hours to calculate with: {mon…sun, except}
  day: date, // the day it is planned for
  time: { type: "time" }, // the time it is planned for
  bookedAt: integer(0, 1e14), // when it was booked (ms)
  bookRef: text(100), // the booking's reference
  order: number(-1e15, 1e15), // when it was added (ms): decides which stay comes first when nothing else does
  srcLang: { type: "lang" }, // the language its texts are written in; without it: English
  extra: { type: "extra" }, // values of the trip's own fields (trip/config.fields)
  tr: { type: "tr" }, // translations: {<lang>: {<field>: text}}
};
/** Fields older versions wrote. Refused on new writes, dropped when an old version is restored or imported. */
export const REMOVED_FIELDS = ["id", "_check", "fav", "sugg", "approx"];
/** Set by the store, whatever a caller sends. */
const SERVER_FIELDS = ["updatedAt", "updatedBy", "createdAt", "createdBy"];
/** The fields of a place that can be translated ("text" is the trip info's). */
export const PLACE_TR_FIELDS = TR_FIELDS.filter((f) => f !== "text");
/** "claude" is what assistants were called before. */
export const byAssistant = (p) => p?.by === "assistant" || p?.by === "claude";

/* ---------- value checks: a message ("text, up to 40 characters") or null. strict: also lengths and ranges ---------- */
const isText = (value, max, strict) => typeof value === "string" && (!strict || value.length <= max);
const isWebAddress = (value) => typeof value === "string" && /^https?:\/\/\S+$/i.test(value);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const PHOTO_ID = /^[0-9a-f]{32}$/;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
/** The opening times of one day: [["09:00", "12:00"], …]. */
const isOpenTimes = (value) =>
  Array.isArray(value) &&
  value.length <= 6 &&
  value.every((range) => Array.isArray(range) && range.length === 2 && TIME.test(range[0]) && END_TIME.test(range[1]));
/** The texts in the items of sources and links, and in each credit, with their limits. */
const TEXTS = {
  sources: { title: 300, url: 2000 },
  links: { url: 2000, title: 200, kind: 30 },
  credits: { author: 300, license: 100, source: 2000 },
};
/** Whether an item of sources, links or credits holds only the texts it may. */
const hasOnlyTexts = (item, type, strict) =>
  isObject(item) &&
  Object.entries(item).every(([key, value]) =>
    Object.hasOwn(TEXTS[type], key) ? isText(value, TEXTS[type][key], strict) : !strict,
  );

/** Special opening times: {"YYYY-MM-DD": times}. */
const isExceptions = (value, strict) =>
  isObject(value) &&
  (!strict || Object.keys(value).length <= 60) &&
  Object.entries(value).every(([day, times]) => isDate(day) && isOpenTimes(times));
const isOpeningHours = (value, strict) =>
  isObject(value) &&
  Object.entries(value).every(([key, times]) =>
    DAYS.includes(key) ? isOpenTimes(times) : key === "except" && isExceptions(times, strict),
  );
const isCredits = (value, max, strict) =>
  isObject(value) &&
  (!strict || Object.keys(value).length <= max) &&
  Object.entries(value).every(([photo, credit]) => PHOTO_ID.test(photo) && hasOnlyTexts(credit, "credits", strict));

/** A value against its rule: what it should be, or null when it is right. */
function checkValue(rule, value, strict) {
  const { type, max, min } = rule;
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
      return typeof value === "string" && (!strict || rule.values.includes(value))
        ? null
        : `one of ${rule.values.join(", ")}`;
    case "date":
      return isDate(value) ? null : "a date, YYYY-MM-DD";
    case "time":
      return typeof value === "string" && TIME.test(value) ? null : 'a time, "HH:MM"';
    case "lang":
      return isLangCode(value) ? null : "a language code";
    case "asset":
      return value === "" || (typeof value === "string" && ASSET.test(value))
        ? null
        : '"asset:<id>" (upload the photo first)';
    case "list":
      if (!Array.isArray(value) || (strict && value.length > max)) return `a list, up to ${max}`;
      return value.every((item) => !checkValue(rule.of, item, strict) && item !== "")
        ? null
        : `a list of: ${checkValue(rule.of, null, true)}`;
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

/** The entries of an object that pass a test. @returns {Record<string, any>} */
const pick = (object, test) => Object.fromEntries(Object.entries(object).filter(([key, value]) => test(key, value)));

/** For a restore: the parts of a list or object that are right, so that one bad item doesn't lose the others. */
function salvage(rule, value) {
  const { type } = rule;
  const textsOf = (item) => pick(item, (key, text) => Object.hasOwn(TEXTS[type], key) && typeof text === "string");
  if (type === "list" && Array.isArray(value))
    return value.filter((item) => item !== "" && !checkValue(rule.of, item, false));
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

/** tr: {<lang>: {<field>: text}}. Returns {value} (cleaned) or {message}. In a patch, null removes. */
function cleanTr(tr, fields, strict, patch) {
  if (!isObject(tr)) return { message: "{<language>: {<field>: text}}" };
  const out = {};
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
      if (isTranslated && (text === null ? patch : isText(text, max, strict))) (out[lang] ||= {})[field] = text;
      else if (strict && text !== null)
        return {
          message: `${lang}.${field}: ${isTranslated ? `text, up to ${max} characters` : "not a translated field"}`,
        };
    }
  }
  return { value: out };
}

/** extra: {<field key>: value}; fields: the trip's (omit to check only the shape). Returns like cleanTr. */
function cleanExtra(extra, fields, strict, patch) {
  if (strict) {
    const message = checkExtra(extra, fields);
    if (message) return { message: message.replace(/^extra[.:]? ?/, "") };
  } else if (!isObject(extra)) return { message: "{<field key>: value}" };
  return { value: pick(extra, (key, value) => (value === null ? patch : !checkExtra({ [key]: value }))) };
}

/** $add or $remove in a patch of a place: what is wrong with it, or null. */
function checkListChange(op, change, body) {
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
function cleanPlaceField(field, value, { strict, patch, context }) {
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
function cleanPlace(body, mode, context) {
  const strict = mode !== "restore";
  const patch = mode === "patch";
  /** @type {Record<string, any>} */
  const out = {};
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
export const placeContext = (config) => ({ cats: Object.keys(tripCategories(config)), fields: tripFields(config) });

/* ---------- the other documents ---------- */
const DOC_KEYS = {
  brief: ["name", "text", "tr"],
  marks: ["want"],
  meet: ["name", "by", "lat", "lng", "at", "until", "note"],
  i18n: ["name", "strings"],
};
const DOC_RULES = {
  name: text(100),
  text: text(BRIEF_MAX),
  want: { type: "true" },
  by: text(100),
  lat: LAT,
  lng: LNG,
  at: integer(0, 1e14),
  until: integer(0, 1e14),
  note: text(LIMITS.note),
};
const REQUIRED = { marks: ["want"], meet: ["lat", "lng", "until"], i18n: ["name"] };

/** The interface's texts in a language, {English text: translation}: like cleanTr. */
function cleanStrings(strings, strict) {
  const isRight = ([english, translation]) => (!strict || english.length <= 400) && isText(translation, 600, strict);
  if (!isObject(strings)) return { message: "{English text: translation}" };
  if (strict && !Object.entries(strings).every(isRight)) return { message: "{English text: translation}" };
  return { value: Object.fromEntries(Object.entries(strings).filter(isRight)) };
}

/** One field of a document that is neither a place nor the settings: like cleanPlaceField. */
function cleanOtherField(kind, field, value, { strict, patch }) {
  if (!DOC_KEYS[kind].includes(field)) return { message: `unknown field "${field}"` };
  if (value === null) return patch ? { value: null } : {};
  if (field === "tr" || field === "strings") {
    const cleaned = field === "tr" ? cleanTr(value, ["text"], strict, patch) : cleanStrings(value, strict);
    return cleaned.message ? { message: `${field}: ${cleaned.message}` } : cleaned;
  }
  const message = checkValue(DOC_RULES[field], value, strict);
  return message ? { message: `${field}: ${message}` } : { value };
}

/** The brief, a mark, a pin or a language as sent: like cleanPlace. */
function cleanOther(kind, body, mode) {
  const strict = mode !== "restore";
  const patch = mode === "patch";
  /** @type {Record<string, any>} */
  const out = {};
  for (const [field, value] of Object.entries(body)) {
    if (SERVER_FIELDS.includes(field)) continue;
    const cleaned = cleanOtherField(kind, field, value, { strict, patch });
    if (cleaned.message && strict) return fail("invalid_field", cleaned.message);
    if ("value" in cleaned) out[field] = cleaned.value;
  }
  const required = mode === "create" || mode === "set" ? REQUIRED[kind] || [] : [];
  if (required.some((field) => out[field] === undefined))
    return fail("invalid_field", `required: ${required.join(", ")}`);
  return { body: out };
}

/** "name" and "tr" on the settings are leftovers of older versions: ignored. A restore drops settings that are wrong. */
function cleanConfig(body, mode) {
  const restore = mode === "restore";
  const out = pick(
    body,
    (key, value) =>
      ![...SERVER_FIELDS, "name", "tr"].includes(key) &&
      (value !== null || mode === "patch") &&
      (!restore || (CONFIG_KEYS.includes(key) && !checkTripConfig({ [key]: value }))),
  );
  const message = restore ? null : checkTripConfig(out);
  return message ? fail("invalid_config", message) : { body: out };
}

/** Whether col/id names a document at all. */
export function validId(col, id) {
  if (typeof id !== "string") return false;
  if (col === "trip") return TRIP_DOCS.includes(id);
  if (col === "places") return DOC_ID.test(id);
  if (col === "marks") return !!parseMarkId(id);
  if (col === "meet") return PERSON_ID.test(id);
  return col === "i18n" && isLangCode(id) && id !== "en";
}

/** A text cut in the middle of an emoji holds half a character, and an address made from it throws: "\ufffd" instead. */
export const wholeText = (s) => s.replace(/\p{Surrogate}/gu, "\ufffd");
/** The same for every text (and key) in a document. */
function wholeTexts(value) {
  if (typeof value === "string") return wholeText(value);
  if (Array.isArray(value)) return value.map(wholeTexts);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [wholeText(key), wholeTexts(inner)]));
}
const HALF_CHARACTER = /\\ud[89a-f]/; // JSON.stringify writes half a character as "\ud83d", and whole ones as they are

/**
 * Check and clean what a write sends, before it is applied. mode: "create" | "set" | "patch" | "delete" | "restore".
 * Returns {body} (what to apply) or {error, status, message}. ctx: placeContext(config) for places.
 */
export function checkWrite(col, id, mode, body, ctx = {}) {
  if (!validId(col, id)) return fail("bad_path");
  if (mode === "delete")
    return col === "trip" ? fail("invalid_argument", "the trip's settings and brief can't be deleted") : { body: null };
  if (!isObject(body)) return fail("invalid_argument", "send an object");
  if (HALF_CHARACTER.test(JSON.stringify(body))) body = wholeTexts(body);
  if (col === "places") return cleanPlace(body, mode, ctx);
  if (col === "trip" && id === "config") return cleanConfig(body, mode);
  const cleaned = cleanOther(col === "trip" ? "brief" : col, body, mode);
  if (col === "i18n" && mode === "restore" && cleaned.body && !cleaned.body.name) cleaned.body.name = id; // old ones may lack it
  return cleaned;
}

/**
 * Check the whole document as it will be stored (a patch sends only part of it). patch: the cleaned patch, if it was one.
 * Returns null or {error, status, message}. A mark, pin or language always has its required fields, however it is written.
 * A restore of a place, the settings or the brief is only checked for size; a delete has nothing to check.
 */
export function checkDoc(col, id, doc, { mode = "set", patch = null } = {}) {
  if (mode === "delete") return null;
  if (JSON.stringify(doc).length > LIMITS.docChars) return fail("too_large");
  if (REQUIRED[col]?.some((field) => doc[field] == null))
    return fail("invalid_field", `required: ${REQUIRED[col].join(", ")}`);
  if (mode === "restore") return null;
  if (col === "places") {
    if (typeof doc.from === "string" && typeof doc.to === "string" && doc.to < doc.from)
      return fail("invalid_field", "to (check-out) is before from (check-in)");
    for (const field of Object.keys(patch?.$add || {}))
      if ((doc[field]?.length || 0) > PLACE_FIELDS[field].max)
        return fail("invalid_field", `${field}: a list, up to ${PLACE_FIELDS[field].max}`);
  }
  if (col === "trip" && id === "config") {
    const message = checkTripConfigWhole(doc);
    if (message) return fail("invalid_config", message);
  }
  return null;
}

/* ---------- two people changing the same text ---------- */
/** Fields where a lost change hurts: a write that names the version it started from (x-base-version) is refused when
 *  someone else changed them since. "*" is any field. */
export const GUARDED = { "trip/config": ["*"], "trip/brief": ["text"], places: ["notes"] };
/**
 * Would this write undo someone's change to a guarded field? Only fields it touches count, so marking a place done never
 * blocks an edit of its notes. w: {mode, body (cleaned), base: the document as it was at the version the writer started
 * from (null: not known any more), current}. Ask only when the write brings a base version other than the current one.
 */
export function conflicts(col, id, { mode, body, base, current }) {
  const guarded = GUARDED[col === "trip" ? `trip/${id}` : col] || [];
  const replaces = mode === "set"; // the whole document, so every field is touched
  if (!guarded.length || !body || !(replaces || mode === "patch")) return false;
  const candidates = guarded[0] === "*" ? Object.keys({ ...body, ...(replaces ? current : {}) }) : guarded;
  const touched = candidates.filter((f) => !SERVER_FIELDS.includes(f) && (replaces || touches(body, f)));
  if (touched.length && !base) return true;
  const translationDiffers = (field) =>
    Object.keys(body.tr || {}).some((lang) => differs(base.tr?.[lang]?.[field], current?.tr?.[lang]?.[field]));
  return touched.some((field) => differs(base[field], current?.[field]) || translationDiffers(field));
}

/* ---------- who may write what ---------- */
/** What a member may send for a place: whether it is done, and notes on it (and their translations). Nothing else.
 *  langs: the trip's languages (null: not checked). */
function isMembersPatch(body, langs) {
  const isNotesTranslation = (tr) =>
    isObject(tr) &&
    Object.entries(tr).every(
      ([lang, texts]) =>
        isObject(texts) && (!langs || langs.includes(lang)) && Object.keys(texts).every((field) => field === "notes"),
    );
  return Object.entries(body).every(
    ([field, value]) => field === "done" || field === "notes" || (field === "tr" && isNotesTranslation(value)),
  );
}

/**
 * May this actor make this write? Returns null or {error, status}.
 * w: {col, id, mode, body (cleaned), deleted: the document is deleted now (pass it for every mode),
 * allow: the trip's config.assistant, what its owner lets an assistant do; langs: the trip's languages (null: not checked),
 * the only ones a member may write notes in}.
 */
export function canWrite(actor, { col, id, mode, body = null, deleted = false, allow = null, langs = null }) {
  const role = actor?.role;
  const readOnly = fail("read_only");
  const ownerOnly = fail("owner_only");
  if (!ROLES.includes(role) || role === "viewer") return readOnly;
  if (col === "marks" || col === "meet") {
    const whose = col === "meet" ? id : parseMarkId(id)?.personId;
    const isOwn = whose && whose === actor.id && role !== "assistant";
    return isOwn || (role === "owner" && mode === "delete") ? null : readOnly;
  }
  if (role === "owner") return null;
  // create, set and restore would bring a deleted document back; a patch of a deleted place is the store's 404
  const deleting = mode === "delete" || (deleted && !(col === "places" && mode === "patch"));
  const isContent = col === "places" || (col === "trip" && id === "brief");
  if (role === "assistant") {
    if (body && !isContent && "assistant" in body) return ownerOnly; // never its own permissions
    if (deleting && allow?.delete !== true)
      return fail("owner_only", "the owner can let assistants delete, in the trip's settings");
    if (isContent || allow?.settings === true) return null;
    return fail("owner_only", "the owner can let assistants change settings, in the trip's settings");
  }
  if (role === "member")
    return col === "places" && mode === "patch" && body && isMembersPatch(body, langs) ? null : readOnly;
  return isContent && !deleting ? null : ownerOnly; // editor
}

/** The live message for a successful write (the route broadcasts it). result: what write() returned. */
export const docMessage = (actor, col, id, result, now) => ({
  type: "doc",
  col,
  id,
  seq: result.seq,
  version: result.version,
  deleted: !result.data,
  data: result.data,
  by: actor.name,
  byId: actor.id,
  at: now,
  action: result.action,
});

/* ---------- JSON schema (the connector's tool inputs) ---------- */
function schemaOf(rule) {
  const { type, max, min } = rule;
  if (type === "string") return { type, maxLength: max };
  if (type === "boolean") return { type };
  if (type === "number" || type === "integer") return { type, minimum: min, maximum: max };
  if (type === "enum") return { type: "string", enum: rule.values };
  if (type === "list") return { type: "array", maxItems: max, items: schemaOf(rule.of) };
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
export function placeJsonSchema(cats = Object.keys(CATEGORIES)) {
  const properties = Object.fromEntries(Object.entries(PLACE_FIELDS).map(([k, r]) => [k, schemaOf(r)]));
  properties.cat = { type: "string", enum: cats };
  properties.stayType = { ...properties.stayType, description: STAY_TYPES.join(", ") };
  return { type: "object", properties, additionalProperties: false };
}
