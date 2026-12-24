// Types for lib/merge.js (used by the app).
export type ListField = "tags" | "for" | "guests" | "imgs" | "links" | "reels";
/** A change that holds only the fields that were touched; null removes one. $add and $remove change single items of a list, so that two
 *  people who change the same list both win. More: docs/CONTRACTS.md, "What a patch can say". */
export type Patch = Record<string, unknown> & {
  $add?: Partial<Record<ListField, unknown[]>>;
  $remove?: Partial<Record<ListField, unknown[]>>;
  extra?: Record<string, string | number | boolean | null> | null;
  assistant?: { delete?: boolean; settings?: boolean } | null;
  tr?: Record<string, Record<string, string | null> | null> | null;
};
/** The lists $add and $remove work on. */
export const LIST_OPS: string[];
/** Whether the patch changes this field, directly, through a list change or in a translation of it.
 *  @param {Record<string, any>} patch @param {string} field */
export function touches(patch: Patch, field: string): boolean;
/** prev with patch applied (a new object; neither argument is changed). Within one patch: fields, then $remove, then $add.
 *  When the text of a translated field changes, its old translations are dropped (they described the old text) unless
 *  the same patch brings new ones. */
export function applyPatch<T extends Record<string, unknown>>(prev: T | null | undefined, patch: Patch): T;
