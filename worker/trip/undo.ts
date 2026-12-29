// Undo many changes at once: everything one person or assistant changed since some moment, or everything anyone did. It looks
// for the version of each document from before, and puts it back the way "Put it back to how it was" does (store.ts), so it is
// a change of its own, stands in the history, and can be undone in the same way. Synchronous, no I/O besides db.
import {
  type Doc,
  type Actor,
  type Collection,
  type DB,
  type Failure,
  type Written,
  SERVER_FIELDS,
  fail,
} from "../../lib/schema.ts";
import { HOUR_MS } from "../../lib/util.ts";
import { lockedBecause } from "./db.ts";
import { read, restore, write } from "./store.ts";

export type Named = { col: Collection; id: string; name: string };
/** entry: the row of the history that has the version from before; null: there was none, so the document goes. */
export type Step = Named & { what: "changed" | "deleted" | "added"; entry: number | null };
/** who: a person's id, null for everyone. after, to: the rows of the history it is about: those after the first, up to
 *  and with the second. */
type Span = { who: string | null; after: number; to: number };

/** What can be undone this way: not marks, comments and pins, which are each person's own. */
const COLS = "'places', 'trip', 'i18n'";
export const MOST_HOURS = 30 * 24;

/** The rows of the last so many hours. */
export function rowsSince(db: DB, hours: number, now: number) {
  const idOf = (sql: string, ...values: unknown[]) => Number((db.all(sql, ...values)[0] as any)?.id || 0);
  return {
    // (from the newest row back: "at" has no index)
    after: idOf("SELECT id FROM activity WHERE at <= ? ORDER BY id DESC LIMIT 1", now - hours * HOUR_MS),
    to: idOf("SELECT id FROM activity ORDER BY id DESC LIMIT 1"),
  };
}

/**
 * What undoing would do. `stay`: documents that stay as they are, because someone else changed them later, or because
 * the version from before is no longer kept.
 */
export function planUndo(db: DB, { who, after, to }: Span): { steps: Step[]; stay: Named[] } {
  // (rows without a version are of the time before an import: another document with the same id)
  const rows = db.all(
    `SELECT id, who_id, col, doc_id, name, version FROM activity
       WHERE id > ? AND col IN (${COLS}) AND version IS NOT NULL AND action != 'import' ORDER BY id DESC`,
    after,
  ) as any[];
  const isMeant = (row: any) => row.id <= to && (who === null || row.who_id === who);
  /** The rows of each document, the newest first */
  const byDoc: Map<string, any[]> = new Map();
  for (const row of rows) {
    const key = `${row.col}/${row.doc_id}`;
    if (!byDoc.has(key)) byDoc.set(key, []);
    byDoc.get(key)?.push(row);
  }
  const plan: { steps: Step[]; stay: Named[] } = { steps: [], stay: [] };
  for (const ofDoc of byDoc.values()) {
    if (!ofDoc.some(isMeant)) continue;
    const [{ col, doc_id: id, name }] = ofDoc;
    const others = ofDoc.findIndex((row) => !isMeant(row)); // the last change that isn't meant: back to it, no further
    const first = others < 0 ? ofDoc.at(-1) : ofDoc[others - 1];
    const step = first && stepBack(db, { col, id, name }, first);
    if (step === "nothing") continue;
    if (step) plan.steps.push(step);
    // (someone has put it back by hand already: nothing to say about it)
    else if (stepBack(db, { col, id, name }, ofDoc.findLast(isMeant)) !== "nothing") plan.stay.push({ col, id, name });
  }
  return plan;
}
/** How to take a document back to before a row. "nothing": it is like that now. null: that version is gone. */
function stepBack(db: DB, doc: Named, first: { id: number; version: number }): Step | "nothing" | null {
  const { col, id } = doc;
  const now = read(db, col, id)?.data;
  const before = db.all(
    `SELECT id, action, data FROM activity
       WHERE doc_id = ? AND col = ? AND id < ? AND version = ? ORDER BY id DESC LIMIT 1`,
    id,
    col,
    first.id,
    first.version - 1,
  )[0] as any;
  const wasThere = first.version > 1 && before?.action !== "delete";
  if (!wasThere) {
    if (!now) return "nothing";
    return col === "trip" ? null : { ...doc, what: "added", entry: null }; // (the settings and the trip info can't be deleted)
  }
  if (!before?.data) return null;
  if (now && isSame(now, JSON.parse(before.data))) return "nothing";
  return { ...doc, what: now ? "changed" : "deleted", entry: before.id };
}
/** Whether two versions differ only in who saved them when. */
function isSame(a: Doc, b: Doc) {
  const text = (doc: Doc) =>
    JSON.stringify(
      Object.entries(doc)
        .filter(([field]) => !SERVER_FIELDS.includes(field))
        .sort(),
    );
  return text(a) === text(b);
}

/** Thrown inside the transaction, so that nothing is undone when not all of it can be. */
class Refused extends Error {
  failure: Failure;
  constructor(failure: Failure) {
    super(failure.error);
    this.failure = failure;
  }
}
/**
 * Do it, all or nothing. What was changed after the span stays, so asking twice does no harm.
 * @returns after, to: the rows this wrote, to undo it in turn
 */
export function undoMany(
  db: DB,
  { actor, ...span }: Span & { actor: Actor },
): { written: (Written & Named & Pick<Step, "what">)[]; stay: Named[]; after: number; to: number } | Failure {
  const locked = lockedBecause(db);
  if (locked) return fail(locked);
  try {
    return db.tx(() => {
      const { steps, stay } = planUndo(db, span);
      const { to: after } = rowsSince(db, 0, 0);
      const written = steps.map(({ col, id, name, what, entry }) => {
        const done = entry === null ? write(db, { actor, col, id, mode: "delete" }) : restore(db, { actor, entry });
        // (a full trip gives up old versions while this runs: then the one that is needed may just have gone)
        if ("error" in done) throw new Refused(done.error === "not_found" ? fail("quota") : done);
        return { ...done, col, id, name, what };
      });
      return { written, stay, after, to: rowsSince(db, 0, 0).to };
    });
  } catch (e) {
    if (e instanceof Refused) return e.failure;
    throw e;
  }
}
