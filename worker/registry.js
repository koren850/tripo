// The Registry: one Durable Object for the whole install. It knows the list of trips and their page addresses, the host
// (passkeys, sessions), the "add this phone" codes, the challenges for signing in without an address, and how often
// someone guessed wrong. Its routes are in worker/host/; the methods below are for the trips and the front door.
// The trip's own object is the truth about a trip; name and status here are a copy.
import { DurableObject } from "cloudflare:workers";
import { REGISTRY_SQL, fail, okSlug, suggestSlug } from "../lib/schema.js";
import { handle } from "./host/handle.js";
import { ACCESS_ACTIONS } from "./host/log.js";
import { siteMcp } from "./mcp/site.js";
import { doDb, setMeta } from "./trip/db.js";
import { runMigrations } from "./trip/migrations.js";
import { Rates } from "./trip/rates.js";

/** Migration n is MIGRATIONS[n - 1]. Add new ones at the end; never edit an old one.
 *  @type {import("./trip/migrations.js").Migration[]} */
export const MIGRATIONS = [
  REGISTRY_SQL,
  // The host's page: which devices are signed in, what each trip last said about itself, and which trip a log line is
  // about. The code of version 1 names the columns that it writes, and leaves these empty.
  {
    worksFrom: 1,
    sql: [
      "ALTER TABLE sessions ADD COLUMN device TEXT",
      "ALTER TABLE trips ADD COLUMN numbers TEXT",
      "ALTER TABLE trips ADD COLUMN numbers_at INTEGER",
      "ALTER TABLE log ADD COLUMN trip_id TEXT",
      // The lines so far have only a name. They get the id of the trip that is called so, unless several could be meant.
      `UPDATE log SET trip_id = (
         SELECT iif(count(*) = 1, min(t.id), NULL) FROM trips t
         WHERE t.created_at <= log.at AND (log.detail = t.name OR instr(log.detail, t.name || ': ') = 1))
       WHERE action IN ('trip created', 'trip active', 'trip archived', 'trip deleted', 'trip opened as the host',
         'host joined a trip', 'owner''s invitation made', 'assistant made a trip')`,
    ],
  },
];
/** @typedef {{id: string, slug: string, name: string, status: string, created_at: number, deleted_at: number | null, made_by: string | null}} TripRow made_by: the id of the site's assistant that made it */
const MADE_BY = "made_by:"; // meta: made_by:<trip id> → the id of the assistant of the site that made it
/** The start of a query for TripRows. */
const TRIPS = `SELECT t.id, s.slug, t.name, t.status, t.created_at, t.deleted_at,
    (SELECT v FROM meta WHERE k = '${MADE_BY}' || t.id) AS made_by
  FROM trips t JOIN slugs s ON s.trip_id = t.id AND s.current = 1`;
const LOG_ROWS = 5000; // of the host's log are kept

/** The one object of a site that knows all trips: their addresses, the host and the codes. It holds no
 *  place, note or person of a trip, only what the host's page says about each (name, city, dates, counts) and the host's log. */
