// Space in a trip for its owner to win back. A full trip drops old versions by itself (db.js, dropOldVersions); this
// removes for good what else only the history still holds: deleted places, every older version, and their photos.
import { addBytes, countBytes, getMeta, setMeta } from "./db.js";
/** @typedef {import("../../lib/schema.js").DB} DB */

const PHOTO = /asset:([0-9a-f]{32})/g;
/** See each row's texts, a few rows at a time: a big trip's history does not fit in memory at once.
 *  @param {DB} db @param {string[]} columns @param {string} from a table and a condition on `rowid > ?` @param {(text: string) => void} see */
function eachText(db, columns, from, see) {
  for (let after = 0; ;) {
    const rows = /** @type {any[]} */ (
      db.all(`SELECT rowid AS n, ${columns.join(", ")} FROM ${from} ORDER BY rowid LIMIT 50`, after)
    );
    if (!rows.length) return;
    for (const row of rows) for (const column of columns) if (row[column]) see(row[column]);
    after = rows[rows.length - 1].n;
  }
}

/**
 * What stays: every document there is now, its newest version in the history (so the next edit can be undone), who changed
 * what and when, and photos no place has named yet: an edit that names one may still wait on a phone.
 * @param {DB} db @param {{by: import("../../lib/schema.js").Actor, now: number}} o @returns {{ok: true, freed: number, bytes: number}}
 */
export function freeSpace(db, { by, now }) {
  return db.tx(() => {
    const had = Number(getMeta(db, "bytes") || 0);
    const photos = new Set(); // that something names now; at the end only those that nothing names any more
    const eachPhoto = (use) => (text) => {
      for (const [, id] of text.matchAll(PHOTO)) use(id);
    };
    const note = eachPhoto((id) => photos.add(id));
    const keep = eachPhoto((id) => photos.delete(id));
    eachText(db, ["data"], "docs WHERE rowid > ?", note);
    eachText(db, ["data", "changes"], "activity WHERE rowid > ?", note);
    db.run("UPDATE docs SET data = NULL WHERE deleted = 1 AND data IS NOT NULL"); // the row stays: phones still have to hear of it
    db.run(
      `UPDATE activity SET data = NULL WHERE data IS NOT NULL AND id NOT IN (
         SELECT MAX(a.id) FROM activity a JOIN docs d ON d.col = a.col AND d.id = a.doc_id AND d.deleted = 0
         WHERE a.data IS NOT NULL GROUP BY a.col, a.doc_id
       )`,
    );
    eachText(db, ["data"], "docs WHERE rowid > ?", keep);
    eachText(db, ["data"], "activity WHERE rowid > ?", keep);
    for (const id of photos) db.run("DELETE FROM blobs WHERE id IN (?, ?)", id, `${id}-s`);
    const bytes = countBytes(db);
    const freed = Math.max(0, had - bytes);
    const changes = JSON.stringify({ freed: [null, freed] });
    setMeta(db, "bytes", bytes);
    db.run(
      `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes)
       VALUES (?, ?, ?, 'cleanup', 'trip', 'config', 'config', ?)`,
      now,
      by.id,
      by.name,
      changes,
    );
    addBytes(db, changes.length, { always: true });
    return { ok: true, freed, bytes: bytes + changes.length };
  });
}
