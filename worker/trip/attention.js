// What a trip's owner should look at: people who can't get in, a phone that was refused, many places that somebody deleted,
// a trip that is nearly full, and the only passkey. Each is something the owner can put right themselves. What the site's
// host is told about all trips: numbers.js. Synchronous, no I/O besides db.
import { LIMITS } from "../../lib/schema.js";
import { DAY_MS } from "../../lib/util.js";
import { getMeta } from "./db.js";
import { isHost, listPeople } from "./people.js";
/** @typedef {import("../../lib/schema.js").DB} DB @typedef {import("../../lib/schema.js").Actor} Actor */

const REFUSED_DAYS = 7; // a refused phone is worth a word this long
const DELETED_DAYS = 3; // and so are many deletions
const MANY = 5; // places deleted by one person or assistant

/**
 * Who and what needs the owner. outside: no phone signed in and no invitation that works. late: was to become an owner and
 * made no passkey in time. refused: tried a new phone lately, and still has as many as they may. deleted: how many places
 * somebody else deleted lately that are still gone. onePasskey: there is one in all, and if it is lost nobody can manage the trip.
 * @param {DB} db @param {Actor} actor @param {number} now
 */
export function attentionOf(db, actor, now) {
  const people = /** @type {any[]} */ (listPeople(db, true, now)).filter((p) => !p.revoked_at);
  const travellers = people.filter((p) => p.role !== "assistant");
  const named = (list) => list.map(({ id, name }) => ({ id, name }));
  const isLate = (p) => p.role !== "owner" && !!p.owner_until && p.owner_until <= now;
  const refused = new Set(
    since(db, now - REFUSED_DAYS * DAY_MS, "col = 'people' AND action = 'blocked'").map((row) => row.doc_id),
  );
  return {
    // (someone with a passkey needs no invitation)
    outside: named(travellers.filter((p) => !p.devices.length && !p.invite && !p.passkeys && !isLate(p))),
    late: named(travellers.filter(isLate)),
    refused: named(travellers.filter((p) => refused.has(p.id) && p.devices.length >= p.max_devices)),
    deleted: deletedBy(db, now).filter(({ id }) => id !== actor.id),
    onePasskey: travellers.reduce((n, p) => n + p.passkeys, 0) === 1,
    bytes: Number(getMeta(db, "bytes") || 0),
    limit: LIMITS.tripBytes,
  };
}

/** The history's rows from a moment on that fit a condition. ("at" has no index, so it goes back from the newest.)
 *  @param {DB} db @param {number} at @param {string} condition */
const since = (db, at, condition) =>
  /** @type {any[]} */ (
    db.all(
      `SELECT id, who_id, who, doc_id FROM activity
       WHERE id > COALESCE((SELECT id FROM activity WHERE at <= ? ORDER BY id DESC LIMIT 1), 0) AND ${condition}
       ORDER BY id DESC`,
      at,
    )
  );

/** Who deleted many places lately that are still gone and can be brought back. @param {DB} db @param {number} now */
function deletedBy(db, now) {
  const rows = since(
    db,
    now - DELETED_DAYS * DAY_MS,
    `col = 'places' AND action = 'delete' AND data IS NOT NULL
     AND EXISTS (SELECT 1 FROM docs d WHERE d.col = 'places' AND d.id = doc_id AND d.deleted = 1 AND d.version = activity.version)`,
  );
  /** @type {Map<string, {id: string, name: string, n: number}>} */
  const by = new Map();
  for (const { who_id: id, who: name } of rows) {
    if (!id || isHost({ id })) continue;
    const so = by.get(id) || { id, name, n: 0 };
    by.set(id, { ...so, n: so.n + 1 });
  }
  return [...by.values()].filter(({ n }) => n >= MANY);
}
