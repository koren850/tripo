// Types for lib/merge.js (used by the app).
export type ListField = "tags" | "for" | "guests" | "imgs" | "links" | "reels";
export type Patch = Record<string, unknown> & {
  $add?: Partial<Record<ListField, unknown[]>>; $remove?: Partial<Record<ListField, unknown[]>>;
  extra?: Record<string, string | number | boolean | null> | null;
  assistant?: { delete?: boolean; settings?: boolean } | null;
  tr?: Record<string, Record<string, string | null> | null> | null;
};
export const LIST_OPS: string[];
export function touches(patch: Patch, field: string): boolean;
export function applyPatch<T extends Record<string, unknown>>(prev: T | null | undefined, patch: Patch): T;
