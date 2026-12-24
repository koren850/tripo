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
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {{key: string, seq: number, last: number, again?: boolean, mark?: number, moved?: number, photos?: number, before?: any}} Running  seq: documents
 *   above it came with the import. again: this archive was imported here before, so its history may be here already. mark: the
 *   history row that says so. moved: how far the trip's own history was moved. photos: the last one (rowid) that was here already. before: what meta.imported said
 */
import { BLOB_ID, LIMITS, PERSON_ID, ROLES, fail, isFresh, parseToken } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { ARCHIVED, BATCH, MAX_FILE, cleanDoc, imageType, pack, sha256, unpack } from "../../lib/archive.js";
import { addBytes, byteLength, countBytes, getMeta, inBudget, newEpoch, setMeta } from "../trip/db.js";
import { importOwner } from "../trip/people.js";
import { callerNow } from "../http.js";

const MAX_BODY = 12_000_000;
const KEY = /^[0-9a-f]{64}$/;
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const time = (v, otherwise) => (Number.isSafeInteger(v) && v >= 0 ? v : otherwise);
/** A document's version, unless it is so high that counting on from it would go wrong. */
const version = (v) => (Number.isSafeInteger(v) && v > 0 && v <= LIMITS.number ? v : null);
const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const answer = (r) => Response.json(r, { status: r.error ? r.status : 200, headers: { "Cache-Control": "no-store" } });
/** @param {DB} db @param {string} k */
const getJson = (db, k) => JSON.parse(getMeta(db, k) || "null");
/** @param {DB} db @param {string} sql @param {unknown[]} args @returns {number} */
const count = (db, sql, ...args) =>
  Number(/** @type {any} */ (db.all(`SELECT COUNT(*) AS n FROM ${sql}`, ...args)[0]).n);
const hasPlaces = (db) => count(db, "docs WHERE col = 'places' AND deleted = 0") > 0;

/* ---------- out ---------- */
/** The passkey is asked for at the start; the same device may then take its time over the photos. */
function exportTrip(req, { db, actor, now }) {
  if (actor.role !== "owner") return answer(fail("owner_only"));
  const q = new URL(req.url).searchParams;
  if (q.has("history") || q.has("media")) {
    const grant = getJson(db, "exporting");
    if (
      !isFresh({ passkey_at: actor.passkeyAt }, now) &&
      !(actor.sessionId && grant?.session === actor.sessionId && now < grant.until)
    )
      return answer(fail("passkey_needed"));
    return q.has("history")
      ? historyPage(db, Number(q.get("history")), Number(q.get("to")))
      : photos(db, String(q.get("media")).split(","));
  }
  if (!isFresh({ passkey_at: actor.passkeyAt }, now)) return answer(fail("passkey_needed"));
  if (getMeta(db, "importing")) return answer(fail("read_only", "an import into this trip has not finished"));
  setMeta(db, "exporting", JSON.stringify({ session: actor.sessionId || "", until: now + LIMITS.importMs }));
  const docs = /** @type {any[]} */ (
    db.all(
      `SELECT col, id, version, updated_at, deleted, data FROM docs WHERE col IN (${ARCHIVED.map(() => "?").join(", ")}) ORDER BY col DESC, id`,
      ...ARCHIVED,
    )
  );
  const people = /** @type {any[]} */ (
    db.all("SELECT id, name, role, lang, created_at, revoked_at FROM people ORDER BY id != ?, created_at, id", actor.id)
  );
  return answer({
    exportedAt: now,
    docs: docs.map(({ deleted, data, ...d }) => ({
      ...d,
      ...(deleted ? { deleted: true } : {}),
      data: JSON.parse(data || "null"),
    })),
    people: people.map(({ revoked_at, ...p }) => ({ ...p, ...(revoked_at ? { removed: revoked_at } : {}) })),
    media: db.all("SELECT id, type, size, created_at FROM blobs ORDER BY id"),
    history: db.all("SELECT COUNT(*) AS count, COALESCE(MAX(id), 0) AS last FROM activity WHERE col != 'people'")[0],
  });
}

