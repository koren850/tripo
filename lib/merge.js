// How a PATCH changes a document, written once: the store applies it on the server, the app applies the same to its own
// copy while the change waits to be sent. Only touched fields are sent:
//   { name: "New" }                          set a field;   { note: null }        remove it
//   { $add: { tags: ["a"] }, $remove: { tags: ["b"] } }     add to / take from a list (two people's edits both land)
//   { extra: { km: 12, level: null } }       the trip's own fields, per key;  extra: null removes them all
//   { assistant: { delete: false } }         what assistants may do (trip/config), per key: two owners' choices both land
//   { tr: { ru: { about: "…", tips: null } } }              translations, per language and field (null removes)
// Types: lib/merge.d.ts.
import { TR_FIELDS, isLangCode } from "./shared.js";

/** The lists $add and $remove work on. Items are compared as they are, links by their url. */
export const LIST_OPS = ["tags", "for", "guests", "imgs", "links", "reels"];
const itemKey = (field, x) => (field === "links" ? (typeof x === "string" ? x : x?.url) : x);

const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const differs = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
const TEXT = new Set(/** @type {readonly string[]} */ (TR_FIELDS));

/** Whether the patch changes this field, directly, through a list change or in a translation of it.
 *  @param {Record<string, any>} patch @param {string} field */
export const touches = (patch, field) =>
  Object.hasOwn(patch, field) ||
  Object.hasOwn(patch.$add || {}, field) ||
  Object.hasOwn(patch.$remove || {}, field) ||
  Object.values(plain(patch.tr) ? patch.tr : {}).some((v) => plain(v) && Object.hasOwn(v, field));

/** prev with patch applied (a new object; neither argument is changed). Within one patch: fields, then $remove, then $add.
 *  When the text of a translated field changes, its old translations are dropped (they described the old text) unless
 *  the same patch brings new ones. */
export function applyPatch(prev, patch) {
  const next = { ...(prev || {}) };
  const stale = Object.keys(patch).filter((k) => TEXT.has(k) && differs(patch[k], prev?.[k]));
  for (const [k, v] of Object.entries(patch)) {
    if (k === "$add" || k === "$remove" || k === "tr" || k === "extra" || (k === "assistant" && plain(v))) continue;
    if (v === null) delete next[k];
    else next[k] = v;
  }
  for (const [op, adding] of /** @type {const} */ ([
    ["$remove", false],
    ["$add", true],
  ])) {
    for (const [field, values] of Object.entries(patch[op] || {})) {
      let list = Array.isArray(next[field]) ? [...next[field]] : [];
      if (!adding) {
        const gone = new Set(values.map((x) => itemKey(field, x)));
        list = list.filter((x) => !gone.has(itemKey(field, x)));
      } else
        for (const x of values) {
          // an item already there stays where it is (a link takes the new title)
          const at = list.findIndex((y) => itemKey(field, y) === itemKey(field, x));
          if (at < 0) list.push(x);
          else list[at] = x;
        }
      if (list.length) next[field] = list;
      else delete next[field];
    }
  }
  if (patch.extra !== undefined) {
    const extra = patch.extra === null ? {} : { ...(plain(next.extra) ? next.extra : {}) };
    for (const [k, v] of Object.entries(patch.extra || {}))
      if (v === null) delete extra[k];
      else extra[k] = v;
    if (Object.keys(extra).length) next.extra = extra;
    else delete next.extra;
  }
  if (plain(patch.assistant)) next.assistant = { ...(plain(next.assistant) ? next.assistant : {}), ...patch.assistant };
  if (patch.tr === null) delete next.tr;
  else if (patch.tr !== undefined || (stale.length && plain(next.tr))) {
    const tr = {};
    for (const [l, v] of Object.entries(plain(next.tr) ? next.tr : {}))
      if (plain(v)) tr[l] = Object.fromEntries(Object.entries(v).filter(([k]) => !stale.includes(k)));
    for (const [l, v] of Object.entries(patch.tr || {})) {
      if (!isLangCode(l)) continue;
      if (v === null) {
        delete tr[l];
        continue;
      }
      if (!plain(v)) continue;
      tr[l] = { ...(tr[l] || {}) };
      for (const [k, x] of Object.entries(v)) {
        if (!TEXT.has(k)) continue;
        if (x === null || x === "") delete tr[l][k];
        else if (typeof x === "string") tr[l][k] = x;
      }
    }
    for (const l of Object.keys(tr)) if (!Object.keys(tr[l]).length) delete tr[l];
    if (Object.keys(tr).length) next.tr = tr;
    else delete next.tr;
  }
  return next;
}
