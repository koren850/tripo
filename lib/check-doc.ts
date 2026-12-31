// What a write may hold, for every kind of document. A write goes through checkWrite (what was sent), then writeRefusal
// (permissions.ts), then checkDoc (the whole document as it will be stored). Places: place-fields.ts; settings:
// trip-config.ts; the rest is here.
import type { AnyDoc, Doc, Failure, Mode } from "./types.ts";
import { validId } from "./ids.ts";
import { LIMITS, fail } from "./limits.ts";
import { touches } from "./merge.ts";
import {
  type Cleaned,
  type FieldSpec,
  type PlaceContext,
  BRIEF_MAX,
  LAT,
  LNG,
  PLACE_FIELDS,
  SERVER_FIELDS,
  checkValue,
  cleanPlace,
  cleanTr,
  integer,
  isText,
  text,
} from "./place-fields.ts";
import { CONFIG_KEYS, OLD_CONFIG_KEYS, checkTripConfig, checkTripConfigWhole } from "./trip-config.ts";
import { differs, isObject, pick } from "./util.ts";

/* ---------- the trip info (brief), marks, comments, pins, languages ---------- */
const DOC_KEYS: Record<string, string[]> = {
  brief: ["name", "text", "tr"],
  marks: ["want"],
  comments: ["text", "at"],
  meet: ["name", "by", "lat", "lng", "at", "until", "note"],
  i18n: ["name", "strings"],
};
const DOC_RULES: Record<string, FieldSpec> = {
  name: text(100),
  text: text(BRIEF_MAX),
  want: { type: "true" },
  comment: text(LIMITS.comment),
  by: text(100),
  lat: LAT,
  lng: LNG,
  at: integer(0, 1e14),
  until: integer(0, 1e14),
  note: text(LIMITS.note),
};
const REQUIRED: Record<string, string[]> = {
  marks: ["want"],
  comments: ["text"],
  meet: ["lat", "lng", "until"],
  i18n: ["name"],
};

/** One text of the interface: characters in English, and in a translation. */
export const UI_TEXT = { english: 400, translation: 600 };
/** The interface's texts in a language, {English text: translation}: like cleanTr. */
function cleanStrings(strings: unknown, strict: boolean): Cleaned {
  const isRight = ([english, translation]: [string, unknown]) =>
    (!strict || english.length <= UI_TEXT.english) && isText(translation, UI_TEXT.translation, strict);
  if (!isObject(strings)) return { message: "{English text: translation}" };
  if (strict && !Object.entries(strings).every(isRight)) return { message: "{English text: translation}" };
  return { value: Object.fromEntries(Object.entries(strings).filter(isRight)) };
}

/** One field of a document that is neither a place nor the settings: like cleanPlaceField. */
function cleanOtherField(
  kind: string,
  field: string,
  value: unknown,
  { strict, patch }: { strict: boolean; patch: boolean },
): Cleaned {
  if (!DOC_KEYS[kind].includes(field)) return { message: `unknown field "${field}"` };
  if (value === null) return patch ? { value: null } : {};
  if (field === "tr" || field === "strings") {
    const cleaned = field === "tr" ? cleanTr(value, ["text"], strict, patch) : cleanStrings(value, strict);
    return cleaned.message ? { message: `${field}: ${cleaned.message}` } : cleaned;
  }
  if (kind === "comments" && field === "text" && typeof value === "string" && !value.trim())
    return { message: "text: something to say" };
  const rule = kind === "comments" && field === "text" ? DOC_RULES.comment : DOC_RULES[field];
  const message = checkValue(rule, value, strict);
  return message ? { message: `${field}: ${message}` } : { value };
}

