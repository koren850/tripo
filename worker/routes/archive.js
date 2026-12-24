// A trip out of here as an archive, and an archive into an empty trip. The other end is lib/archive.js, which also
// describes the file. Every step can be repeated, so a transfer that stops goes on where it was.
//
//   GET export                      → {exportedAt, docs, people, media, history: {count, last}}: one moment of the trip
//   GET export?history=<after>&to=  → the next history rows, one JSON object per line
//   GET export?media=<id>,<id>…     → photos (lib/archive.js, pack), as many as fit in about 4 MB
//   POST import/token               → {token, until}: for scripts/import-trip.mjs
//   POST import {key, step}         → "begin", "docs", "history", "finish"; key: the archive's fingerprint
//   POST import {step: "cancel", key?} → give an unfinished import up: the trip is as it was before
//   POST import?key= (binary)       → photos, packed
//
// From "begin" to "finish" the store refuses every edit (meta.importing), so nothing takes the archive's place.
// The code: export.js, import.js.
import { getJson, setMeta } from "../trip/db.js";
import { exportTrip } from "./export.js";
import { importToken, importTrip } from "./import.js";

/** Part of the object's daily purge: what an export and an import script were allowed ends by itself.
 *  @param {import("../../lib/schema.js").DB} db @param {number} now */
export function purgeArchive(db, now) {
  for (const k of ["import_token", "exporting"]) if ((getJson(db, k)?.until ?? Infinity) <= now) setMeta(db, k, null);
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET export": exportTrip, "POST import": importTrip, "POST import/token": importToken };
