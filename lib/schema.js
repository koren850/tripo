// The data model of one trip: collections, roles, limits, the tables, and what each document may hold. Used by the
// Worker (every write goes through checkWrite, canWrite, then checkDoc) and by the app. docs/CONTRACTS.md explains it.
// Types: lib/schema.d.ts. Server messages are plain English (the app shows its own, translated, texts by error code).
import { CATEGORIES, CONFIG_KEYS, ICON_NAMES, STAY_TYPES, TR_FIELDS, checkExtra, checkTripConfig, checkTripConfigWhole, isDate, isLangCode, tripCategories, tripFields } from "./shared.js";
import { PRESETS } from "./presets.js";
import { LIST_OPS } from "./merge.js";

export const SCHEMA_VERSION = 1;
export const COLLECTIONS = ["trip", "places", "marks", "meet", "i18n"];
export const TRIP_DOCS = ["config", "brief"];
export const ROLES = ["owner", "editor", "member", "viewer", "assistant"];
/** A trip's state (meta.status). archived: everything reads, nothing writes. deleted: every trip route answers 410. */
export const STATUSES = ["active", "archived", "deleted"];
/** Icon and template names, taken from where they are defined (the connector's tool schemas use these). */
export const ICONS = ICON_NAMES;
export const TEMPLATES = Object.keys(PRESETS);

export const LIMITS = {
  tripBytes: 250 * 1024 * 1024,   // photos, history and documents together (507 quota)
  docBytes: 200_000,              // one document as JSON (413)
  requestBytes: 250_000,          // one doc request body (413)
  photoBytes: 1_800_000, thumbBytes: 200_000,
  opDays: 30,                     // how long a repeated x-op-id returns the stored result
  devices: { min: 1, max: 5, default: 3 },
  idleDays: 0,                    // a trip without config.idleDays: devices are never signed out for being idle
  note: 80,                       // the note on a meet pin
};
export const CODE = { length: 8, ttlMs: 10 * 60_000, alphabet: "23456789ABCDEFGHJKLMNPQRSTUVWXYZ" };

/** Error code → HTTP status. The body is {error, message?, current?}. */
export const ERRORS = {
  invalid_field: 400, invalid_config: 400, invalid_argument: 400, bad_path: 400, unauthorized: 401, read_only: 403, owner_only: 403, bad_origin: 403,
  forbidden: 403, not_found: 404, exists: 409, conflict: 409, trip_deleted: 410, too_large: 413, rate_limited: 429, quota: 507,
};
/** An error result, as write() returns it and routes send it. */
export const fail = (error, message, more) => ({ error, status: ERRORS[error] || 400, ...(message ? { message } : {}), ...more });

/* ---------- ids, tokens, cookies ---------- */
export const TRIP_ID = /^[a-z0-9]{6,24}$/;
export const PERSON_ID = /^[A-Za-z0-9_-]{1,64}$/; // no dots: a mark's id is <placeId>.<personId>
export const DOC_ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
export const BLOB_ID = /^[0-9a-f]{32}(-s)?$/;
const ASSET = /^asset:[0-9a-f]{32}$/;
const SECRET = /^[A-Za-z0-9_-]{16,100}$/;
/** "<tripId>~<secret>" (join links, session cookies, person tokens) → {tripId, secret}, or null. */
export function parseToken(token) {
  const [tripId, secret, more] = typeof token === "string" ? token.split("~") : [];
  return more === undefined && TRIP_ID.test(tripId || "") && SECRET.test(secret || "") ? { tripId, secret } : null;
}
export const cookieName = (tripId) => `__Host-tm_${tripId}`;
export const HOST_COOKIE = "__Host-tm_host";
export const markId = (placeId, personId) => `${placeId}.${personId}`;
export function parseMarkId(id) {
  const at = String(id).lastIndexOf("."), placeId = String(id).slice(0, at), personId = String(id).slice(at + 1);
  return at > 0 && DOC_ID.test(placeId) && PERSON_ID.test(personId) ? { placeId, personId } : null;
}

