// GET export: a trip out of here as an archive. The requests are described in archive.ts.
import { ARCHIVED, BATCH, pack } from "../../lib/archive.ts";
import { type DB, type Ctx, BLOB_ID, LIMITS, isFresh } from "../../lib/schema.ts";
import { getJson, getMeta, setMeta } from "../trip/db.ts";
import { answer, refuse } from "./archive-answers.ts";

/** The passkey is asked for at the start; the same device may then take its time over the photos. */
export function exportTrip(req: Request, ctx: Ctx) {
  const { db, actor, now } = ctx;
  if (actor.role !== "owner") return refuse("owner_only");
  const query = new URL(req.url).searchParams;
  const justChecked = isFresh({ passkey_at: actor.passkeyAt }, now);
  if (query.has("history") || query.has("media")) {
    const grant = getJson(db, "exporting");
    const isGranted = actor.sessionId && grant?.session === actor.sessionId && now < grant.until;
    if (!justChecked && !isGranted) return refuse("passkey_needed");
    if (query.has("history")) return historyPage(db, Number(query.get("history")), Number(query.get("to")));
    return photosPage(db, String(query.get("media")).split(","));
  }
  if (!justChecked) return refuse("passkey_needed");
  if (getMeta(db, "importing")) return refuse("read_only", "an import into this trip has not finished");
  setMeta(db, "exporting", JSON.stringify({ session: actor.sessionId || "", until: now + LIMITS.importMs }));
  return exportStart(ctx);
}

/** Everything but the history and the photos themselves. */
function exportStart({ db, actor, now }: Ctx) {
  const docs = db.all(
    `SELECT col, id, version, updated_at, deleted, data FROM docs
       WHERE col IN (${ARCHIVED.map(() => "?").join(", ")}) ORDER BY col DESC, id`,
    ...ARCHIVED,
  ) as any[];
  const people = db.all(
    "SELECT id, name, role, lang, created_at, revoked_at FROM people ORDER BY id != ?, role != 'owner', created_at, id",
    actor.id,
  ) as any[];
  return answer({
    exportedAt: now,
    docs: docs.map(({ deleted, data, ...doc }) => ({
      ...doc,
      ...(deleted ? { deleted: true } : {}),
      data: JSON.parse(data || "null"),
    })),
    people: people.map(({ revoked_at, ...person }) => ({ ...person, ...(revoked_at ? { removed: revoked_at } : {}) })),
    media: db.all("SELECT id, type, size, created_at FROM blobs ORDER BY id"),
    history: db.all("SELECT COUNT(*) AS count, COALESCE(MAX(id), 0) AS last FROM activity WHERE col != 'people'")[0],
  });
}

/** The history rows after an id, up to another one, as many as fit in one answer. */
function historyPage(db: DB, after: unknown, to: unknown) {
  if (!Number.isSafeInteger(after) || !Number.isSafeInteger(to)) return refuse("invalid_argument");
  const which = "FROM activity WHERE id > ? AND id <= ? AND col != 'people' ORDER BY id";
  const sizes = db.all(
    `SELECT LENGTH(changes) + COALESCE(LENGTH(data), 0) AS n ${which} LIMIT ?`,
    after,
    to,
    BATCH.rows,
  ) as any[];
  let size = 0;
  let fitting = 0;
  for (const row of sizes) {
    if (fitting && size + row.n > BATCH.bytes) break;
    size += row.n;
    fitting++;
  }
  const rows = db.all(
    `SELECT id, at, who_id, who, action, col, doc_id, name, version, changes, data ${which} LIMIT ?`,
    after,
    to,
    fitting,
  ) as any[];
  // changes and data are JSON already, so they are put into the line as they are
  const line = ({ changes, data, ...rest }: any) => {
    const isPin = rest.col === "meet"; // where someone was stays behind
    const start = JSON.stringify(rest).slice(0, -1);
    return `${start},"changes":${(!isPin && changes) || "{}"},"data":${(!isPin && data) || "null"}}\n`;
  };
  return new Response(rows.map(line).join(""), {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** These photos, as many as fit in one answer. One that is gone is left out. */
function photosPage(db: DB, ids: string[]) {
  if (ids.length > BATCH.media || !ids.every((id: string) => BLOB_ID.test(id))) return refuse("invalid_argument");
  const items = [];
  let total = 0;
  for (const id of ids) {
    const size = (db.all("SELECT size FROM blobs WHERE id = ?", id)[0] as any)?.size;
    if (size === undefined) continue;
    if (items.length && total + size > BATCH.bytes) break;
    const { data } = db.all("SELECT data FROM blobs WHERE id = ?", id)[0] as any;
    items.push({ head: { id }, bytes: new Uint8Array(data) });
    total += size;
  }
  return new Response(pack(items), {
    headers: { "content-type": "application/octet-stream", "Cache-Control": "no-store" },
  });
}
