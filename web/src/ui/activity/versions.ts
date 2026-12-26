// What a row of the history offers: bring the place back, put that version back, or nothing because it is like that now.
// A row and a document both carry a version number, which goes up by one with every change, also with a deletion and with
// a version that is put back.
import type { Doc } from "../../data/copy";
import type { Entry } from "../../data/sync";

/** What can be done with the version in a row.
 *  bring back: it was deleted, and is still missing. is back: it was deleted, but is there again.
 *  current: it is like this now. restore: any earlier version. */
export type Offer = "bring back" | "is back" | "current" | "restore";
type InHistory = Pick<Entry, "action" | "col" | "doc_id" | "version">;

/** Whether the document is not there now: deleted, or never heard of. (A phone knows every document of its trip.) */
export const isMissing = (now?: Doc) => !now?.data || !!now.deleted;

/** now: the document as the server last told it. Rows from an imported file may have no version: they are never taken for
 *  the current one. */
export function offerOf(entry: InHistory, now?: Doc): Offer {
  if (entry.action === "delete") return isMissing(now) ? "bring back" : "is back";
  return !isMissing(now) && entry.version === now!.version ? "current" : "restore";
}

/** Whether this is the newest change of something, with a version before it to go back to. */
export const isUndoable = (entry: InHistory & Pick<Entry, "changes">, now?: Doc) =>
  offerOf(entry, now) === "current" &&
  (entry.action === "update" || (entry.action === "restore" && !entry.changes?.undeleted)) &&
  Number(entry.version) > 1;

/** The row with this version of the same document, to go back to when a restore is undone. */
export const rowOfVersion = <Row extends InHistory & Pick<Entry, "restorable">>(
  rows: Row[],
  { col, doc_id }: InHistory,
  version: number,
) =>
  rows.find(
    (row) =>
      row.restorable && row.action !== "delete" && row.col === col && row.doc_id === doc_id && row.version === version,
  );
