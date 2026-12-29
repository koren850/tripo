// The tables of a trip, and how older ones are brought up to date. Each object migrates itself, on its first request.
import { type DB, TABLES_SQL } from "../../lib/schema.ts";
import { getMeta, newEpoch, setMeta } from "./db.ts";

/** A migration: its statements. As {sql, worksFrom: n} it also says that the code of version n still works with the
 *  tables as they are after it, because it only adds something that code doesn't look at. Then the Worker can be
 *  rolled back. */
export type Migration = string[] | { sql: string[]; worksFrom: number };
/** Migration n is MIGRATIONS[n - 1]. Add new ones at the end (and raise SCHEMA_VERSION); never edit an old one. */
export const MIGRATIONS: Migration[] = [TABLES_SQL];

/** Whether anything was ever made here. Writes nothing, so asking an unknown trip stores nothing. */
export const hasTables = (db: DB) =>
  db.all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").length > 0;

const OLDEST = "oldest_schema"; // meta: the oldest version of the code that can work with this data
/**
 * Run the migrations this database lacks, all or none. Data of a newer version than the code is left as it is: the code
 * works with it when the migrations that ran said so, and otherwise this throws.
 */
export function runMigrations(db: DB, list: Migration[]) {
  const have = hasTables(db) ? Number(getMeta(db, "schema_version") || 0) : 0;
  if (have > list.length) {
    if (list.length >= Number(getMeta(db, OLDEST) || have)) return;
    throw new Error(`this data is of a newer version (${have}) than the code (${list.length})`);
  }
  if (have === list.length) return;
  db.tx(() => {
    let oldest = 0;
    list.slice(have).forEach((migration, i) => {
      const { sql, worksFrom } = Array.isArray(migration) ? { sql: migration, worksFrom: have + i + 1 } : migration;
      for (const statement of sql) db.run(statement);
      oldest = Math.max(oldest, worksFrom);
    });
    // Before the first of them ran: what was noted then, or without a note only the code of that version.
    const before = have && Number(getMeta(db, OLDEST) || have);
    setMeta(db, OLDEST, Math.max(oldest, before));
    setMeta(db, "schema_version", list.length);
  });
}

/** Make this object ready to use. false: there is no such trip (answer 404); nothing was written. */
export function openTrip(db: DB) {
  if (!hasTables(db)) return false;
  runMigrations(db, MIGRATIONS);
  return true;
}

/** Make an empty trip. Repeating it changes nothing. */
export function createTrip(db: DB) {
  db.tx(() => {
    runMigrations(db, MIGRATIONS);
    if (getMeta(db, "epoch")) return;
    newEpoch(db);
    setMeta(db, "status", "active");
    setMeta(db, "seq", 0);
    setMeta(db, "bytes", 0);
  });
}
