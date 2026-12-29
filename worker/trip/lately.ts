// What a trip tells the site's host when they look over all trips at once: its latest history, and who in it has a name.
// Reading only, and only what the host could also see by opening the trip. The Registry asks (worker/host/activity.ts) and
// keeps nothing of it.
import type { DB } from "../../lib/schema.ts";
import { plainLetters } from "../../lib/util.ts";
import { peopleForHost } from "./numbers.ts";

/** Rows older than this moment, or of the same moment with a lower id. */
type Before = { at: number; id: number };
type Line = {
  id: number;
  at: number;
  who_id: string | null;
  who: string;
  action: string;
  col: string;
  doc_id: string;
  name: string;
};

/**
 * The newest rows of the history, with the name the person has now. Without what changed, and without devices: that is
 * in the trip's own history.
 */
export function latelyIn(db: DB, { limit, before, q }: { limit: number; before?: Before; q?: string }): Line[] {
  const where = ["a.action != 'import'"];
  const values: (string | number)[] = [];
  if (before) {
    where.push("(a.at < ? OR (a.at = ? AND a.id < ?))");
    values.push(before.at, before.at, before.id);
  }
  if (q) {
    // instr, not LIKE: Cloudflare allows 50 bytes in a LIKE pattern
    const has = (column: string) => `instr(lower(${column}), lower(?)) > 0`;
    where.push(`(${has("a.name")} OR ${has("COALESCE(p.name, a.who)")})`);
    values.push(q, q);
  }
  return db.all(
    `SELECT a.id, a.at, a.who_id, COALESCE(p.name, a.who) who, a.action, a.col, a.doc_id, a.name
       FROM activity a LEFT JOIN people p ON p.id = a.who_id
       WHERE ${where.join(" AND ")} ORDER BY a.id DESC LIMIT ?`,
    ...values,
    limit,
  ) as any[];
}

/** The people here whose name has every word of this. */
export function peopleCalled(db: DB, q: string) {
  const words = plainLetters(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return peopleForHost(db).filter(({ name }: any) => words.every((word) => plainLetters(name).includes(word)));
}