/* ---------- tables of one Trip object (migration 1) ---------- */
export const TABLES_SQL = [
  "CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)", // schema_version, epoch, status, seq, bytes
  "CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (col, id))",
  "CREATE INDEX IF NOT EXISTS docs_seq ON docs (seq)",
  "CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who_id TEXT, who TEXT NOT NULL, action TEXT NOT NULL, col TEXT NOT NULL, doc_id TEXT NOT NULL, name TEXT, changes TEXT NOT NULL DEFAULT '{}', version INTEGER, data TEXT)",
  "CREATE INDEX IF NOT EXISTS activity_doc ON activity (doc_id, id)",
  "CREATE TABLE IF NOT EXISTS blobs (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, token_hash TEXT UNIQUE, max_devices INTEGER NOT NULL DEFAULT 3, lang TEXT NOT NULL DEFAULT 'en', created_at INTEGER NOT NULL, revoked_at INTEGER)",
  "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, person_id TEXT NOT NULL, device TEXT, created_at INTEGER NOT NULL, last_seen INTEGER, revoked_at INTEGER)",
  "CREATE TABLE IF NOT EXISTS ops (op_id TEXT PRIMARY KEY, at INTEGER NOT NULL, result TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL, expires_at INTEGER, max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0, revoked_at INTEGER)",
];

/* ---------- what a place holds ---------- */
// One rule per field; validation (below) and the JSON schema (placeJsonSchema) both come from this table.
const str = (max) => ({ type: "string", max });
const bool = { type: "boolean" };
const num = (min, max, int) => ({ type: int ? "integer" : "number", min, max });
const one = (...values) => ({ type: "enum", values });
const list = (of, max) => ({ type: "list", of, max });
const date = { type: "date" };
const person = { type: "string", max: 64, pattern: PERSON_ID };
const BRIEF_MAX = 100_000;

export const PLACE_FIELDS = {
  name: str(200), cat: str(40), sub: str(40), short: str(300), address: str(300),
  lat: num(-90, 90), lng: num(-180, 180), gmaps: str(2000),
  about: str(4000), tips: str(6000), hours: str(1000), notes: str(6000), note: str(1000),
  status: one("ok", "check", "closed"), confidence: one("high", "medium", "low"), verified: str(40), sources: { type: "sources", max: 20 },
  must: bool, done: bool, book: bool, booked: bool, bookPri: num(1, 9, true), bookHow: str(1000), bookUrl: str(2000),
  by: str(40), why: str(1000), whyFrom: str(500), tags: list(str(40), 40), for: list(person, 60), guests: list(person, 60),
  veg: one("great", "ok", "limited", "no"), vegDish: str(300),
  rating: num(0, 5), ratingCount: num(0, 1e9, true), ratingSrc: str(60), crowd: one("quiet", "moderate", "busy", "packed"), crowdTimes: str(300),
  stayType: str(30), from: date, to: date,
  img: { type: "asset" }, imgs: list({ type: "asset" }, 6), credits: { type: "credits", max: 20 },
  links: { type: "links", max: 20 }, reels: list(str(60), 20), // reels: replaced by links, still read
  open: { type: "open" }, day: date, time: { type: "time" }, bookedAt: num(0, 1e14, true), bookRef: str(100),
  order: num(-1e15, 1e15), srcLang: { type: "lang" }, extra: { type: "extra" }, tr: { type: "tr" },
};
/** Fields older versions wrote. Refused on new writes, dropped when an old version is restored or imported. */
export const REMOVED_FIELDS = ["id", "_check", "fav", "sugg", "approx"];
/** Set by the store, whatever a caller sends. */
const SERVER_FIELDS = ["updatedAt", "updatedBy", "createdAt", "createdBy"];
export const PLACE_TR_FIELDS = TR_FIELDS.filter((f) => f !== "text");
/** "claude" is what assistants were called before. */
export const byAssistant = (p) => p?.by === "assistant" || p?.by === "claude";

/* ---------- value checks: a message ("text, up to 40 characters") or null. strict: also lengths and ranges ---------- */
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const isStr = (v, max, strict) => typeof v === "string" && (!strict || v.length <= max);
const http = (u) => typeof u === "string" && /^https?:\/\/\S+$/i.test(u);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const ranges = (v) => Array.isArray(v) && v.length <= 6 && v.every((r) => Array.isArray(r) && r.length === 2 && TIME.test(r[0]) && END_TIME.test(r[1]));
const onlyTexts = (o, keys, strict) => plain(o) && Object.entries(o).every(([k, v]) => Object.hasOwn(keys, k) ? isStr(v, keys[k], strict) : !strict);

