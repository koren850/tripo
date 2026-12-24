// Texts that two people may both be changing (GUARDED in lib/schema.js): a place's notes and the trip's brief. An edit of one
// carries the version it started from, so that the server can tell when someone else has changed it since.
import { touches, type Patch } from "../../../../lib/merge.js";
import type { Data, Op } from "./op";

/** The guarded field of a document; "": it has none. */
function guarded(col: string, id: string) {
  if (col === "places") return "notes";
  return col === "trip" && id === "brief" ? "text" : "";
}
type Tr = Record<string, Data | null> | null | undefined;
/** The guarded texts an edit is checked for: "" is the original, a language code its translation. */
export function guards(op: Pick<Op, "kind" | "col" | "id" | "body">): string[] {
  const field = guarded(op.col, op.id);
  if (!field || op.kind !== "patch" || !op.body || !touches(op.body as Patch, field)) return [];
  const translated = Object.entries((op.body.tr as Tr) || {})
    .filter(([, texts]) => texts && Object.hasOwn(texts, field))
    .map(([code]) => code);
  return Object.hasOwn(op.body, field) ? ["", ...translated] : translated;
}
/** One of these texts in a document. */
export const guardedText = (op: Pick<Op, "col" | "id">, doc: Data | null | undefined, code: string) => {
  const field = guarded(op.col, op.id);
  const text = code ? (doc?.tr as Tr)?.[code]?.[field] : doc?.[field];
  return typeof text === "string" ? text : "";
};
/** Whether an edit writes this text (a new original drops its translations; a new or restored place writes everything). */
export const writes = (op: Op, code: string) =>
  op.kind === "create" || op.kind === "restore" || guards(op).some((x) => x === "" || x === code);
/** Whether two edits are of one document, by one person. */
export const sameDoc = (a: Pick<Op, "col" | "id" | "who">, b: Pick<Op, "col" | "id" | "who">) =>
  a.col === b.col && a.id === b.id && a.who === b.who;
