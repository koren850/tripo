// The database of one Durable Object (a trip or the Registry), as three synchronous methods: db.all, db.run, db.tx.
// doDb wraps the object's own storage; sqliteDb wraps node:sqlite, for tests and scripts. Both refuse what Cloudflare refuses.
import { type DB, type Failure, LIMITS, fail } from "../../lib/schema.ts";

const MAX_PARAMS = 100;
/** Booleans and undefined are bugs: SQLite has neither, and the two databases treat them differently. */
function checkArgs(args: any[]) {
  if (args.length > MAX_PARAMS) throw new Error(`${args.length} bound parameters; at most ${MAX_PARAMS}`);
  const wrong = args.findIndex((value: unknown) => !canBind(value));
  if (wrong >= 0) throw new TypeError(`can't bind ${typeof args[wrong]} (${String(args[wrong])})`);
  return args;
}
const canBind = (value: unknown) =>
  value === null ||
  typeof value === "string" ||
  Number.isFinite(value) ||
  value instanceof ArrayBuffer ||
  ArrayBuffer.isView(value);
/** Work after an await would run outside the transaction, so an async function is refused (and what it did so far
 *  undone). */
const sync =
  <T>(fn: () => T) =>
  () => {
    const result = fn();
    if (typeof (result as any)?.then === "function") throw new TypeError("db.tx: the function must not be async");
    return result;
  };

/** The database of a Durable Object. */
export const doDb = (storage: DurableObjectStorage): DB => ({
  all: (sql, ...args) => storage.sql.exec(sql, ...checkArgs(args)).toArray() as any[],
  run: (sql, ...args) => void storage.sql.exec(sql, ...checkArgs(args)).toArray(),
  tx: (fn) => storage.transactionSync(sync(fn)),
});

/** A database of node:sqlite with the same three functions, for the tests. @param sqlite a DatabaseSync of node:sqlite */
export function sqliteDb(sqlite: any): DB {
  const fromSqlite = (value: unknown) => (value instanceof Uint8Array ? value.slice().buffer : value); // an object's storage gives ArrayBuffers
  const toSqlite = (args: unknown[]) =>
    checkArgs(args).map((arg) => (arg instanceof ArrayBuffer ? new Uint8Array(arg) : arg));
  return {
    all: (sql, ...args) =>
      sqlite
        .prepare(sql)
        .all(...toSqlite(args))
        .map((row: object) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, fromSqlite(v)]))),
    run: (sql, ...args) => void sqlite.prepare(sql).run(...toSqlite(args)),
    tx(fn) {
      sqlite.exec("SAVEPOINT tx");
      try {
        const result = sync(fn)();
        sqlite.exec("RELEASE tx");
        return result;
      } catch (e) {
        sqlite.exec("ROLLBACK TO tx; RELEASE tx");
        throw e;
      }
    },
  };
}

/* ---------- meta: single values, all stored as text. Every key: docs/CONTRACTS.md, "Meta: single values of a trip" ---------- */
/** A value, as text. */
export const getMeta = (db: DB, k: string): string | null =>
  (db.all("SELECT v FROM meta WHERE k = ?", k)[0] as any)?.v ?? null;
/** A value that is JSON, or null. */
export const getJson = (db: DB, k: string): any => JSON.parse(getMeta(db, k) || "null");
/** Set a value. @param v null removes it */
export function setMeta(db: DB, k: string, v: string | number | null) {
  if (v === null) db.run("DELETE FROM meta WHERE k = ?", k);
  else db.run("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", k, String(v));
}
/** A new epoch: every phone drops its copy and pulls again. */
export function newEpoch(db: DB) {
  const epoch = crypto.randomUUID();
  setMeta(db, "epoch", epoch);
  return epoch;
}

/** Why nobody can change the trip now, as an error code, or null when it takes changes. While an import is
 *  unfinished it takes none: an edit would get a history id of the archive. */
export function lockedBecause(db: DB): "trip_deleted" | "read_only" | null {
  const status = getMeta(db, "status");
  if (status === "deleted") return "trip_deleted";
  return status !== "active" || getMeta(db, "importing") ? "read_only" : null;
}

/* ---------- the byte budget: photos, history and documents together ---------- */
const encoder = new TextEncoder();
/** Size as stored (UTF-8), not characters. */
export const byteLength = (text: string | null | undefined) => (text ? encoder.encode(text).length : 0);

