// The history rows about people and their access, and the daily clean-up of access that has ended. Only owners see these
// rows. The history of the documents is written by the store (store.js).
import { DAY_MS } from "../../lib/util.js";
import { COOKIE_DAYS } from "../tokens.js";
import { addBytes, byteLength } from "./db.js";
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {{id: string, name: string}} Who who did it, or whom it is about
 */

export const ACCESS_DAYS = 90; // how long sign-ins stay in the history
const ENDED_DAYS = 30; // how long sessions and invitations that ended are kept
/** Who the history names when the host acts on a trip. */
export const HOST = { id: "host", name: "host" };

/**
 * A history row about access. Never refused for the budget: nobody may be kept in because a trip is full.
 * @param {DB} db
 * @param {{now: number, by: Who, action: string, person: Who, changes?: Record<string, [unknown, unknown]>}} o
 */
export function logAccess(db, { now, by, action, person, changes = {} }) {
  const json = JSON.stringify(changes);
  db.run(
    `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes)
     VALUES (?, ?, ?, ?, 'people', ?, ?, ?)`,
    now,
    by.id,
    by.name,
    action,
    person.id,
    person.name,
    json,
  );
  addBytes(db, byteLength(json), { always: true });
}

/**
 * Take the names of someone's devices out of the history.
 * @param {DB} db @param {string} personId
 */
export function forgetDevices(db, personId) {
  const rows = "col = 'people' AND doc_id = ? AND json_extract(changes, '$.device') IS NOT NULL";
  const size = /** @type {any} */ (
    db.all(
      `SELECT COALESCE(SUM(
         LENGTH(CAST(changes AS BLOB)) - LENGTH(CAST(json_remove(changes, '$.device') AS BLOB))
       ), 0) n FROM activity WHERE ${rows}`,
      personId,
    )[0]
  );
  addBytes(db, -Number(size.n));
  db.run(`UPDATE activity SET changes = json_remove(changes, '$.device') WHERE ${rows}`, personId);
}

/**
 * Part of the object's daily purge: old sign-ins, and access that has ended or can't be used any more.
 * @param {DB} db @param {number} now
 */
export function purgeAccess(db, now) {
  db.tx(() => {
    const oldRows = "FROM activity WHERE col = 'people' AND action IN ('signin', 'signout', 'blocked') AND at < ?";
    const before = now - ACCESS_DAYS * DAY_MS;
    const size = /** @type {any} */ (
      db.all(`SELECT COALESCE(SUM(LENGTH(CAST(changes AS BLOB))), 0) n ${oldRows}`, before)[0]
    );
    addBytes(db, -Number(size.n));
    db.run(`DELETE ${oldRows}`, before);
    db.run(
      "DELETE FROM sessions WHERE revoked_at < ? OR COALESCE(last_seen, created_at) < ?",
      now - ENDED_DAYS * DAY_MS,
      now - COOKIE_DAYS * DAY_MS,
    );
    db.run("DELETE FROM invites WHERE revoked_at < ?1 OR expires_at < ?1", now - ENDED_DAYS * DAY_MS);
    db.run("DELETE FROM challenges WHERE expires_at < ?", now);
  });
}
