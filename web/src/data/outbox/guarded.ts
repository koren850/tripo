// Texts that two people may both be changing (GUARDED in lib/schema.ts): a place's notes and the trip's brief. An edit of one
// carries the version it started from, so that the server can tell when someone else has changed it since.
import { touches, type Patch } from "../../../../lib/merge.ts";
import type { Data, Op, Rejected } from "./op";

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
/** An edit without its guarded texts: what nobody disputes when they clash with someone else's. null: it has nothing else. */
export function undisputed(op: Pick<Op, "kind" | "col" | "id" | "body">): Data | null {
  const codes = guards(op);
  const field = guarded(op.col, op.id);
  const without = (texts: Data) => Object.fromEntries(Object.entries(texts).filter(([key]) => key !== field));
  const { tr, ...rest } = without(op.body || {});
  const others = Object.entries((tr as Tr) || {})
    .map(([code, texts]) => [code, texts && codes.includes(code) ? without(texts) : texts] as const)
    .filter(([, texts]) => !texts || Object.keys(texts).length);
  const body = others.length ? { ...rest, tr: Object.fromEntries(others) } : rest;
  return Object.keys(body).length ? body : null;
}
/** Of an edit only its guarded texts: what clashes. */
export function disputed(op: Pick<Op, "kind" | "col" | "id" | "body">): Data {
  const field = guarded(op.col, op.id);
  const tr = Object.fromEntries(
    guards(op)
      .filter(Boolean)
      .map((code) => [code, { [field]: (op.body!.tr as Tr)![code]![field] }]),
  );
  return {
    ...(Object.hasOwn(op.body || {}, field) ? { [field]: op.body![field] } : {}),
    ...(Object.keys(tr).length ? { tr } : {}),
  };
}
/** After a conflict: the edit with both texts, theirs first. What both begin with stands there once. null: there is nothing
 *  to keep of one of them, or the two are longer than `most`. */
export function keepBoth(op: Pick<Rejected, "kind" | "col" | "id" | "body" | "theirs">, most: number): Data | null {
  const field = guarded(op.col, op.id);
  const texts: [code: string, text: string][] = [];
  for (const code of guards(op)) {
    const theirs = guardedText(op, op.theirs, code);
    const lines = guardedText(op, op.body, code).split("\n");
    const same = theirs.split("\n");
    const from = lines.findIndex((line, i) => line !== same[i]);
    const mine = from < 0 ? "" : lines.slice(from).join("\n");
    const both = `${theirs}\n${mine}`;
    if (!theirs.trim() || !mine.trim() || both.length > most) return null;
    texts.push([code, both]);
  }
  if (!texts.length) return null;
  const tr = Object.fromEntries(texts.filter(([code]) => code).map(([code, text]) => [code, { [field]: text }]));
  const original = texts.find(([code]) => !code);
  return { ...(original && { [field]: original[1] }), ...(Object.keys(tr).length ? { tr } : {}) };
}
/** Whether two edits are of one document, by one person. */
export const sameDoc = (a: Pick<Op, "col" | "id" | "who">, b: Pick<Op, "col" | "id" | "who">) =>
  a.col === b.col && a.id === b.id && a.who === b.who;
