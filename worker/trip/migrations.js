// The tables of a trip, and how older ones are brought up to date. Each object migrates itself, on its first request.
/** @typedef {import("../../lib/schema.js").DB} DB */
import { TABLES_SQL } from "../../lib/schema.js";
import { getMeta, newEpoch, setMeta } from "./db.js";

/** Migration n is MIGRATIONS[n - 1], a list of statements. Add new ones at the end (and raise SCHEMA_VERSION); never edit an old one. */
export const MIGRATIONS = [TABLES_SQL];

/** Whether anything was ever made here. Writes nothing, so asking an unknown trip stores nothing. @param {DB} db */
export const hasTables = (db) =>
  db.all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").length > 0;

/** Run the migrations this database lacks, all or none. @param {DB} db @param {string[][]} list */
export function runMigrations(db, list) {
  const have = hasTables(db) ? Number(getMeta(db, "schema_version") || 0) : 0;
  if (have > list.length) throw new Error(`this data is of a newer version (${have}) than the code (${list.length})`);
  if (have === list.length) return;
  db.tx(() => {
    for (const statements of list.slice(have)) for (const sql of statements) db.run(sql);
    setMeta(db, "schema_version", list.length);
  });
}

/** Make this object ready to use. false: there is no such trip (answer 404); nothing was written. @param {DB} db */
export function openTrip(db) {
  if (!hasTables(db)) return false;
  runMigrations(db, MIGRATIONS);
  return true;
}

/** Make an empty trip. Repeating it changes nothing. @param {DB} db */
export function createTrip(db) {
  db.tx(() => {
    runMigrations(db, MIGRATIONS);
    if (getMeta(db, "epoch")) return;
    newEpoch(db);
    setMeta(db, "status", "active");
    setMeta(db, "seq", 0);
    setMeta(db, "bytes", 0);
  });
}
