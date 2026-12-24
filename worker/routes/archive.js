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
 * @typedef {import("../../lib/schema.js").Ctx} Ctx
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").Failure} Failure
 * @typedef {import("../../lib/archive.js").ArchivedPerson} ArchivedPerson
 */
/**
 * What the trip remembers of an import that has not finished (meta.importing).
 * @typedef {object} Running
 * @property {string} key the archive's fingerprint
 * @property {number} seq documents above it came with the import
 * @property {number} last the archive's newest history id
 * @property {number} [mark] the history row that says that an import began
 * @property {number} [moved] how far the trip's own history was moved
 * @property {number} [photos] the last photo (rowid) that was here already
 * @property {boolean} [again] this archive was imported here before, so its history may be here already
 * @property {any} [before] what meta.imported said
 */
import { BLOB_ID, LIMITS, PERSON_ID, ROLES, fail, isFresh, parseToken } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { ARCHIVED, BATCH, MAX_FILE, cleanDoc, imageType, pack, sha256, unpack } from "../../lib/archive.js";
import { DAY_MS, isObject } from "../../lib/util.js";
import { callerNow } from "../http.js";
import { newToken, randomText, sha256 as sha256OfText } from "../tokens.js";
import { addBytes, byteLength, countBytes, getMeta, inBudget, newEpoch, setMeta } from "../trip/db.js";
import { importOwner } from "../trip/people.js";

const MAX_BODY = 12_000_000;
const MAX_ITEMS = 1000; // documents, history rows or people in one request
const KEY = /^[0-9a-f]{64}$/;
const LATEST = 8.64e15; // the last moment a date can say

const time = (value, otherwise) => (Number.isSafeInteger(value) && value >= 0 ? value : otherwise);
/** A document's version, unless it is so high that counting on from it would go wrong. */
const version = (value) => (Number.isSafeInteger(value) && value > 0 && value <= LIMITS.number ? value : null);
const text = (value, max) => (typeof value === "string" ? value.slice(0, max) : "");

/** Unlike answer() in worker/http.js: here the body of an error has its status too. */
const answer = (result) =>
  Response.json(result, { status: result.error ? result.status : 200, headers: { "Cache-Control": "no-store" } });
const refuse = (error, message) => answer(fail(error, message));

/** A meta value that is JSON, or null. @param {DB} db @param {string} k */
const getJson = (db, k) => JSON.parse(getMeta(db, k) || "null");
/** The one number that a query named n gives. @param {DB} db @param {string} sql @param {unknown[]} args */
const numberOf = (db, sql, ...args) => Number(/** @type {any} */ (db.all(sql, ...args)[0]).n);
/** How many rows there are. @param {DB} db @param {string} from a table and a condition @param {unknown[]} args */
const count = (db, from, ...args) => numberOf(db, `SELECT COUNT(*) AS n FROM ${from}`, ...args);
const hasPlaces = (db) => count(db, "docs WHERE col = 'places' AND deleted = 0") > 0;

/* ---------- out ---------- */
/** The passkey is asked for at the start; the same device may then take its time over the photos.
 *  @param {Request} req @param {Ctx} ctx */