class OverBudget extends Error {
  over: number;
  constructor(over: number) {
    super("the trip is full");
    this.over = over;
  }
}
/**
 * Count what a change adds (or frees: negative) against the budget. Call it inside inBudget, in the same transaction as
 * the change. Over the budget it throws, which undoes the change. always: a delete, which is never refused.
 */
export function addBytes(db: DB, added: number, { always = false }: { always?: boolean } = {}) {
  const bytes = Math.max(0, Number(getMeta(db, "bytes") || 0) + added);
  if (added > 0 && !always && bytes > LIMITS.tripBytes) throw new OverBudget(bytes - LIMITS.tripBytes);
  setMeta(db, "bytes", bytes);
}
/**
 * db.tx for changes that call addBytes: what goes over the budget leaves nothing behind. Then old versions in the
 * history make room and fn runs once more; when they can't, the answer is a 507 "quota".
 */
export function inBudget<T>(db: DB, fn: () => T): T | Failure {
  for (let again = false; ; again = true) {
    try {
      return db.tx(fn);
    } catch (e) {
      if (!(e instanceof OverBudget)) throw e;
      if (again || !dropOldVersions(db, e.over)) return fail("quota");
    }
  }
}

const CHUNK = LIMITS.tripBytes / 20; // freed at once, so that a full trip doesn't do this at every edit
const WORTH = 1024 * 1024; // for less, the history is worth more than the room
const LOOK_AGAIN = 10 * 60_000;
const LONG = 500; // characters of a list of changes that is worth taking away too
/** When the history had nothing to give: looking through all of it at every refused edit would cost too much. */
const nothing: WeakMap<DB, number> = new WeakMap();
/**
 * Make a full trip usable again: the oldest versions in the history lose their snapshot (they can't be put back any
 * more; who changed what, and when, stays). All of it or, when that is not enough for `over` bytes, none.
 */
function dropOldVersions(db: DB, over: number): boolean {
  if ((nothing.get(db) || 0) > Date.now()) return false;
  const enough = Math.max(over, WORTH);
  try {
    db.tx(() => {
      let freed = 0;
      for (const keep of LIMITS.versions) {
        freed = dropVersions(db, keep, freed, over + CHUNK);
        if (freed >= enough) return addBytes(db, -freed);
      }
      throw new OverBudget(over); // undoes it
    });
    return true;
  } catch (e) {
    if (!(e instanceof OverBudget)) throw e;
    nothing.set(db, Date.now() + LOOK_AGAIN);
    return false;
  }
}
/** Take the snapshots of every document's versions but its newest `keep`, the oldest first, until so many bytes are
 *  free.
 *  @param freed so far @returns freed now */
function dropVersions(db: DB, keep: number, freed: number, goal: number): number {
  for (let after = 0; freed < goal;) {
    const rows = db.all(
      `SELECT id, LENGTH(CAST(data AS BLOB)) AS data, LENGTH(CAST(changes AS BLOB)) AS changes,
           instr(changes, 'asset:') AS photo
         FROM activity a
         WHERE id > ? AND data IS NOT NULL
           AND (SELECT b.id FROM activity b
                WHERE b.doc_id = a.doc_id AND b.id > a.id AND b.col = a.col AND b.data IS NOT NULL
                ORDER BY b.id LIMIT 1 OFFSET ?) IS NOT NULL
         ORDER BY id LIMIT 100`,
      after,
      keep - 1,
    ) as any[];
    if (!rows.length) break;
    for (const row of rows) {
      const alsoChanges = row.changes > LONG || row.photo > 0; // long lists of people; and a photo it names could never go
      db.run(`UPDATE activity SET data = NULL${alsoChanges ? ", changes = '{}'" : ""} WHERE id = ?`, row.id);
      freed += row.data + (alsoChanges ? row.changes - 2 : 0);
      after = row.id;
      if (freed >= goal) break;
    }
  }
  return freed;
}
/** What `bytes` should be, counted from the tables (an import checks itself with it). */
export const countBytes = (db: DB) =>
  Number(
    (
      db.all(
        `SELECT
           (SELECT COALESCE(SUM(LENGTH(CAST(data AS BLOB))), 0) FROM docs)
         + (SELECT COALESCE(SUM(LENGTH(CAST(changes AS BLOB)) + COALESCE(LENGTH(CAST(data AS BLOB)), 0)), 0)
            FROM activity)
         + (SELECT COALESCE(SUM(size), 0) FROM blobs) AS n`,
      )[0] as any
    ).n,
  );