/** What to store, or why not. */
type Checked = { body: Doc; error?: undefined } | Failure;
/** The brief, a mark, a comment, a pin or a language as sent: like cleanPlace. */
function cleanOther(kind: string, body: Doc, mode: Mode): Checked {
  const strict = mode !== "restore";
  const patch = mode === "patch";
  const out: Record<string, any> = {};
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

/* ---------- the settings ---------- */
/** The settings as sent: like cleanPlace. OLD_CONFIG_KEYS are taken, and left out. A restore also drops what is
 *  wrong. */
function cleanConfig(body: Doc, mode: Mode): Checked {
  const restore = mode === "restore";
  const ignored = [...SERVER_FIELDS, ...OLD_CONFIG_KEYS];
  const out = pick(
    body,
    (key, value) =>
      !ignored.includes(key) &&
      (value !== null || mode === "patch") &&
      (!restore || (CONFIG_KEYS.includes(key) && !checkTripConfig({ [key]: value }))),
  );
  const message = restore ? null : checkTripConfig(out);
  return message ? fail("invalid_config", message) : { body: out };
}

/* ---------- every document ---------- */
/** A text cut in the middle of an emoji holds half a character, and an address made from it throws: "\ufffd"
 *  instead. */
export const wholeText = (s: string): string => s.replace(/\p{Surrogate}/gu, "\ufffd");
/** wholeText() for every text and key in a document. */
function wholeTexts(value: any): any {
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
export function checkWrite(
  col: string,
  id: string,
  mode: Mode,
  body: any,
  ctx: PlaceContext = {},
): { body: Doc | null; error?: undefined } | Failure {
  if (!validId(col, id)) return fail("bad_path");
  if (mode === "delete")
    return col === "trip" ? fail("invalid_argument", "the trip's settings and brief can't be deleted") : { body: null };
  if (!isObject(body)) return fail("invalid_argument", "send an object");
  if (HALF_CHARACTER.test(JSON.stringify(body))) body = wholeTexts(body);
  if (col === "places") return cleanPlace(body, mode, ctx);
  if (col === "trip" && id === "config") return cleanConfig(body, mode);
  const cleaned = cleanOther(col === "trip" ? "brief" : col, body, mode);
  if (col === "i18n" && mode === "restore" && "body" in cleaned) cleaned.body.name ||= id; // old ones may lack it
  return cleaned;
}

/**
 * Check the whole document as it will be stored (a patch sends only part of it). patch: the cleaned patch, if it was
 * one. Returns null or {error, status, message}. A mark, pin or language always has its required fields, however it is
 * written. A restore of a place, the settings or the brief is only checked for size; a delete has nothing to check.
 */
export function checkDoc(
  col: string,
  id: string,
  doc: Doc,
  { mode = "set", patch = null }: { mode?: Mode; patch?: Doc | null } = {},
): Failure | null {
  if (mode === "delete") return null;
  if (JSON.stringify(doc).length > LIMITS.docChars) return fail("too_large");
  if (REQUIRED[col]?.some((field) => doc[field] == null))
    return fail("invalid_field", `required: ${REQUIRED[col].join(", ")}`);
  if (mode === "restore") return null;
  if (col === "places") {
    if (typeof doc.from === "string" && typeof doc.to === "string" && doc.to < doc.from)
      return fail("invalid_field", "to (check-out) is before from (check-in)");
    for (const field of Object.keys(patch?.$add || {}))
      if (((doc[field] as unknown[])?.length || 0) > PLACE_FIELDS[field].max!)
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
export const GUARDED: Record<string, string[]> = { "trip/config": ["*"], "trip/brief": ["text"], places: ["notes"] };
/**
 * Would this write undo someone's change to a guarded field? Only fields it touches count, so marking a place done
 * never blocks an edit of its notes. w: {mode, body (cleaned), base: the document as it was at the version the writer
 * started from (null: not known any more), current}. Ask only when the write brings a base version other than the
 * current one.
 */
export function conflicts(
  col: string,
  id: string,
  { mode, body, base, current }: { mode: Mode; body: AnyDoc | null; base: AnyDoc | null; current: AnyDoc | null },
): boolean {
  const guarded = GUARDED[col === "trip" ? `trip/${id}` : col] || [];
  const replaces = mode === "set"; // the whole document, so every field is touched
  if (!guarded.length || !body || !(replaces || mode === "patch")) return false;
  const candidates = guarded[0] === "*" ? Object.keys({ ...body, ...(replaces ? current : {}) }) : guarded;
  const touched = candidates.filter((f) => !SERVER_FIELDS.includes(f) && (replaces || touches(body, f)));
  if (touched.length && !base) return true;
  const translationDiffers = (field: string) =>
    Object.keys(body.tr || {}).some((lang) => differs(base!.tr?.[lang]?.[field], current?.tr?.[lang]?.[field]));
  return touched.some((field) => differs(base![field], current?.[field]) || translationDiffers(field));
}