export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    /** @type {import("./index.js").Env} */ this.vars = env; // (env itself is protected)
    this.db = doDb(ctx.storage);
    /** How often each of the site's assistants asked. */ this.rates = new Rates();
    runMigrations(this.db, MIGRATIONS);
  }
  /** @param {Request} req */
  fetch(req) {
    const isConnector = /^\/mcp(\/|$)/.test(new URL(req.url).pathname);
    return isConnector ? siteMcp(req, this) : handle(req, this);
  }

  /** Let this finish after the answer. @param {Promise<unknown>} work */
  later(work) {
    this.ctx.waitUntil(work);
  }

  /* ---------- trips and their addresses ---------- */
  /**
   * Every trip, the newest first.
   * @returns {TripRow[]}
   */
  trips() {
    return /** @type {any} */ (this.db.all(`${TRIPS} ORDER BY t.created_at DESC, t.id`));
  }
  /**
   * One trip.
   * @param {string} id
   * @returns {TripRow | null}
   */
  trip(id) {
    return /** @type {any} */ (this.db.all(`${TRIPS} WHERE t.id = ?`, id)[0]) || null;
  }
  /**
   * The current addresses of these trips, by id.
   * @param {string[]} ids
   * @returns {Record<string, string>}
   */
  addresses(ids) {
    const rows = this.db.all(
      `SELECT trip_id, slug FROM slugs WHERE current = 1 AND trip_id IN (${ids.map(() => "?").join(", ")})`,
      ...ids,
    );
    return Object.fromEntries(rows.map((row) => [row.trip_id, row.slug]));
  }
  /**
   * The trip an address leads to, also an old one; `slug` is the current one.
   * @param {string} slug
   * @returns {TripRow | null}
   */
  find(slug) {
    const row = this.db.all(`${TRIPS} WHERE t.id = (SELECT trip_id FROM slugs WHERE slug = ?)`, slug)[0];
    return /** @type {any} */ (row) || null;
  }
  /**
   * Note a trip's new name, and how it looks.
   * @param {string} id @param {string} name @param {Parameters<Registry["setLook"]>[1]} look
   */
  setName(id, name, look) {
    this.db.run("UPDATE trips SET name = ?2 WHERE id = ?1 AND name != ?2", id, name);
    this.setLook(id, look);
  }
  /**
   * Note how a trip looks now: its city, dates, colour, kind and titles. They are kept with its numbers.
   * @param {string} id @param {ReturnType<typeof import("./trip/numbers.js").lookOf>} look
   */
  setLook(id, look) {
    const row = this.db.all("SELECT numbers FROM trips WHERE id = ?", id)[0];
    if (!row) return;
    const numbers = JSON.stringify({ ...JSON.parse(String(row.numbers ?? "{}")), ...look });
    if (numbers !== row.numbers) this.db.run("UPDATE trips SET numbers = ? WHERE id = ?", numbers, id);
  }
  /**
   * Note whether a trip is active, archived or deleted.
   * @param {string} id @param {string} status @param {number | null} deletedAt
   */
  setStatus(id, status, deletedAt) {
    this.db.run("UPDATE trips SET status = ?, deleted_at = ? WHERE id = ?", status, deletedAt, id);
  }
  /**
   * An owner archived the trip, or opened it again. (One that the host deleted meanwhile stays deleted.)
   * @param {string} id @param {"active" | "archived"} status
   */
  ownerSetStatus(id, status) {
    const trip = this.trip(id);
    if (!trip || trip.status === "deleted" || trip.status === status) return;
    this.setStatus(id, status, null);
    this.log(Date.now(), `owner set trip ${status}`, trip.name, id);
  }
  /**
   * What a trip says about itself once a day: it puts right a message that got lost. One that is not on the list (its
   * host deleted it in the moment it was made) comes back on it; one in the trash doesn't, it will be erased.
   * @param {string} id
   * @param {{name?: string, city?: string, start?: string, status: string, deletedAt: number | null, look: Parameters<Registry["setLook"]>[1]}} o
   */
  report(id, { name, city, start, status, deletedAt, look }) {
    if (!this.trip(id) && status !== "deleted")
      this.add({ id, slug: this.freeSlug(city || name, start), name: name || "", now: Date.now() });
    const trip = this.trip(id);
    if (!trip) return;
    if (name) this.setName(id, name, look);
    if (trip.status !== status || trip.deleted_at !== deletedAt) this.setStatus(id, status, deletedAt);
  }
  /**
   * The address suggested for a trip, or with -2, -3… Never one that still leads to another trip.
   * @param {string | undefined} city @param {string | undefined} start its first day
   */
  freeSlug(city, start) {
    const suggested = suggestSlug(city, start);
    for (let n = 1; ; n++) {
      const slug = n === 1 ? suggested : `${suggested.slice(0, 35)}-${n}`;
      if (okSlug(slug) && !this.find(slug)) return slug;
    }
  }
  /**
   * Whether a trip has this address now (an old one of another trip may be taken).
   * @param {string} slug @param {string} [but]
   */
  taken(slug, but = "") {
    return this.db.all("SELECT 1 FROM slugs WHERE slug = ? AND current = 1 AND trip_id != ?", slug, but).length > 0;
  }
  /**
   * Give a trip an address; the one it had still leads to it.
   * @param {string} id @param {string} slug checked with okSlug
   */
  setSlug(id, slug) {
    const { db } = this;
    if (!db.all("SELECT 1 FROM trips WHERE id = ?", id).length) return fail("not_found");
    if (this.taken(slug, id)) return fail("exists", "another trip has this address");
    db.tx(() => {
      db.run("UPDATE slugs SET current = 0 WHERE trip_id = ? AND slug != ?", id, slug); // first: only one may be current
      db.run(
        `INSERT INTO slugs (slug, trip_id, current) VALUES (?, ?, 1)
         ON CONFLICT (slug) DO UPDATE SET trip_id = excluded.trip_id, current = 1`,
        slug,
        id,
      );
    });
    return { slug };
  }
  /**
   * Put a new trip on the list.
   * @param {{id: string, slug: string, name: string, now: number, madeBy?: string}} o madeBy: the id of the site's
   *   assistant that makes it
   */
  add({ id, slug, name, now, madeBy }) {
    const { db } = this;
    db.tx(() => {
      db.run("INSERT INTO trips (id, name, status, created_at) VALUES (?, ?, 'active', ?)", id, name, now);
      setMeta(db, MADE_BY + id, madeBy ?? null);
      this.setSlug(id, slug);
    });
  }
  /**
   * The trip's data is about to be erased for good (or was never made: then its address leads again to the trip
   * `before`).
   * @param {string} id @param {string} [before]
   */
  forget(id, before) {
    const { db } = this;
    const trip = this.trip(id);
    const slug = before && trip?.slug;
    db.tx(() => {
      // Erased means its name too, and those of its people. (Lines from before they had the trip's id: by the name.
      // Not those about access: they are never about a trip, and one that is called like a device must not empty them.)
      if (trip?.status === "deleted")
        db.run(
          `UPDATE log SET detail = NULL
           WHERE trip_id = ?1 OR (trip_id IS NULL AND (detail = ?2 OR instr(detail, ?2 || ': ') = 1)
             AND action NOT IN (${ACCESS_ACTIONS.map(() => "?").join(", ")}))`,
          id,
          trip.name,
          ...ACCESS_ACTIONS,
        );
      db.run("DELETE FROM slugs WHERE trip_id = ?", id);
      setMeta(db, MADE_BY + id, null);
      db.run("DELETE FROM trips WHERE id = ?", id);
      db.run("DELETE FROM codes WHERE trip_id = ?", id);
      if (slug)
        db.run("INSERT INTO slugs (slug, trip_id, current) SELECT ?, id, 0 FROM trips WHERE id = ?", slug, before);
    });
  }

  /* ---------- "add this phone" codes ---------- */
  /**
   * Keep a new code: one per person at a time.
   * @param {{hash: string, tripId: string, personId: string, expiresAt: number}} code hash: sha256 of the code
   */
  saveCode({ hash, tripId, personId, expiresAt }) {
    const { db } = this;
    db.tx(() => {
      db.run("DELETE FROM codes WHERE expires_at < ? OR (trip_id = ? AND person_id = ?)", Date.now(), tripId, personId);
      db.run(
        "INSERT INTO codes (code_hash, trip_id, person_id, expires_at) VALUES (?, ?, ?, ?)",
        hash,
        tripId,
        personId,
        expiresAt,
      );
    });
  }
  /**
   * Use a code up: whose it was, or null when it is wrong or too old.
   * @param {string} hash @param {number} now
   */
  takeCode(hash, now) {
    const code = /** @type {any} */ (this.db.all("DELETE FROM codes WHERE code_hash = ? RETURNING *", hash)[0]);
    if (!code || code.expires_at <= now) return null;
    return { tripId: /** @type {string} */ (code.trip_id), personId: /** @type {string} */ (code.person_id) };
  }

  /* ---------- the host's log, and limits on guessing ---------- */
  /**
   * Note what the host did. A new action also needs its words in web/src/ui/home/admin/words.ts, and if it is about who can
   * manage the site its name in worker/host/log.js.
   * @param {number} now @param {string} action @param {string | null} [detail] @param {string | null} [tripId]
   */
  log(now, action, detail = null, tripId = null) {
    this.db.run("INSERT INTO log (at, action, detail, trip_id) VALUES (?, ?, ?, ?)", now, action, detail, tripId);
    this.db.run(`DELETE FROM log WHERE id <= (SELECT MAX(id) FROM log) - ${LOG_ROWS}`);
  }
  /**
   * Count a try before it is checked (so that many at once are all counted). false: too many, refuse without checking.
   * @param {string} k @param {number} now @param {{max: number, minutes: number}} limit
   */
  mayTry(k, now, { max, minutes }) {
    const { db } = this;
    const row = /** @type {any} */ (db.all("SELECT n FROM tries WHERE k = ? AND reset_at > ?", k, now)[0]);
    const tries = Number(row?.n || 0);
    if (tries >= max) return false; // writes nothing: being refused costs nothing
    if (!tries) db.run("DELETE FROM tries WHERE reset_at <= ?", now);
    db.run(
      `INSERT INTO tries (k, n, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (k) DO UPDATE SET n = n + 1`,
      k,
      now + minutes * 60_000,
    );
    return true;
  }
  /**
   * It was right: don't count it.
   * @param {string} k
   */
  wasRight(k) {
    this.db.run("DELETE FROM tries WHERE k = ?", k);
  }
}
