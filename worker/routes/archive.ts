// A trip out of here as an archive, and an archive into an empty trip. The other end is lib/archive.ts, which also
// describes the file. Every step can be repeated, so a transfer that stops goes on where it was.
//
//   GET export                      → {exportedAt, docs, people, media, history: {count, last}}: one moment of the trip
//   GET export?history=<after>&to=  → the next history rows, one JSON object per line
//   GET export?media=<id>,<id>…     → photos (lib/archive.ts, pack), as many as fit in about 4 MB
//   POST import/token               → {token, until}: for scripts/import-trip.mjs
//   POST import {key, step}         → "begin", "docs", "history", "finish"; key: the archive's fingerprint
//   POST import {step: "cancel", key?} → give an unfinished import up: the trip is as it was before
//   POST import?key= (binary)       → photos, packed
//
// From "begin" to "finish" the store refuses every edit (meta.importing), so nothing takes the archive's place.
// The code: export.ts, import.ts.
import type { DB, Routes } from "../../lib/schema.ts";
import { getJson, setMeta } from "../trip/db.ts";
import { exportTrip } from "./export.ts";
import { importToken, importTrip } from "./import.ts";

/** Part of the object's daily purge: what an export and an import script were allowed ends by itself. */
export function purgeArchive(db: DB, now: number) {
  for (const k of ["import_token", "exporting"]) if ((getJson(db, k)?.until ?? Infinity) <= now) setMeta(db, k, null);
}

export const routes: Routes = { "GET export": exportTrip, "POST import": importTrip, "POST import/token": importToken };
