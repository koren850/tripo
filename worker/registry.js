// The Registry: one Durable Object for the whole install. It knows the list of trips and their page addresses, the host
// (passkeys, sessions), the "add this phone" codes, the challenges for signing in without an address, and how often
// someone guessed wrong. Its routes are in worker/routes/setup.js; the methods below are for the trips and the front door.
// The trip's own object is the truth about a trip; name and status here are a copy.
import { DurableObject } from "cloudflare:workers";
import { REGISTRY_SQL, fail } from "../lib/schema.js";
import { freeSlug, handle } from "./routes/setup.js";
import { doDb } from "./trip/db.js";
import { runMigrations } from "./trip/migrations.js";

/** Migration n is MIGRATIONS[n - 1]. Add new ones at the end; never edit an old one. */
const MIGRATIONS = [REGISTRY_SQL];
/** @typedef {{id: string, slug: string, name: string, status: string, created_at: number, deleted_at: number | null}} TripRow */
const TRIPS =
  "SELECT t.id, s.slug, t.name, t.status, t.created_at, t.deleted_at FROM trips t JOIN slugs s ON s.trip_id = t.id AND s.current = 1";

/** The one object of a site that knows all trips: their addresses, the host and the codes. It holds nothing of what is in a trip. */
export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    /** @type {import("./index.js").Env} */ this.vars = env; // (env itself is protected)
    this.db = doDb(ctx.storage);
    runMigrations(this.db, MIGRATIONS);
  }
  /** @param {Request} req */
  fetch(req) {
    return handle(req, this);
  }

  /* ---------- trips and their addresses ---------- */
  /** @returns {TripRow[]} */
  trips() {
    return /** @type {any} */ (this.db.all(`${TRIPS} ORDER BY t.created_at DESC, t.id`));
  }
  /** @param {string} id @returns {TripRow | null} */
  trip(id) {
    return /** @type {any} */ (this.db.all(`${TRIPS} WHERE t.id = ?`, id)[0]) || null;
  }
  /** The current addresses of these trips, by id. @param {string[]} ids @returns {Record<string, string>} */
  addresses(ids) {
    return Object.fromEntries(
      this.db
        .all(
          `SELECT trip_id, slug FROM slugs WHERE current = 1 AND trip_id IN (${ids.map(() => "?").join(", ")})`,
          ...ids,
        )
        .map((r) => [r.trip_id, r.slug]),
    );
  }
  /** The trip an address leads to, also an old one; `slug` is the current one. @param {string} slug @returns {TripRow | null} */
  find(slug) {
    return (
      /** @type {any} */ (this.db.all(`${TRIPS} WHERE t.id = (SELECT trip_id FROM slugs WHERE slug = ?)`, slug)[0]) ||
      null
    );
  }
  /** @param {string} id @param {string} name */
  setName(id, name) {
    this.db.run("UPDATE trips SET name = ?2 WHERE id = ?1 AND name != ?2", id, name);
  }
  /** @param {string} id @param {string} status @param {number | null} deletedAt */
  setStatus(id, status, deletedAt) {
    this.db.run("UPDATE trips SET status = ?, deleted_at = ? WHERE id = ?", status, deletedAt, id);
  }
  /** What a trip says about itself once a day: it puts right a message that got lost. One that is not on the list (its
   *  host deleted it in the moment it was made) comes back on it; one in the trash doesn't, it will be erased.
   *  @param {string} id @param {{name?: string, city?: string, start?: string, status: string, deletedAt: number | null}} o */
  report(id, { name, city, start, status, deletedAt }) {
    if (!this.trip(id) && status !== "deleted")
      this.add({ id, slug: freeSlug(this, city || name, start), name: name || "", now: Date.now() });
    const t = this.trip(id);
    if (t && name) this.setName(id, name);
    if (t && (t.status !== status || t.deleted_at !== deletedAt)) this.setStatus(id, status, deletedAt);
  }
  /** Whether a trip has this address now (an old one of another trip may be taken). @param {string} slug @param {string} [but] */
  taken(slug, but = "") {
    return this.db.all("SELECT 1 FROM slugs WHERE slug = ? AND current = 1 AND trip_id != ?", slug, but).length > 0;
  }
  /** @param {string} id @param {string} slug checked with okSlug */
  setSlug(id, slug) {
    const { db } = this;
    if (!db.all("SELECT 1 FROM trips WHERE id = ?", id).length) return fail("not_found");
    if (this.taken(slug, id)) return fail("exists", "another trip has this address");
    db.tx(() => {
      db.run("UPDATE slugs SET current = 0 WHERE trip_id = ? AND slug != ?", id, slug); // first: only one may be current
      db.run(
        "INSERT INTO slugs (slug, trip_id, current) VALUES (?, ?, 1) ON CONFLICT (slug) DO UPDATE SET trip_id = excluded.trip_id, current = 1",
        slug,
        id,
      );
    });
    return { slug };
  }
  /** @param {{id: string, slug: string, name: string, now: number}} o */
  add({ id, slug, name, now }) {
    const { db } = this;
    db.tx(() => {
      db.run("INSERT INTO trips (id, name, status, created_at) VALUES (?, ?, 'active', ?)", id, name, now);
      this.setSlug(id, slug);
    });
  }
  /** The trip's data is about to be erased for good (or was never made: then its address leads again to the trip `before`).
   *  @param {string} id @param {string} [before] */
  forget(id, before) {
    const { db } = this;
    const slug = before && this.trip(id)?.slug;
    db.tx(() => {
      for (const sql of [
        "DELETE FROM slugs WHERE trip_id = ?",
        "DELETE FROM trips WHERE id = ?",
        "DELETE FROM codes WHERE trip_id = ?",
      ])
        db.run(sql, id);
      if (slug)
        db.run("INSERT INTO slugs (slug, trip_id, current) SELECT ?, id, 0 FROM trips WHERE id = ?", slug, before);
    });
  }

  /* ---------- "add this phone" codes ---------- */
  /** One per person at a time. @param {{hash: string, tripId: string, personId: string, expiresAt: number}} c hash: sha256 of the code */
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
  /** Use a code up. @param {string} hash @param {number} now */
  takeCode(hash, now) {
    const c = /** @type {any} */ (this.db.all("DELETE FROM codes WHERE code_hash = ? RETURNING *", hash)[0]);
    return c && c.expires_at > now
      ? { tripId: /** @type {string} */ (c.trip_id), personId: /** @type {string} */ (c.person_id) }
      : null;
  }

  /* ---------- the host's log, and limits on guessing ---------- */
  /** @param {number} now @param {string} action @param {string | null} [detail] */
  log(now, action, detail = null) {
    this.db.run("INSERT INTO log (at, action, detail) VALUES (?, ?, ?)", now, action, detail);
    this.db.run("DELETE FROM log WHERE id <= (SELECT MAX(id) FROM log) - 500");
  }
  /** Count a try before it is checked (so that many at once are all counted). false: too many, refuse without checking.
   *  @param {string} k @param {number} now @param {{max: number, minutes: number}} limit */
  mayTry(k, now, { max, minutes }) {
    const { db } = this;
    const n = Number(
      /** @type {any} */ (db.all("SELECT n FROM tries WHERE k = ? AND reset_at > ?", k, now)[0])?.n || 0,
    );
    if (n >= max) return false; // writes nothing: being refused costs nothing
    if (!n) db.run("DELETE FROM tries WHERE reset_at <= ?", now);
    db.run(
      "INSERT INTO tries (k, n, reset_at) VALUES (?, 1, ?) ON CONFLICT (k) DO UPDATE SET n = n + 1",
      k,
      now + minutes * 60_000,
    );
    return true;
  }
  /** It was right: don't count it. @param {string} k */
  wasRight(k) {
    this.db.run("DELETE FROM tries WHERE k = ?", k);
  }
}