function historyPage(db, after, to) {
  if (!Number.isSafeInteger(after) || !Number.isSafeInteger(to)) return answer(fail("invalid_argument"));
  const which = "FROM activity WHERE id > ? AND id <= ? AND col != 'people' ORDER BY id";
  let size = 0;
  let take = 0;
  for (const r of /** @type {any[]} */ (
    db.all(`SELECT LENGTH(changes) + COALESCE(LENGTH(data), 0) AS n ${which} LIMIT ?`, after, to, BATCH.rows)
  )) {
    if (take && size + r.n > BATCH.bytes) break;
    size += r.n;
    take++;
  }
  // changes and data are JSON already
  const line = ({ changes, data, ...r }) =>
    `${JSON.stringify(r).slice(0, -1)},"changes":${(r.col !== "meet" && changes) || "{}"},"data":${(r.col !== "meet" && data) || "null"}}\n`;
  const rows = /** @type {any[]} */ (
    db.all(
      `SELECT id, at, who_id, who, action, col, doc_id, name, version, changes, data ${which} LIMIT ?`,
      after,
      to,
      take,
    )
  );
  return new Response(rows.map(line).join(""), {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function photos(db, ids) {
  if (ids.length > BATCH.media || !ids.every((id) => BLOB_ID.test(id))) return answer(fail("invalid_argument"));
  const items = [];
  let size = 0;
  for (const id of ids) {
    const n = /** @type {any} */ (db.all("SELECT size FROM blobs WHERE id = ?", id)[0])?.size;
    if (n === undefined) continue;
    if (items.length && size + n > BATCH.bytes) break;
    items.push({
      head: { id },
      bytes: new Uint8Array(/** @type {any} */ (db.all("SELECT data FROM blobs WHERE id = ?", id)[0]).data),
    });
    size += n;
  }
  return new Response(pack(items), {
    headers: { "content-type": "application/octet-stream", "Cache-Control": "no-store" },
  });
}

/* ---------- the credential of scripts/import-trip.mjs ---------- */
/** One at a time, for one import, stored hashed: meta.import_token = {hash, person, until, used?}, which authenticate() in
 *  worker/auth.js reads. While an import is unfinished a new one can be made to finish it. */
async function importToken(req, ctx) {
  const { db, params, now } = ctx;
  if (ctx.actor.role !== "owner") return answer(fail("owner_only"));
  const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const token = `${params.tripId}~${secret}`;
  const until = now + LIMITS.importMs;
  const hash = await sha256(new TextEncoder().encode(secret));
  const { actor, error } = callerNow(ctx); // from here on nothing waits
  if (error) return error;
  if (actor.role !== "owner") return answer(fail("owner_only"));
  if (!isFresh({ passkey_at: actor.passkeyAt }, now)) return answer(fail("passkey_needed"));
  if (hasPlaces(db) && !getMeta(db, "importing")) return answer(fail("exists", "this trip has places already"));
  setMeta(db, "import_token", JSON.stringify({ hash, person: actor.id, until }));
  return answer({ token, until });
}

const bearer = (req) => /^Bearer (\S+)$/.exec(req.headers.get("authorization") || "")?.[1];
/** Part of the object's daily purge. @param {DB} db @param {number} now */
export function purgeArchive(db, now) {
  for (const k of ["import_token", "exporting"]) if ((getJson(db, k)?.until ?? Infinity) <= now) setMeta(db, k, null);
}

/* ---------- in ---------- */
/**
 * Who is importing, looked up again: a function that answers {actor}, or {error: Response}. A batch takes a while to arrive,
 * and meanwhile the owner may have been signed out, the token ended or the trip deleted. Call it in the same synchronous
 * stretch as the write.
 */
async function importer(req, ctx) {
  const { db, now } = ctx;
  const secret = parseToken(bearer(req))?.secret;
  const hash = secret && (await sha256(new TextEncoder().encode(secret)));
  return () => {
    const p = hash && importOwner(db, hash, now);
    const at = !hash
      ? callerNow(ctx)
      : p
        ? { actor: { ...ctx.actor, id: p.id, name: p.name } }
        : { error: answer(fail("unauthorized")) };
    if (at.error) return at;
    const status = getMeta(db, "status");
    if (at.actor.role !== "owner") return { error: answer(fail("owner_only")) };
    return status === "active" ? at : { error: answer(fail(status === "deleted" ? "trip_deleted" : "read_only")) };
  };
}

async function importTrip(req, ctx) {
  const { db } = ctx;
  const who = await importer(req, ctx);
  if (ctx.actor.role !== "owner") return answer(fail("owner_only"));
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return answer(fail("too_large"));
  const body = await req.arrayBuffer();
  if (body.byteLength > MAX_BODY) return answer(fail("too_large"));
  const { actor, error } = who();
  if (error) return error;
  if ((req.headers.get("content-type") || "").startsWith("application/octet-stream"))
    return takePhotos(db, String(new URL(req.url).searchParams.get("key")), body, who);

  let b;
  try {
    b = JSON.parse(new TextDecoder().decode(body));
  } catch {
    b = null;
  }
  if (plain(b) && b.step === "cancel") {
    const r = cancel(db, b.key);
    if ("cancelled" in r && r.cancelled && !bearer(req)) setMeta(db, "import_token", null); // the owner gave it up: a script that still runs must not begin it anew
    if ("cancelled" in r && r.cancelled) ctx.broadcast({ type: "epoch" });
    return answer(r);
  }
  if (!plain(b) || typeof b.key !== "string" || !KEY.test(b.key))
    return answer(fail("invalid_argument", "key: the archive's fingerprint"));
  if (b.step === "begin") {
    const was = getMeta(db, "importing");
    const r = begin(db, actor, b, !!bearer(req), ctx.now);
    if (!was && getMeta(db, "importing")) ctx.broadcast({ type: "status", status: "active", importing: true }); // other phones stop offering edits
    return answer(r);
  }
  if (b.step === "docs") return answer(takeDocs(db, b, ctx.now));
  if (b.step === "history") return answer(takeHistory(db, b, ctx.now));
  if (b.step !== "finish") return answer(fail("invalid_argument", "unknown step"));
  const r = finish(db, actor, b, ctx.now);
  if ("fresh" in r && r.fresh) {
    ctx.broadcast({ type: "epoch" });
    ctx.broadcast({ type: "people" });
  }
  return answer("result" in r ? { ok: true, result: r.result } : r);
}

/** The running import, if it is of this archive. @param {DB} db @returns {Running | null} */
const running = (db, key) => {
  const s = getJson(db, "importing");
  return s?.key === key ? s : null;
};
const notRunning = () => fail("invalid_argument", "no import of this archive is running here");

/** Take the trip for this archive, and say what of it is here already. */
function begin(db, actor, { key, last, bytes }, byToken, at) {
  if (!Number.isSafeInteger(last) || last < 0 || last > LIMITS.number || !(bytes >= 0))
    return fail("invalid_argument", "last, bytes");
  const before = getJson(db, "imported");
  const run = getJson(db, "importing");
  let again = !!run?.again;
  if (!run) {
    const used = byToken && !!getJson(db, "import_token")?.used;
    const full = hasPlaces(db);
    again = before?.key === key;
    // Finished before: say so, with the counts of then. When its places are gone since, it is imported again.
    if (again && (full || used)) return { ok: true, done: true, alreadyImported: before.at, result: before.result };
    if (used) return fail("unauthorized"); // one import each
    if (full) return fail("exists", "this trip has places already: import into a new trip");
    // the photos still here from the last time are not sent again
    const here = again ? Number(/** @type {any} */ (db.all("SELECT COALESCE(SUM(size), 0) AS n FROM blobs")[0]).n) : 0;
    if (Number(getMeta(db, "bytes") || 0) + Math.max(0, bytes - here) > LIMITS.tripBytes) return fail("quota");
    db.tx(() => {
      // The archive's history keeps its ids, so what happened here so far moves behind it. Those document versions are not
      // the archive's: without a number nobody's edit is compared with them, and they can still be restored.
      const max = Number(/** @type {any} */ (db.all("SELECT COALESCE(MAX(id), 0) AS n FROM activity")[0]).n);
      // The second time that has been done: only what happened since loses its version numbers.
      const moved = again ? 0 : Math.max(last, max);
      if (again) db.run("UPDATE activity SET version = NULL WHERE id > ? AND col != 'people'", last);
      else db.run("UPDATE activity SET id = id + ?, version = CASE WHEN col = 'people' THEN version END", moved);
      // Its id, behind every row there is, also makes sure that a row added during the import (a sign-in) lands behind the archive's.
      const mark = Math.max(last, max) + (again ? 0 : max) + 1;
      const photos = Number(/** @type {any} */ (db.all("SELECT COALESCE(MAX(rowid), 0) AS n FROM blobs")[0]).n);
      db.run(
        "INSERT INTO activity (id, at, who_id, who, action, col, doc_id) VALUES (?, ?, ?, ?, 'import', 'trip', 'config')",
        mark,
        at,
        actor.id,
        actor.name,
      );
      addBytes(db, byteLength("{}"), { always: true }); // its empty list of changes
      setMeta(
        db,
        "importing",
        JSON.stringify({
          key,
          seq: Number(getMeta(db, "seq") || 0),
          last,
          mark,
          moved,
          photos,
          ...(before ? { before } : {}),
          ...(again ? { again } : {}),
        }),
      );
      setMeta(db, "imported", null);
    });
  } else if (run.key !== key)
    return fail("exists", "an import of another file was begun here: finish that one, or cancel it");
  return {
    ok: true,
    // the second time every row is offered, and takeHistory passes over those that are here
    history: again
      ? 0
      : /** @type {any} */ (db.all("SELECT COALESCE(MAX(id), 0) AS n FROM activity WHERE id <= ?", last)[0]).n,
    media: db.all("SELECT id FROM blobs").map((r) => r.id),
  };
}

/** Settings and the like that the trip had before the import replaced them, one row each. */
const WAS = "was:";
/** Undo an unfinished import, whatever of it has arrived. Repeating it changes nothing. key: only if it is of this archive.
 *  @param {DB} db @param {unknown} [key] */
function cancel(db, key) {
  const run = /** @type {Running | null} */ (getJson(db, "importing"));
  if (!run || (key !== undefined && key !== run.key)) return { ok: true, cancelled: false };
  if (run.mark === undefined)
    return fail("invalid_argument", "this import was begun by an older version: finish it, or use a new trip");
  db.tx(() => {
    db.run("DELETE FROM docs WHERE seq > ? AND col != 'meet'", run.seq);
    let seq = Number(getMeta(db, "seq") || 0);
    for (const r of /** @type {any[]} */ (db.all("SELECT k, v FROM meta WHERE substr(k, 1, ?) = ?", WAS.length, WAS))) {
      const d = JSON.parse(r.v);
      db.run(
        "INSERT INTO docs (col, id, data, version, updated_at, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, ?)",
        d.col,
        d.id,
        d.data,
        d.version,
        d.updated_at,
        d.deleted,
        ++seq,
      );
    }
    forgetWas(db);
    setMeta(db, "seq", seq);
    // The second time, the archive's history was here before, and stays.
    if (!run.again) db.run("DELETE FROM activity WHERE id <= ?", run.last);
    // Back to its own ids: an archive that was imported before finds its history there when it comes again.
    if (run.moved) db.run("UPDATE activity SET id = id - ?1 WHERE id > ?1 AND id < ?2", run.moved, run.mark);
    db.run("DELETE FROM activity WHERE id = ?", run.mark);
    db.run("DELETE FROM blobs WHERE rowid > ?", run.photos);
    setMeta(db, "importing", null);
    setMeta(db, "imported", run.before ? JSON.stringify(run.before) : null);
    setMeta(db, "bytes", countBytes(db));
    newEpoch(db); // phones that saw some of it drop it
  });
  return { ok: true, cancelled: true };
}
const forgetWas = (db) => db.run("DELETE FROM meta WHERE substr(k, 1, ?) = ?", WAS.length, WAS);

function takeDocs(db, { key, docs }, now) {
  const run = running(db, key);
  if (!run) return notRunning();
  if (!Array.isArray(docs) || docs.length > 1000) return fail("invalid_argument", "docs: a list, up to 1000");
  const rows = [];
  for (const d of docs) {
    if (!plain(d) || !ARCHIVED.includes(d.col) || typeof d.id !== "string")
      return fail("invalid_argument", "docs: {col, id, version, data}");
    if (d.data === null && d.deleted) {
      rows.push([d, null]);
      continue;
    }
    const r = cleanDoc(d.col, d.id, d.data);
    if ("status" in r) return { ...r, message: `${d.col}/${d.id}: ${r.message || r.error}` };
    rows.push([d, JSON.stringify(r.data)]);
  }
  return inBudget(db, () => {
    let seq = Number(getMeta(db, "seq") || 0);
    let added = 0;
    for (const [d, data] of rows) {
      const old = /** @type {any} */ (
        db.all(
          "SELECT col, id, data, version, updated_at, deleted, seq FROM docs WHERE col = ? AND id = ?",
          d.col,
          d.id,
        )[0]
      );
      if (old && old.seq > run.seq) continue; // sent before
      if (old) setMeta(db, `${WAS}${d.col}/${d.id}`, JSON.stringify(old)); // for cancel
      db.run(
        "INSERT OR REPLACE INTO docs (col, id, data, version, updated_at, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, ?)",
        d.col,
        d.id,
        data,
        version(d.version) || 1,
        time(d.updated_at, now),
        d.deleted ? 1 : 0,
        ++seq,
      );
      added += byteLength(data) - byteLength(old?.data);
    }
    setMeta(db, "seq", seq);
    addBytes(db, added);
    return { ok: true };
  });
}

const LATEST = 8.64e15; // the last moment a date can say
/** What a row changed, as [before, after]; anything else the app could not show. */
const pairs = (changes) =>
  Object.fromEntries(Object.entries(changes).filter(([, x]) => Array.isArray(x) && x.length === 2));
function takeHistory(db, { key, rows }, now) {
  const run = running(db, key);
  if (!run) return notRunning();
  if (!Array.isArray(rows) || rows.length > 1000) return fail("invalid_argument", "rows: a list, up to 1000");
  const good = (r) =>
    plain(r) &&
    Number.isSafeInteger(r.id) &&
    r.id > 0 &&
    r.id <= run.last &&
    Number.isSafeInteger(r.at) &&
    Math.abs(r.at) <= LATEST &&
    [r.who, r.action, r.col, r.doc_id].every((x) => typeof x === "string") &&
    r.col !== "people" &&
    plain(r.changes) &&
    (r.data === null || plain(r.data));
  const wrong = rows.find((r) => !good(r));
  if (wrong !== undefined) return fail("invalid_argument", `history row ${text(String(wrong?.id), 20)} is not right`);
  return inBudget(db, () => {
    let added = 0;
    for (const r of rows) {
      if (db.all("SELECT 1 FROM activity WHERE id = ?", r.id).length) continue;
      const pin = r.col === "meet";
      const changes = JSON.stringify(pin ? {} : pairs(r.changes));
      const data = r.data && !pin ? JSON.stringify(r.data) : null;
      db.run(
        "INSERT INTO activity (id, at, who_id, who, action, col, doc_id, name, changes, version, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        r.id,
        Math.min(Math.max(r.at, 0), now + 86_400_000),
        PERSON_ID.test(r.who_id) ? r.who_id : null,
        text(r.who, 100),
        text(r.action, 40),
        text(r.col, 40),
        text(r.doc_id, 200),
        typeof r.name === "string" ? text(r.name, 300) : null,
        changes,
        version(r.version),
        data,
      );
      added += byteLength(changes) + byteLength(data);
    }
    addBytes(db, added);
    return { ok: true };
  });
}

/** @param {DB} db @param {string} key @param {ArrayBuffer} body @param {Awaited<ReturnType<typeof importer>>} who */
async function takePhotos(db, key, body, who) {
  if (!running(db, key)) return answer(notRunning());
  let items;
  try {
    items = unpack(body);
  } catch {
    return answer(fail("invalid_argument", "photos: cut short"));
  }
  const rows = [];
  for (const { head, bytes } of items) {
    const type = imageType(bytes);
    if (!BLOB_ID.test(head.id) || !type || bytes.byteLength > MAX_FILE)
      return answer(
        fail("invalid_argument", `photo ${text(String(head.id), 40)}: not a JPEG, PNG or WebP picture, or too large`),
      );
    if (head.sha256 !== (await sha256(bytes)))
      return answer(fail("invalid_argument", `photo ${head.id}: damaged on the way`));
    rows.push({ id: head.id, type, at: time(head.created_at, Date.now()), bytes });
  }
  const { error } = who(); // the hashes took a moment
  if (error) return error;
  return answer(
    inBudget(db, () => {
      if (!running(db, key)) return notRunning(); // it ended while the hashes were made
      let added = 0;
      for (const { id, type, at, bytes } of rows) {
        if (db.all("SELECT 1 FROM blobs WHERE id = ?", id).length) continue;
        db.run(
          "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, ?, ?, ?, ?)",
          id,
          type,
          bytes.byteLength,
          at,
          bytes,
        );
        added += bytes.byteLength;
      }
      addBytes(db, added);
      return { ok: true };
    }),
  );
}

/** Check that everything arrived, bring in the people, and open the trip. */
function finish(db, actor, { key, people, docs, media, history }, now) {
  const run = running(db, key);
  const before = getJson(db, "imported");
  if (!run) return before?.key === key ? { result: before.result } : notRunning();
  if (
    ![people, docs, media].every(Array.isArray) ||
    people.length > 1000 ||
    !people.every((p) => plain(p) && PERSON_ID.test(p.id) && text(p.name, 100).trim() && ROLES.includes(p.role))
  )
    return fail("invalid_argument", "people, docs, media");
  const missing = (list, has) =>
    db
      .all(`SELECT value AS x FROM json_each(?) WHERE NOT EXISTS (${has}) LIMIT 5`, JSON.stringify(list))
      .map((r) => r.x);
  const lost = [
    ...missing(media, "SELECT 1 FROM blobs WHERE id = value"),
    ...missing(
      docs,
      `SELECT 1 FROM docs WHERE col = substr(value, 1, instr(value, '/') - 1) AND id = substr(value, instr(value, '/') + 1) AND seq > ${Number(run.seq)}`,
    ),
  ]; // (one from an earlier import doesn't count)
  const rows = count(db, "activity WHERE id <= ?", run.last);
  if (rows !== history) lost.push(`${rows} of ${history} history rows are here`);
  if (lost.length) return fail("invalid_argument", `not everything arrived: ${lost.join(", ")}`);

  return db.tx(() => {
    const owner = takePeople(db, actor.id, run, people, now);
    setMeta(db, "bytes", countBytes(db));
    const of = (col) => count(db, "docs WHERE col = ? AND deleted = 0", col);
    const result = {
      epoch: newEpoch(db),
      owner,
      bytes: Number(getMeta(db, "bytes")),
      places: of("places"),
      marks: of("marks"),
      languages: of("i18n"),
      docs: docs.length,
      history: rows,
      media: media.length,
      people: people.length,
    };
    const token = getJson(db, "import_token");
    if (token) setMeta(db, "import_token", JSON.stringify({ ...token, used: true })); // it can still ask for this answer again, no more
    setMeta(db, "importing", null);
    forgetWas(db);
    setMeta(db, "imported", JSON.stringify({ key, at: now, result }));
    return { result, fresh: true };
  });
}

/**
 * The person importing becomes the archive's owner (the first one in its list): their name, language and id, so that stays, marks and
 * history are theirs. The others come without a way in; another owner comes as an editor (being an owner takes a passkey),
 * an assistant as removed (it needs a new token).
 */
function takePeople(db, me, run, people, now) {
  const theirs = people.find((p) => p.role === "owner" && !p.removed);
  const taken = theirs && theirs.id !== me && db.all("SELECT 1 FROM people WHERE id = ?", theirs.id).length;
  if (theirs && !taken) {
    db.run(
      "UPDATE people SET id = ?, name = ?, lang = COALESCE(?, lang), created_at = MIN(created_at, ?) WHERE id = ?",
      theirs.id,
      text(theirs.name, 100).trim(),
      isLangCode(theirs.lang) ? theirs.lang : null,
      time(theirs.created_at, now),
      me,
    );
    for (const table of ["sessions", "passkeys", "invites"])
      db.run(`UPDATE ${table} SET person_id = ? WHERE person_id = ?`, theirs.id, me);
    db.run("UPDATE activity SET who_id = ? WHERE who_id = ? AND id > ?", theirs.id, me, run.last);
    db.run(
      "UPDATE activity SET doc_id = ? WHERE doc_id = ? AND col IN ('people', 'meet') AND id > ?",
      theirs.id,
      me,
      run.last,
    );
    db.run("UPDATE OR REPLACE docs SET id = ? WHERE col = 'meet' AND id = ?", theirs.id, me);
    const token = getJson(db, "import_token");
    if (token?.person === me) setMeta(db, "import_token", JSON.stringify({ ...token, person: theirs.id }));
  }
  for (const p of people) {
    if (p === theirs) continue;
    const removed = p.removed || p.role === "assistant" ? time(p.removed, now) || now : null;
    db.run(
      "INSERT OR IGNORE INTO people (id, name, role, lang, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)",
      p.id,
      text(p.name, 100).trim(),
      p.role === "owner" ? "editor" : p.role,
      isLangCode(p.lang) ? p.lang : "en",
      time(p.created_at, now),
      removed,
    );
  }
  return /** @type {{id: string, name: string}} */ (
    db.all("SELECT id, name FROM people WHERE id = ?", theirs && !taken ? theirs.id : me)[0]
  );
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET export": exportTrip, "POST import": importTrip, "POST import/token": importToken };