function exportTrip(req, ctx) {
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

/** Everything but the history and the photos themselves. @param {Ctx} ctx */
function exportStart({ db, actor, now }) {
  const docs = /** @type {any[]} */ (
    db.all(
      `SELECT col, id, version, updated_at, deleted, data FROM docs
       WHERE col IN (${ARCHIVED.map(() => "?").join(", ")}) ORDER BY col DESC, id`,
      ...ARCHIVED,
    )
  );
  const people = /** @type {any[]} */ (
    db.all("SELECT id, name, role, lang, created_at, revoked_at FROM people ORDER BY id != ?, created_at, id", actor.id)
  );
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
function historyPage(db, after, to) {
  if (!Number.isSafeInteger(after) || !Number.isSafeInteger(to)) return refuse("invalid_argument");
  const which = "FROM activity WHERE id > ? AND id <= ? AND col != 'people' ORDER BY id";
  const sizes = /** @type {any[]} */ (
    db.all(`SELECT LENGTH(changes) + COALESCE(LENGTH(data), 0) AS n ${which} LIMIT ?`, after, to, BATCH.rows)
  );
  let size = 0;
  let fitting = 0;
  for (const row of sizes) {
    if (fitting && size + row.n > BATCH.bytes) break;
    size += row.n;
    fitting++;
  }
  const rows = /** @type {any[]} */ (
    db.all(
      `SELECT id, at, who_id, who, action, col, doc_id, name, version, changes, data ${which} LIMIT ?`,
      after,
      to,
      fitting,
    )
  );
  // changes and data are JSON already, so they are put into the line as they are
  const line = ({ changes, data, ...rest }) => {
    const isPin = rest.col === "meet"; // where someone was stays behind
    const start = JSON.stringify(rest).slice(0, -1);
    return `${start},"changes":${(!isPin && changes) || "{}"},"data":${(!isPin && data) || "null"}}\n`;
  };
  return new Response(rows.map(line).join(""), {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** These photos, as many as fit in one answer. One that is gone is left out. */
function photosPage(db, ids) {
  if (ids.length > BATCH.media || !ids.every((id) => BLOB_ID.test(id))) return refuse("invalid_argument");
  const items = [];
  let total = 0;
  for (const id of ids) {
    const size = /** @type {any} */ (db.all("SELECT size FROM blobs WHERE id = ?", id)[0])?.size;
    if (size === undefined) continue;
    if (items.length && total + size > BATCH.bytes) break;
    const { data } = /** @type {any} */ (db.all("SELECT data FROM blobs WHERE id = ?", id)[0]);
    items.push({ head: { id }, bytes: new Uint8Array(data) });
    total += size;
  }
  return new Response(pack(items), {
    headers: { "content-type": "application/octet-stream", "Cache-Control": "no-store" },
  });
}

/* ---------- the credential of scripts/import-trip.mjs ---------- */
/** One at a time, for one import, stored hashed: meta.import_token = {hash, person, until, used?}, which authenticate() in
 *  worker/auth.js reads. While an import is unfinished a new one can be made to finish it. @param {Request} _req @param {Ctx} ctx */
async function importToken(_req, ctx) {
  const { db, params, now } = ctx;
  if (ctx.actor.role !== "owner") return refuse("owner_only");
  const until = now + LIMITS.importMs;
  const { token, hash } = await newToken(params.tripId, randomText(32));
  const { actor, error } = callerNow(ctx); // from here on nothing waits
  if (error) return error;
  if (actor.role !== "owner") return refuse("owner_only");
  if (!isFresh({ passkey_at: actor.passkeyAt }, now)) return refuse("passkey_needed");
  if (hasPlaces(db) && !getMeta(db, "importing")) return refuse("exists", "this trip has places already");
  setMeta(db, "import_token", JSON.stringify({ hash, person: actor.id, until }));
  return answer({ token, until });
}

/** The import token of a request, or undefined: then it is the owner's own device. */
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
  const hash = secret && (await sha256OfText(secret));
  const byToken = () => {
    const person = importOwner(db, hash, now);
    if (!person) return { error: refuse("unauthorized") };
    return { actor: { ...ctx.actor, id: person.id, name: person.name } };
  };
  return () => {
    const caller = hash ? byToken() : callerNow(ctx);
    if (caller.error) return caller;
    const status = getMeta(db, "status");
    if (caller.actor.role !== "owner") return { error: refuse("owner_only") };
    if (status === "active") return caller;
    return { error: refuse(status === "deleted" ? "trip_deleted" : "read_only") };
  };
}

/** POST import: one step of an import, or some photos. @param {Request} req @param {Ctx} ctx */
async function importTrip(req, ctx) {
  const { db, now } = ctx;
  const importerNow = await importer(req, ctx);
  if (ctx.actor.role !== "owner") return refuse("owner_only");
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return refuse("too_large");
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_BODY) return refuse("too_large");
  const { actor, error } = importerNow();
  if (error) return error;
  if ((req.headers.get("content-type") || "").startsWith("application/octet-stream"))
    return takePhotos(db, String(new URL(req.url).searchParams.get("key")), bytes, importerNow);

  const body = parseBody(bytes);
  const hasToken = !!bearer(req);
  if (body?.step === "cancel") return cancelStep(ctx, body, hasToken);
  if (!body || typeof body.key !== "string" || !KEY.test(body.key))
    return refuse("invalid_argument", "key: the archive's fingerprint");
  switch (body.step) {
    case "begin":
      return beginStep(ctx, actor, body, hasToken);
    case "docs":
      return answer(takeDocs(db, body, now));
    case "history":
      return answer(takeHistory(db, body, now));
    case "finish":
      return finishStep(ctx, actor, body);
  }
  return refuse("invalid_argument", "unknown step");
}
/** The JSON object in a body, or null. */
function parseBody(bytes) {
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes));
    return isObject(body) ? body : null;
  } catch {
    return null;
  }
}

