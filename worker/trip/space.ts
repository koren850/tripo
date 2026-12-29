// Space in a trip for its owner to win back. A full trip drops old versions by itself (db.ts, dropOldVersions); this
// removes for good what else only the history still holds: deleted places, every older version, and their photos.
import type { Actor, DB } from "../../lib/schema.ts";
import { addBytes, countBytes, getMeta, setMeta } from "./db.ts";
import { deletePhoto, eachStoredText, photosNamedIn } from "./photos.ts";

/**
 * What stays: every document there is now, its newest version in the history (so the next edit can be undone), who
 * changed what and when, and photos no place has named yet: an edit that names one may still wait on a phone.
 */
export function freeSpace(db: DB, { by, now }: { by: Actor; now: number }): { ok: true; freed: number; bytes: number } {
  return db.tx(() => {
    const had = Number(getMeta(db, "bytes") || 0);
    const photos = new Set<string>(); // that something names now; at the end only those that nothing names any more
    eachStoredText(db, (text) => {
      for (const id of photosNamedIn(text)) photos.add(id);
    });
    db.run("UPDATE docs SET data = NULL WHERE deleted = 1 AND data IS NOT NULL"); // the row stays: phones still have to hear of it
    db.run(
      `UPDATE activity SET data = NULL WHERE data IS NOT NULL AND id NOT IN (
         SELECT MAX(a.id) FROM activity a JOIN docs d ON d.col = a.col AND d.id = a.doc_id AND d.deleted = 0
         WHERE a.data IS NOT NULL GROUP BY a.col, a.doc_id
       )`,
    );
    const keepNamedIn = (text: string) => {
      for (const id of photosNamedIn(text)) photos.delete(id);
    };
    eachStoredText(db, keepNamedIn, { withChanges: false });
    for (const id of photos) deletePhoto(db, id);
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
