// Types for lib/check-doc.js.
import type { PlaceContext } from "./place-fields.js";
import type { Doc, Failure, Mode } from "./schema.js";

/**
 * Check and clean what a write sends, before it is applied. mode: "create" | "set" | "patch" | "delete" | "restore".
 * Returns {body} (what to apply) or {error, status, message}. ctx: placeContext(config) for places.
 */
export function checkWrite(
  col: string,
  id: string,
  mode: Mode,
  body: unknown,
  ctx?: PlaceContext,
): { body: Doc | null; error?: undefined } | Failure;
/** Check the whole document as it will be stored (a patch sends only part of it). patch: the cleaned patch, if it was one. */
export function checkDoc(col: string, id: string, doc: Doc, opts?: { mode?: Mode; patch?: Doc | null }): Failure | null;
/** Fields where a lost change hurts: a write that names the version it started from (x-base-version) is refused when someone else changed them since. "*" is any field. */
export const GUARDED: Record<string, string[]>;
/** Would this write undo someone's change to a guarded field? Only fields it touches count, so marking a place done never blocks an edit of its notes. w: {mode, body (cleaned), base: the document as it was at the version the writer started from (null: not known any more), current}. */
export function conflicts(
  col: string,
  id: string,
  w: { mode: Mode; body: Doc | null; base: Doc | null; current: Doc | null },
): boolean;
/** A text cut in the middle of an emoji holds half a character, and an address made from it throws: "\ufffd" instead. */
export function wholeText(s: string): string;
/** One text of the interface: characters in English, and in a translation. */
export const UI_TEXT: { english: number; translation: number };