/* The steps that the open apps hear of. */
function cancelStep({ db, broadcast }, { key }, hasToken) {
  const result = cancel(db, key);
  if ("cancelled" in result && result.cancelled) {
    if (!hasToken) setMeta(db, "import_token", null); // the owner gave it up: a script that still runs must not begin it anew
    broadcast({ type: "epoch" });
  }
  return answer(result);
}
function beginStep({ db, broadcast, now }, actor, body, hasToken) {
  const wasImporting = getMeta(db, "importing");
  const result = begin(db, actor, body, hasToken, now);
  if (!wasImporting && getMeta(db, "importing")) broadcast({ type: "status", status: "active", importing: true }); // other phones stop offering edits
  return answer(result);
}
function finishStep({ db, broadcast, now }, actor, body) {
  const finished = finish(db, actor, body, now);
  if (!("result" in finished)) return answer(finished);
  if (finished.fresh) {
    broadcast({ type: "epoch" });
    broadcast({ type: "people" });
  }
  return answer({ ok: true, result: finished.result });
}

/** The running import, if it is of this archive. @param {DB} db @param {string} key @returns {Running | null} */
const running = (db, key) => {
  const run = getJson(db, "importing");
  return run?.key === key ? run : null;
};
const notRunning = () => fail("invalid_argument", "no import of this archive is running here");

/** Take the trip for this archive, and say what of it is here already.
 *  @param {DB} db @param {Actor} actor @param {{key: string, last: number, bytes: number}} archive last: its newest history id;
 *  bytes: the space it needs @param {boolean} hasToken it comes with an import token @param {number} now */