function check(rule, v, strict) {
  const { type, max, min } = rule;
  switch (type) {
    case "string": return isStr(v, max, strict) && (!rule.pattern || rule.pattern.test(v)) ? null : rule.pattern ? "a person's id" : `text, up to ${max} characters`;
    case "boolean": return typeof v === "boolean" ? null : "true or false";
    case "number": case "integer":
      return Number.isFinite(v) && (type === "number" || Number.isInteger(v)) && (!strict || (v >= min && v <= max)) ? null : `a ${type === "integer" ? "whole " : ""}number, ${min}…${max}`;
    case "enum": return typeof v === "string" && (!strict || rule.values.includes(v)) ? null : `one of ${rule.values.join(", ")}`;
    case "date": return isDate(v) ? null : "a date, YYYY-MM-DD";
    case "time": return typeof v === "string" && TIME.test(v) ? null : 'a time, "HH:MM"';
    case "lang": return isLangCode(v) ? null : "a language code";
    case "asset": return v === "" || (typeof v === "string" && ASSET.test(v)) ? null : '"asset:<id>" (upload the photo first)';
    case "list":
      if (!Array.isArray(v) || (strict && v.length > max)) return `a list, up to ${max}`;
      return v.every((x) => !check(rule.of, x, strict) && x !== "") ? null : `a list of: ${check(rule.of, null, true)}`;
    case "sources": return Array.isArray(v) && (!strict || v.length <= max) && v.every((s) => onlyTexts(s, { title: 300, url: 2000 }, strict)) ? null : `a list of {title, url}, up to ${max}`;
    case "links": return Array.isArray(v) && (!strict || v.length <= max) && v.every((l) => onlyTexts(l, { url: 2000, title: 200, kind: 30 }, strict) && http(l.url)) ? null : `a list of {url (http or https), title, kind}, up to ${max}`;
    case "credits": return plain(v) && (!strict || Object.keys(v).length <= max) && Object.entries(v).every(([id, c]) => /^[0-9a-f]{32}$/.test(id) && onlyTexts(c, { author: 300, license: 100, source: 2000 }, strict)) ? null : "{<photo id>: {author, license, source}}";
    case "open": {
      const good = plain(v) && Object.entries(v).every(([k, x]) => DAYS.includes(k) ? ranges(x)
        : k === "except" && plain(x) && (!strict || Object.keys(x).length <= 60) && Object.entries(x).every(([d, r]) => isDate(d) && ranges(r)));
      return good ? null : '{mon…sun: [["09:00", "18:00"]], except: {"YYYY-MM-DD": []}}';
    }
  }
  return "not allowed";
}

/** tr: {<lang>: {<field>: text}}. Returns {value} (cleaned) or {message}. In a patch, null removes. */
function cleanTr(tr, fields, strict, patch) {
  if (!plain(tr)) return { message: "{<language>: {<field>: text}}" };
  const out = {};
  for (const [l, v] of Object.entries(tr)) {
    if (v === null && isLangCode(l)) { if (patch) out[l] = null; continue; }
    if (!isLangCode(l) || !plain(v)) { if (strict) return { message: `${l}: a language code with {<field>: text}` }; continue; }
    for (const [k, x] of Object.entries(v)) {
      const max = k === "text" ? BRIEF_MAX : PLACE_FIELDS[k]?.max;
      if (fields.includes(k) && (x === null ? patch : isStr(x, max, strict))) (out[l] ||= {})[k] = x;
      else if (strict && x !== null) return { message: `${l}.${k}: ${fields.includes(k) ? `text, up to ${max} characters` : "not a translated field"}` };
    }
  }
  return { value: out };
}

/** extra: {<field key>: value}; fields: the trip's (omit to check only the shape). */
function cleanExtra(x, fields, strict, patch) {
  if (strict) {
    const bad = checkExtra(x, fields);
    if (bad) return { message: bad.replace(/^extra[.:]? ?/, "") };
  } else if (!plain(x)) return { message: "{<field key>: value}" };
  return { value: Object.fromEntries(Object.entries(x).filter(([k, v]) => (v === null ? patch : !checkExtra({ [k]: v })))) };
}

/**
 * A place as sent. ctx: {cats, fields} from placeContext(config), both optional.
 * New writes (create, set, patch) are refused when anything is wrong; restore keeps what it can and drops the rest.
 */
