// How a PATCH changes a document, written once: the store applies it on the server, the app applies the same to its own
// copy while the change waits to be sent. Only touched fields are sent:
//   { name: "New" }                          set a field;   { note: null }        remove it
//   { $add: { tags: ["a"] }, $remove: { tags: ["b"] } }     add to / take from a list (two people's edits both land)
//   { extra: { km: 12, level: null } }       the trip's own fields, per key;  extra: null removes them all
//   { assistant: { delete: false } }         what assistants may do (trip/config), per key: two owners' choices both land
//   { tr: { ru: { about: "…", tips: null } } }              translations, per language and field (null removes)
import type { Doc } from "./types.ts";
import { TR_FIELDS, isLangCode } from "./languages.ts";
import { differs, isObject } from "./util.ts";

export type ListField = "tags" | "for" | "guests" | "imgs" | "links" | "reels";
/** A change that holds only the fields that were touched; null removes one. $add and $remove change single items of
 *  a list, so that two people who change the same list both win. More: docs/CONTRACTS.md, "What a patch can say". */
export type Patch = Record<string, unknown> & {
  $add?: Partial<Record<ListField, unknown[]>>;
  $remove?: Partial<Record<ListField, unknown[]>>;
  extra?: Record<string, string | number | boolean | null> | null;
  assistant?: { delete?: boolean; settings?: boolean } | null;
  tr?: Record<string, Record<string, string | null> | null> | null;
};

/** The lists $add and $remove work on. Items are compared as they are, links by their url. */
export const LIST_OPS: string[] = ["tags", "for", "guests", "imgs", "links", "reels"];
const itemKey = (field: string, item: any) => (field === "links" && typeof item !== "string" ? item?.url : item);
/** Fields that have translations. */
const TRANSLATED = new Set(TR_FIELDS as readonly string[]);
/** Changed below in a way of their own, not just set. */
const MERGED = ["$add", "$remove", "tr", "extra"];

/** Whether the patch changes this field, directly, through a list change or in a translation of it. */
export const touches = (patch: Patch, field: string): boolean =>
  Object.hasOwn(patch, field) ||
  Object.hasOwn(patch.$add || {}, field) ||
  Object.hasOwn(patch.$remove || {}, field) ||
  Object.values(isObject(patch.tr) ? patch.tr : {}).some((texts) => isObject(texts) && Object.hasOwn(texts, field));

/** prev with patch applied (a new object; neither argument is changed). Within one patch: fields, then $remove, then
 *  $add. When the text of a translated field changes, its old translations are dropped (they described the old text)
 *  unless the same patch brings new ones. */
export function applyPatch<T extends Record<string, unknown>>(prev: T | null | undefined, patch: Patch): T {
  const next = { ...(prev || {}) };
  const mergesAssistant = isObject(patch.assistant);
  for (const [field, value] of Object.entries(patch)) {
    if (MERGED.includes(field) || (field === "assistant" && mergesAssistant)) continue;
    if (value === null) delete next[field];
    else next[field] = value;
  }
  for (const [field, items] of Object.entries(patch.$remove || {})) setList(next, field, without(field, next, items));
  for (const [field, items] of Object.entries(patch.$add || {})) setList(next, field, withAdded(field, next, items));
  if (patch.extra !== undefined) mergeExtra(next, patch.extra);
  if (mergesAssistant) next.assistant = { ...(isObject(next.assistant) ? next.assistant : {}), ...patch.assistant };
  const changedTexts = Object.keys(patch).filter((f) => TRANSLATED.has(f) && differs(patch[f], prev?.[f]));
  mergeTranslations(next, patch.tr, changedTexts);
  return next as T;
}

/* Each of these changes `next`, the new document. */

const listOf = (next: Doc, field: string): unknown[] => (Array.isArray(next[field]) ? [...next[field]] : []);
function without(field: string, next: Doc, items: unknown[]) {
  const gone = new Set(items.map((item) => itemKey(field, item)));
  return listOf(next, field).filter((item) => !gone.has(itemKey(field, item)));
}
/** An item already there stays where it is (a link takes the new title). */
function withAdded(field: string, next: Doc, items: unknown[]) {
  const list = listOf(next, field);
  for (const item of items) {
    const at = list.findIndex((other) => itemKey(field, other) === itemKey(field, item));
    if (at < 0) list.push(item);
    else list[at] = item;
  }
  return list;
}
/** An empty list is not kept. */
function setList(next: Doc, field: string, list: unknown[]) {
  if (list.length) next[field] = list;
  else delete next[field];
}

/** The trip's own fields, per key. null removes them all. */
function mergeExtra(next: Doc, change: Patch["extra"]) {
  const extra = change !== null && isObject(next.extra) ? { ...next.extra } : {};
  for (const [key, value] of Object.entries(change || {}))
    if (value === null) delete extra[key];
    else extra[key] = value;
  if (Object.keys(extra).length) next.extra = extra;
  else delete next.extra;
}

/** Translations, per language and field. null removes them all. changedTexts: fields whose text is another one now. */
function mergeTranslations(next: Doc, change: Patch["tr"], changedTexts: string[]) {
  if (change === null) {
    delete next.tr;
    return;
  }
  if (change === undefined && !(changedTexts.length && isObject(next.tr))) return;
  const tr: Record<string, Record<string, string>> = {};
  for (const [lang, texts] of Object.entries(isObject(next.tr) ? next.tr : {}))
    if (isObject(texts))
      tr[lang] = Object.fromEntries(Object.entries(texts).filter(([field]) => !changedTexts.includes(field)));
  for (const [lang, texts] of Object.entries(change || {})) {
    if (!isLangCode(lang)) continue;
    if (texts === null) {
      delete tr[lang];
      continue;
    }
    if (!isObject(texts)) continue;
    tr[lang] = { ...(tr[lang] || {}) };
    for (const [field, text] of Object.entries(texts)) {
      if (!TRANSLATED.has(field)) continue;
      if (text === null || text === "") delete tr[lang][field];
      else if (typeof text === "string") tr[lang][field] = text;
    }
  }
  for (const lang of Object.keys(tr)) if (!Object.keys(tr[lang]).length) delete tr[lang];
  if (Object.keys(tr).length) next.tr = tr;
  else delete next.tr;
}
