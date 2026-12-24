// The trip's photos (the table blobs): keeping one, finding which ones are named, and removing one. A photo has up to two
// rows: its id, and <id>-s for the small version the app makes. Used by worker/routes/media.js, worker/trip/space.js and
// worker/mcp/tools/media.js. (An import brings its photos in by itself: worker/routes/archive.js.)
import { newPhotoId } from "../tokens.js";
import { addBytes, byteLength } from "./db.js";
/** @typedef {import("../../lib/schema.js").DB} DB */

/**
 * Keep a new photo, and note the upload in the history. Call it inside inBudget: a full trip throws, which undoes it.
 * @param {DB} db
 * @param {{actor: import("../../lib/schema.js").Actor, now: number, files: {type: string, bytes: Uint8Array, isSmall?: boolean}[], changes: object}} photo
 *   files: the photo, and its small version when there is one; changes: what the history row says of it
 * @returns {string} its id
 */
export function savePhoto(db, { actor, now, files, changes }) {
  const id = newPhotoId();
  const said = JSON.stringify(changes);
  for (const { type, bytes, isSmall } of files)
    db.run(
      "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, ?, ?, ?, ?)",
      isSmall ? `${id}-s` : id,
      type,
      bytes.length,
      now,
      bytes,
    );
  db.run(
    `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes)
     VALUES (?, ?, ?, 'upload', 'blobs', ?, 'Photo upload', ?)`,
    now,
    actor.id,
    actor.name,
    id,
    said,
  );
  addBytes(
    db,
    files.reduce((sum, { bytes }) => sum + bytes.length, byteLength(said)),
  );
  return id;
}

/** Remove a photo with its small version. Returns how many bytes that frees (the caller counts them).
 *  @param {DB} db @param {string} id @returns {number} */
export function deletePhoto(db, id) {
  const both = [id, `${id}-s`];
  const sum = /** @type {any} */ (
    db.all("SELECT COALESCE(SUM(size), 0) AS n FROM blobs WHERE id IN (?, ?)", ...both)[0]
  );
  db.run("DELETE FROM blobs WHERE id IN (?, ?)", ...both);
  return Number(sum.n);
}

/**
 * Go through every text that can name a photo: the documents, also deleted ones, and the versions in the history.
 * A few rows at a time: a big trip's history does not fit in memory at once.
 * @param {DB} db @param {(text: string) => boolean | void} see gets each text; true: it has seen enough
 * @param {{withChanges?: boolean}} [o] also the lists of changes in the history. (They say what happened: a photo that is
 *   named only there can't be put back.)
 */
export function eachStoredText(db, see, { withChanges = true } = {}) {
  for (const [table, columns] of [
    ["docs", ["data"]],
    ["activity", withChanges ? ["data", "changes"] : ["data"]],
  ])
    for (let after = 0; ;) {
      const rows = /** @type {any[]} */ (
        db.all(
          `SELECT rowid AS n, ${/** @type {string[]} */ (columns).join(", ")} FROM ${table}
           WHERE rowid > ? ORDER BY rowid LIMIT 50`,
          after,
        )
      );
      if (!rows.length) break;
      for (const row of rows) for (const column of columns) if (row[column] && see(row[column])) return;
      after = rows[rows.length - 1].n;
    }
}

// Two patterns, because a mistake may only ever keep a photo too many. Making room (space.js) removes photos it found
// named somewhere, so it takes only what is surely one: "asset:<id>". The daily clean-up (routes/media.js) keeps the
// photos it finds named, so it takes anything that looks like an id: credits, for one, name a photo by its id alone.
const SURELY = /asset:([0-9a-f]{32})/g;
const PERHAPS = /([0-9a-f]{32})/g;
/** The ids of the photos a text names. @param {string} text @param {{perhaps?: boolean}} [o] perhaps: all that may be one */
export const photosNamedIn = (text, { perhaps = false } = {}) =>
  [...text.matchAll(perhaps ? PERHAPS : SURELY)].map(([, id]) => id);