function cleanPlace(body, mode, ctx) {
  const strict = mode !== "restore", patch = mode === "patch", out = {}, bad = (m) => fail("invalid_field", m);
  for (const [k, value] of Object.entries(body)) {
    if (SERVER_FIELDS.includes(k)) continue;
    if (patch && (k === "$add" || k === "$remove")) {
      if (!plain(value)) return bad(`${k}: {<list field>: [values]}`);
      for (const [f, values] of Object.entries(value)) {
        if (!LIST_OPS.includes(f)) return bad(`${k}.${f}: not a list (${LIST_OPS.join(", ")})`);
        if (Object.hasOwn(body, f)) return bad(`${f}: send the whole list or ${k}, not both`);
        const rule = PLACE_FIELDS[f];
        // $remove names links by their url
        const message = !Array.isArray(values) ? "a list" : check(f === "links" && k === "$remove" ? list(str(2000), rule.max) : rule, values, true);
        if (message) return bad(`${k}.${f}: ${message}`);
      }
      out[k] = value;
      continue;
    }
    const rule = Object.hasOwn(PLACE_FIELDS, k) ? PLACE_FIELDS[k] : null;
    if (!rule) {
      if (strict) return bad(`unknown field "${k}"`);
      continue;
    }
    // null: a patch removes the field; a new document simply doesn't have it
    if (value === null) { if (patch) { if (k === "name") return bad("name: can't be removed"); out[k] = null; } continue; }
    let v = value;
    if (rule.type === "tr" || rule.type === "extra") {
      const r = rule.type === "tr" ? cleanTr(v, PLACE_TR_FIELDS, strict, patch) : cleanExtra(v, ctx.fields, strict, patch);
      if (r.message) { if (strict) return bad(`${k}: ${r.message}`); continue; }
      v = r.value;
    } else {
      if (!strict && rule.type === "list" && Array.isArray(v)) v = v.filter((x) => x !== "" && !check(rule.of, x, false));
      const message = check(rule, v, strict);
      if (message) { if (strict) return bad(`${k}: ${message}`); continue; }
    }
    if (strict && k === "cat" && ctx.cats && !ctx.cats.includes(v) && v !== "trip") return bad(`cat: one of ${ctx.cats.join(", ")}`);
    out[k] = k === "by" && v === "claude" ? "assistant" : v;
  }
  if ((mode === "create" || mode === "set" || (patch && "name" in out)) && !String(out.name ?? "").trim()) return bad("name: required");
  return { body: out };
}
/** The trip's category keys and own fields, for checking places. */
export const placeContext = (config) => ({ cats: Object.keys(tripCategories(config)), fields: tripFields(config) });

/* ---------- the other documents ---------- */
const DOC_KEYS = {
  brief: ["name", "text", "tr"], marks: ["want"], meet: ["name", "by", "lat", "lng", "at", "until", "note"], i18n: ["name", "strings"],
};
const DOC_RULES = {
  name: str(100), text: str(BRIEF_MAX), want: { type: "boolean" }, by: str(100), lat: num(-90, 90), lng: num(-180, 180),
  at: num(0, 1e14, true), until: num(0, 1e14, true), note: str(LIMITS.note),
};
const REQUIRED = { marks: ["want"], meet: ["lat", "lng", "until"], i18n: ["name"] };

function cleanOther(kind, body, mode) {
  const strict = mode !== "restore", patch = mode === "patch", out = {}, bad = (m) => fail("invalid_field", m);
  for (const [k, v] of Object.entries(body)) {
    if (SERVER_FIELDS.includes(k)) continue;
    if (!DOC_KEYS[kind].includes(k)) { if (strict) return bad(`unknown field "${k}"`); continue; }
    if (v === null) { if (patch) out[k] = null; continue; }
    if (k === "tr") {
      const r = cleanTr(v, ["text"], strict, patch);
      if (r.message) { if (strict) return bad(`tr: ${r.message}`); continue; }
      out.tr = r.value;
    } else if (k === "strings") {
      if (!plain(v) || Object.entries(v).some(([en, x]) => en.length > 400 || !isStr(x, 600, strict))) return bad("strings: {English text: translation}");
      out.strings = v;
    } else {
      const message = check(DOC_RULES[k], v, strict);
      if (message) { if (strict) return bad(`${k}: ${message}`); continue; }
      out[k] = v;
    }
  }
  if ((mode === "create" || mode === "set") && (REQUIRED[kind] || []).some((k) => out[k] === undefined)) return bad(`required: ${REQUIRED[kind].join(", ")}`);
  return { body: out };
}