function begin(db, actor, { key, last, bytes }, hasToken, now) {
  if (!Number.isSafeInteger(last) || last < 0 || last > LIMITS.number || !(bytes >= 0))
    return fail("invalid_argument", "last, bytes");
  const before = getJson(db, "imported");
  const run = /** @type {Running | null} */ (getJson(db, "importing"));
  if (run && run.key !== key)
    return fail("exists", "an import of another file was begun here: finish that one, or cancel it");
  const again = run ? !!run.again : before?.key === key;
  if (!run) {
    const isUsed = hasToken && !!getJson(db, "import_token")?.used;
    const isFull = hasPlaces(db);
    // Finished before: say so, with the counts of then. When its places are gone since, it is imported again.
    if (again && (isFull || isUsed)) return { ok: true, done: true, alreadyImported: before.at, result: before.result };
    if (isUsed) return fail("unauthorized"); // one import each
    if (isFull) return fail("exists", "this trip has places already: import into a new trip");
    // the photos still here from the last time are not sent again
    const alreadyHere = again ? numberOf(db, "SELECT COALESCE(SUM(size), 0) AS n FROM blobs") : 0;
    if (Number(getMeta(db, "bytes") || 0) + Math.max(0, bytes - alreadyHere) > LIMITS.tripBytes) return fail("quota");
    db.tx(() => markBegun(db, actor, { key, last, again, before, now }));
  }
  return {
    ok: true,
    // the second time every row is offered, and takeHistory passes over those that are here
    history: again ? 0 : numberOf(db, "SELECT COALESCE(MAX(id), 0) AS n FROM activity WHERE id <= ?", last),
    media: db.all("SELECT id FROM blobs").map((row) => row.id),
  };
}
/** Make place for the archive's history, and note what cancelling needs. Call it in a transaction. */
function markBegun(db, actor, { key, last, again, before, now }) {
  // The archive's history keeps its ids, so what happened here so far moves behind it. Those document versions are not
  // the archive's: without a number nobody's edit is compared with them, and they can still be restored.
  const newest = numberOf(db, "SELECT COALESCE(MAX(id), 0) AS n FROM activity");
  // The second time that has been done: only what happened since loses its version numbers.
  const moved = again ? 0 : Math.max(last, newest);
  if (again) db.run("UPDATE activity SET version = NULL WHERE id > ? AND col != 'people'", last);
  else db.run("UPDATE activity SET id = id + ?, version = CASE WHEN col = 'people' THEN version END", moved);
  // Its id, behind every row there is, also makes sure that a row added during the import (a sign-in) lands behind the archive's.
  const mark = Math.max(last, newest) + (again ? 0 : newest) + 1;
  const photos = numberOf(db, "SELECT COALESCE(MAX(rowid), 0) AS n FROM blobs");
  db.run(
    `INSERT INTO activity (id, at, who_id, who, action, col, doc_id)
     VALUES (?, ?, ?, ?, 'import', 'trip', 'config')`,
    mark,
    now,
    actor.id,
    actor.name,
  );
  addBytes(db, byteLength("{}"), { always: true }); // its empty list of changes
  /** @type {Running} */
  const run = {
    key,
    seq: Number(getMeta(db, "seq") || 0),
    last,
    mark,
    moved,
    photos,
    ...(before ? { before } : {}),
    ...(again ? { again } : {}),
  };
  setMeta(db, "importing", JSON.stringify(run));
  setMeta(db, "imported", null);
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
    const replaced = /** @type {any[]} */ (db.all("SELECT v FROM meta WHERE substr(k, 1, ?) = ?", WAS.length, WAS));
    for (const row of replaced) {
      const doc = JSON.parse(row.v);
      db.run(
        "INSERT INTO docs (col, id, data, version, updated_at, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, ?)",
        doc.col,
        doc.id,
        doc.data,
        doc.version,
        doc.updated_at,
        doc.deleted,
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

/** The step "docs": some of the archive's documents. */
function takeDocs(db, { key, docs }, now) {
  const run = running(db, key);
  if (!run) return notRunning();
  if (!Array.isArray(docs) || docs.length > MAX_ITEMS)
    return fail("invalid_argument", `docs: a list, up to ${MAX_ITEMS}`);
  const checked = [];
  for (const doc of docs) {
    if (!isObject(doc) || !ARCHIVED.includes(doc.col) || typeof doc.id !== "string")
      return fail("invalid_argument", "docs: {col, id, version, data}");
    if (doc.data === null && doc.deleted) {
      checked.push([doc, null]);
      continue;
    }
    const cleaned = cleanDoc(doc.col, doc.id, doc.data);
    if ("status" in cleaned)
      return { ...cleaned, message: `${doc.col}/${doc.id}: ${cleaned.message || cleaned.error}` };
    checked.push([doc, JSON.stringify(cleaned.data)]);
  }
  return inBudget(db, () => {
    let seq = Number(getMeta(db, "seq") || 0);
    let added = 0;
    for (const [doc, data] of checked) {
      const { col, id } = doc;
      const old = /** @type {any} */ (
        db.all("SELECT col, id, data, version, updated_at, deleted, seq FROM docs WHERE col = ? AND id = ?", col, id)[0]
      );
      if (old && old.seq > run.seq) continue; // sent before
      if (old) setMeta(db, `${WAS}${col}/${id}`, JSON.stringify(old)); // for cancel
      db.run(
        "INSERT OR REPLACE INTO docs (col, id, data, version, updated_at, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, ?)",
        col,
        id,
        data,
        version(doc.version) || 1,
        time(doc.updated_at, now),
        doc.deleted ? 1 : 0,
        ++seq,
      );
      added += byteLength(data) - byteLength(old?.data);
    }
    setMeta(db, "seq", seq);
    addBytes(db, added);
    return { ok: true };
  });
}

/** What a row changed, as [before, after]; anything else the app could not show. */
const onlyPairs = (changes) =>
  Object.fromEntries(Object.entries(changes).filter(([, pair]) => Array.isArray(pair) && pair.length === 2));
/** Whether a history row can be stored. last: the archive's newest id. */
const isHistoryRow = (row, last) =>
  isObject(row) &&
  Number.isSafeInteger(row.id) &&
  row.id > 0 &&
  row.id <= last &&
  Number.isSafeInteger(row.at) &&
  Math.abs(row.at) <= LATEST &&
  [row.who, row.action, row.col, row.doc_id].every((value) => typeof value === "string") &&
  row.col !== "people" &&
  isObject(row.changes) &&
  (row.data === null || isObject(row.data));

/** The step "history": some of the archive's history rows. */
function takeHistory(db, { key, rows }, now) {
  const run = running(db, key);
  if (!run) return notRunning();
  if (!Array.isArray(rows) || rows.length > MAX_ITEMS)
    return fail("invalid_argument", `rows: a list, up to ${MAX_ITEMS}`);
  const wrong = rows.find((row) => !isHistoryRow(row, run.last));
  if (wrong !== undefined) return fail("invalid_argument", `history row ${text(String(wrong?.id), 20)} is not right`);
  return inBudget(db, () => {
    let added = 0;
    for (const row of rows) {
      if (db.all("SELECT 1 FROM activity WHERE id = ?", row.id).length) continue;
      const isPin = row.col === "meet";
      const changes = JSON.stringify(isPin ? {} : onlyPairs(row.changes));
      const data = row.data && !isPin ? JSON.stringify(row.data) : null;
      db.run(
        `INSERT INTO activity (id, at, who_id, who, action, col, doc_id, name, changes, version, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        row.id,
        Math.min(Math.max(row.at, 0), now + DAY_MS),
        PERSON_ID.test(row.who_id) ? row.who_id : null,
        text(row.who, 100),
        text(row.action, 40),
        text(row.col, 40),
        text(row.doc_id, 200),
        typeof row.name === "string" ? text(row.name, 300) : null,
        changes,
        version(row.version),
        data,
      );
      added += byteLength(changes) + byteLength(data);
    }
    addBytes(db, added);
    return { ok: true };
  });
}

/** Some of the archive's photos, packed. @param {DB} db @param {string} key @param {ArrayBuffer} packed
 *  @param {Awaited<ReturnType<typeof importer>>} importerNow */
async function takePhotos(db, key, packed, importerNow) {
  if (!running(db, key)) return answer(notRunning());
  let items;
  try {
    items = unpack(packed);
  } catch {
    return refuse("invalid_argument", "photos: cut short");
  }
  const photos = [];
  for (const { head, bytes } of items) {
    const type = imageType(bytes);
    if (!BLOB_ID.test(head.id) || !type || bytes.byteLength > MAX_FILE)
      return refuse(
        "invalid_argument",
        `photo ${text(String(head.id), 40)}: not a JPEG, PNG or WebP picture, or too large`,
      );
    if (head.sha256 !== (await sha256(bytes)))
      return refuse("invalid_argument", `photo ${head.id}: damaged on the way`);
    photos.push({ id: head.id, type, createdAt: time(head.created_at, Date.now()), bytes });
  }
  const { error } = importerNow(); // the hashes took a moment
  if (error) return error;
  const stored = inBudget(db, () => {
    if (!running(db, key)) return notRunning(); // it ended while the hashes were made
    let added = 0;
    for (const { id, type, createdAt, bytes } of photos) {
      if (db.all("SELECT 1 FROM blobs WHERE id = ?", id).length) continue;
      db.run(
        "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, ?, ?, ?, ?)",
        id,
        type,
        bytes.byteLength,
        createdAt,
        bytes,
      );
      added += bytes.byteLength;
    }
    addBytes(db, added);
    return { ok: true };
  });
  return answer(stored);
}

const isPersonList = (people) =>
  people.length <= MAX_ITEMS &&
  people.every(
    (person) =>
      isObject(person) && PERSON_ID.test(person.id) && text(person.name, 100).trim() && ROLES.includes(person.role),
  );

/** The step "finish": check that everything arrived, bring in the people, and open the trip. docs ("<col>/<id>") and media:
 *  the ids of all there are; history: how many rows. Returns {result}; fresh: it finished just now, not before.
 *  @param {DB} db @param {Actor} actor @param {any} body @param {number} now
 *  @returns {{result: any, fresh?: true} | Failure} */
function finish(db, actor, { key, people, docs, media, history }, now) {
  const run = running(db, key);
  const before = getJson(db, "imported");
  if (!run) return before?.key === key ? { result: before.result } : notRunning();
  if (![people, docs, media].every(Array.isArray) || !isPersonList(people))
    return fail("invalid_argument", "people, docs, media");
  const historyHere = count(db, "activity WHERE id <= ?", run.last);
  const lost = notArrived(db, run, { docs, media });
  if (historyHere !== history) lost.push(`${historyHere} of ${history} history rows are here`);
  if (lost.length) return fail("invalid_argument", `not everything arrived: ${lost.join(", ")}`);

  return db.tx(() => {
    const owner = takePeople(db, actor.id, run, people, now);
    setMeta(db, "bytes", countBytes(db));
    const countOf = (col) => count(db, "docs WHERE col = ? AND deleted = 0", col);
    const result = {
      epoch: newEpoch(db),
      owner,
      bytes: Number(getMeta(db, "bytes")),
      places: countOf("places"),
      marks: countOf("marks"),
      languages: countOf("i18n"),
      docs: docs.length,
      history: historyHere,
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
/** Photos and documents that should be here and are not: the first five of each. */
function notArrived(db, run, { docs, media }) {
  const missing = (ids, find) =>
    db
      .all(`SELECT value AS id FROM json_each(?) WHERE NOT EXISTS (${find}) LIMIT 5`, JSON.stringify(ids))
      .map((row) => row.id);
  return [
    ...missing(media, "SELECT 1 FROM blobs WHERE id = value"),
    // (one from an earlier import doesn't count)
    ...missing(
      docs,
      `SELECT 1 FROM docs
       WHERE col = substr(value, 1, instr(value, '/') - 1) AND id = substr(value, instr(value, '/') + 1)
         AND seq > ${Number(run.seq)}`,
    ),
  ];
}

/**
 * The person importing becomes the archive's owner (the first one in its list): their name, language and id, so that stays, marks and
 * history are theirs. The others come without a way in; another owner comes as an editor (being an owner takes a passkey),
 * an assistant as removed (it needs a new token). Returns who the importing person now is.
 * @param {DB} db @param {string} importerId @param {Running} run @param {ArchivedPerson[]} people @param {number} now
 */
function takePeople(db, importerId, run, people, now) {
  const owner = people.find((person) => person.role === "owner" && !person.removed);
  const isTaken = owner && owner.id !== importerId && db.all("SELECT 1 FROM people WHERE id = ?", owner.id).length > 0;
  const becomesOwner = owner && !isTaken;
  if (becomesOwner) becomePerson(db, importerId, run, owner, now);
  for (const person of people) {
    if (person === owner) continue;
    const isRemoved = person.removed || person.role === "assistant";
    db.run(
      "INSERT OR IGNORE INTO people (id, name, role, lang, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)",
      person.id,
      text(person.name, 100).trim(),
      person.role === "owner" ? "editor" : person.role,
      isLangCode(person.lang) ? person.lang : "en",
      time(person.created_at, now),
      isRemoved ? time(person.removed, now) || now : null,
    );
  }
  return /** @type {{id: string, name: string}} */ (
    db.all("SELECT id, name FROM people WHERE id = ?", becomesOwner ? owner.id : importerId)[0]
  );
}
/** Give the person importing the id, name and language of a person of the archive, everywhere in the trip.
 *  @param {DB} db @param {string} importerId @param {Running} run @param {ArchivedPerson} person @param {number} now */
function becomePerson(db, importerId, run, person, now) {
  db.run(
    `UPDATE people SET id = ?, name = ?, lang = COALESCE(?, lang), created_at = MIN(created_at, ?)
     WHERE id = ?`,
    person.id,
    text(person.name, 100).trim(),
    isLangCode(person.lang) ? person.lang : null,
    time(person.created_at, now),
    importerId,
  );
  for (const table of ["sessions", "passkeys", "invites"])
    db.run(`UPDATE ${table} SET person_id = ? WHERE person_id = ?`, person.id, importerId);
  db.run("UPDATE activity SET who_id = ? WHERE who_id = ? AND id > ?", person.id, importerId, run.last);
  db.run(
    "UPDATE activity SET doc_id = ? WHERE doc_id = ? AND col IN ('people', 'meet') AND id > ?",
    person.id,
    importerId,
    run.last,
  );
  db.run("UPDATE OR REPLACE docs SET id = ? WHERE col = 'meet' AND id = ?", person.id, importerId);
  const token = getJson(db, "import_token");
  if (token?.person === importerId) setMeta(db, "import_token", JSON.stringify({ ...token, person: person.id }));
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET export": exportTrip, "POST import": importTrip, "POST import/token": importToken };