function cleanConfig(body, mode) {
  const out = Object.fromEntries(Object.entries(body).filter(([k]) => !SERVER_FIELDS.includes(k) && (mode !== "restore" || CONFIG_KEYS.includes(k))));
  const message = checkTripConfig(out);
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

/**
 * Check and clean what a write sends, before it is applied. mode: "create" | "set" | "patch" | "delete" | "restore".
 * Returns {body} (what to apply) or {error, status, message}. ctx: placeContext(config) for places.
 */
export function checkWrite(col, id, mode, body, ctx = {}) {
  if (!validId(col, id)) return fail("bad_path");
  if (mode === "delete") return col === "trip" ? fail("invalid_argument", "the trip's settings and brief can't be deleted") : { body: null };
  if (!plain(body)) return fail("invalid_argument", "send an object");
  if (col === "places") return cleanPlace(body, mode, ctx);
  if (col === "trip" && id === "config") return cleanConfig(body, mode);
  return cleanOther(col === "trip" ? "brief" : col, body, mode);
}

/**
 * Check the whole document as it will be stored (a patch sends only part of it). patch: the cleaned patch, if it was one.
 * Returns null or {error, status, message}. A patch can't leave a mark, pin or language without its required fields.
 * Restores skip everything here except the size; a delete has nothing to check.
 */
export function checkDoc(col, id, doc, { mode = "set", patch = null } = {}) {
  if (mode === "delete") return null;
  if (new TextEncoder().encode(JSON.stringify(doc)).length > LIMITS.docBytes) return fail("too_large");
  if (mode === "restore") return null;
  if (REQUIRED[col]?.some((k) => doc[k] == null)) return fail("invalid_field", `required: ${REQUIRED[col].join(", ")}`);
  if (col === "places") {
    if (typeof doc.from === "string" && typeof doc.to === "string" && doc.to < doc.from) return fail("invalid_field", "to (check-out) is before from (check-in)");
    for (const f of Object.keys(patch?.$add || {}))
      if ((doc[f]?.length || 0) > PLACE_FIELDS[f].max) return fail("invalid_field", `${f}: a list, up to ${PLACE_FIELDS[f].max}`);
  }
  if (col === "trip" && id === "config") {
    const message = checkTripConfigWhole(doc);
    if (message) return fail("invalid_config", message);
  }
  return null;
}

/* ---------- who may write what ---------- */
/** Changes to these need the version the editor started from (x-base-version); "*" is any field. */
export const GUARDED = { "trip/config": ["*"], "trip/brief": ["text"], places: ["notes"] };
export function guardedFields(col, id) { return GUARDED[col === "trip" ? `trip/${id}` : col] || []; }

/**
 * May this actor make this write? Returns null or {error, status}.
 * w: {col, id, mode, body (cleaned), deleted: the document is deleted now (pass it for every mode)}.
 */
export function canWrite(actor, { col, id, mode, body = null, deleted = false }) {
  const role = actor?.role, no = fail("read_only"), owner = fail("owner_only");
  if (!ROLES.includes(role) || role === "viewer") return no;
  if (col === "marks") {
    const own = parseMarkId(id)?.personId === actor.id;
    return (own && role !== "assistant") || (role === "owner" && mode === "delete") ? null : no;
  }
  if (col === "meet") return (id === actor.id && role !== "assistant") || (role === "owner" && mode === "delete") ? null : no;
  if (role === "owner") return null;
  if (role === "assistant") return col === "trip" && id === "config" && body && "assistant" in body ? owner : null;
  if (role === "member") {
    // mark a place done and write notes on it (and their translations), nothing else
    if (col !== "places" || mode !== "patch" || !body) return no;
    const ok = Object.entries(body).every(([k, v]) => k === "done" || k === "notes"
      || (k === "tr" && plain(v) && Object.values(v).every((x) => plain(x) && Object.keys(x).every((f) => f === "notes"))));
    return ok ? null : no;
  }
  // editor: places and the brief; deleting (and undoing a delete) is the owner's
  if (!(col === "places" || (col === "trip" && id === "brief"))) return owner;
  // create, set and restore would bring a deleted one back; a patch of a deleted place is the store's 404
  return mode === "delete" || (deleted && !(col === "places" && mode === "patch")) ? owner : null;
}

/** The live message for a successful write (the route broadcasts it). result: what write() returned. */
export const docMessage = (actor, col, id, result, now) => ({
  type: "doc", col, id, seq: result.seq, version: result.version, deleted: !result.data, data: result.data,
  by: actor.name, byId: actor.id, at: now, action: result.action,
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
    return { type: "array", maxItems: max, items: { type: "object", properties: Object.fromEntries(keys.map((k) => [k, { type: "string" }])), additionalProperties: false, ...(type === "links" ? { required: ["url"] } : {}) } };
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
