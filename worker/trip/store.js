// The one write path of a trip: the app's routes and the connector all change documents through write(). Synchronous, no
// I/O besides db. One transaction applies the change, adds the history row and moves seq and bytes. docs/CONTRACTS.md, "Writing".
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {import("../../lib/schema.js").Collection} Collection
 * @typedef {import("../../lib/schema.js").Doc} Doc
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").WriteRequest} WriteRequest
 * @typedef {import("../../lib/schema.js").Written & {replayed?: true}} Written
 * @typedef {import("../../lib/schema.js").Failure} Failure
 * @typedef {{data: string | null, version: number, seq: number, deleted: number}} Row
 */
import {
  COLLECTIONS,
  LIMITS,
  OP_ID,
  PEOPLE_LISTS,
  SERVER_FIELDS,
  checkDoc,
  checkWrite,
  conflicts,
  fail,
  WHO_SET,
  parseCommentId,
  parseMarkId,
  placeContext,
  writeRefusal,
} from "../../lib/schema.js";
import { applyPatch } from "../../lib/merge.js";
import { DAY_MS } from "../../lib/util.js";
import { addBytes, byteLength, getMeta, inBudget, lockedBecause, setMeta } from "./db.js";

const MODES = ["create", "set", "patch", "delete", "restore"];

/* ---------- reading ---------- */
/** The row, deleted or not. Undefined: there never was one. @param {DB} db @param {string} col @param {string} id */
const rowOf = (db, col, id) =>
  /** @type {Row | undefined} */ (
    db.all("SELECT data, version, seq, deleted FROM docs WHERE col = ? AND id = ?", col, id)[0]
  );
/** The document in a row, null when it is deleted. @param {Row | undefined} row @returns {Doc | null} */
const dataOf = (row) => (row && !row.deleted && row.data ? JSON.parse(row.data) : null);

/** A document, or null when there is none or it is deleted.
 *  @param {DB} db @param {Collection} col @param {string} id @returns {import("../../lib/schema.js").ReadResult} */
export function read(db, col, id) {
  const row = rowOf(db, col, id);
  const data = dataOf(row);
  return row && data ? { data, version: row.version, seq: row.seq } : null;
}

/** All documents of a collection, without deleted ones.
 *  @param {DB} db @param {Collection} col @returns {{id: string, data: Doc, version: number, seq: number}[]} */
export const list = (db, col) =>
  /** @type {any[]} */ (
    db.all("SELECT id, data, version, seq FROM docs WHERE col = ? AND deleted = 0 ORDER BY id", col)
  ).map((row) => ({ id: row.id, data: JSON.parse(row.data), version: row.version, seq: row.seq }));

/* ---------- history ---------- */
const SHOWN = 300; // characters of a value that a history row shows
/** A value as a history row shows it: a long one becomes the start of its text. */
const shorten = (value) => {
  if (value === undefined) return null;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > SHOWN ? text.slice(0, SHOWN) + "…" : value;
};
/** {field: [before, after]}, long values cut (the whole document is in the history row's snapshot). Lists of people, at
 *  most 60 ids, stay whole, so that the history can say who was added or taken off. */
function diff(prev, next) {
  /** @type {Record<string, [unknown, unknown]>} */
  const out = {};
  const shown = (field, value) => (PEOPLE_LISTS.includes(field) ? (value ?? null) : shorten(value));
  for (const field of new Set([...Object.keys(prev || {}), ...Object.keys(next || {})])) {
    const before = prev?.[field];
    const after = next?.[field];
    if (SERVER_FIELDS.includes(field) || JSON.stringify(before) === JSON.stringify(after)) continue;
    out[field] = [shown(field, before), shown(field, after)];
  }
  return out;
}
/** What the history calls a document. A mark or comment is called by its place. ("Trip info" was "Trip brief" in older rows.) */
function nameOf(db, col, id, doc) {
  const of = col === "marks" ? parseMarkId(id) : col === "comments" ? parseCommentId(id) : null;
  if (of) return String(read(db, "places", of.placeId)?.data.name || id);
  return String(doc?.name || (col === "trip" && id === "brief" ? "Trip info" : id));
}

/* ---------- writing ---------- */
/**
 * Create, replace, patch, delete or restore one document. A write already done (same opId and document) answers with the document as it
 * is now and `replayed: true`; that and action "none" are not to be broadcast.
 * @param {DB} db @param {WriteRequest} req @returns {Written | Failure}
 */
export const write = (db, req) => inBudget(db, () => apply(db, req));

/** Everything that refuses does so before the first change, except the budget, which throws.
 *  @param {DB} db @param {WriteRequest} req @param {Record<string, [unknown, unknown]>} [notes] more for the history row
 *  @returns {Written | Failure} */
function apply(db, { actor, col, id, mode, body = null, opId, baseVersion }, notes = {}) {
  const answered = answerAtOnce(db, { col, id, mode, opId, baseVersion });
  if (answered) return answered;

  const needsConfig = (col === "places" && mode !== "delete") || actor.role === "assistant";
  const config = needsConfig ? read(db, "trip", "config")?.data : null;
  const checked = checkWrite(col, id, mode, body, col === "places" ? placeContext(config) : {});
  if (checked.error !== undefined) return /** @type {Failure} */ (checked);
  let sent = /** @type {{body: Doc | null}} */ (checked).body;
  // An old version of the settings also says what assistants were allowed then. One that puts it back leaves that as it is.
  if (mode === "restore" && actor.role === "assistant" && col === "trip" && sent) {
    const { assistant: _allowed, ...others } = sent;
    sent = others;
  }

  const row = rowOf(db, col, id);
  const prev = dataOf(row);
  const refused = refusal(db, { actor, col, id, mode, sent, baseVersion, config, row, prev });
  if (refused) return refused;

  const now = Date.now();
  const next = mode === "delete" ? null : nextDoc({ actor, col, id, mode, sent, prev, now });
  const wrong = next && checkDoc(col, id, next, { mode, patch: mode === "patch" ? sent : null });
  if (wrong) return wrong;

  const changes = diff(prev, next);
  const nothingThere = !prev && !next; // a delete of what is gone already
  const unchanged = prev && next && !Object.keys(changes).length;
  if (nothingThere || unchanged) {
    remember(db, opId, now, { action: "none", col, id }); // sent again later, it must not undo what others did meanwhile
    return {
      ok: true,
      action: "none",
      seq: row?.seq || 0,
      version: row?.version || 0,
      data: prev,
      changes: {},
    };
  }
  const action = actionOf(mode, prev, next);
  const undeleted = mode === "restore" && row?.deleted ? { undeleted: [null, true] } : {};
  const saved = save(db, {
    actor,
    col,
    id,
    action,
    row,
    prev,
    next,
    changes,
    notes: { ...notes, ...undeleted },
    now,
  });
  remember(db, opId, now, { action, col, id });
  return {
    ok: true,
    action,
    seq: saved.seq,
    version: saved.version,
    data: next,
    changes: saved.changes,
  };
}

/** What can be said before looking at the document: the request is wrong, it was done already, or the trip takes no
 *  changes. Null: go on. @param {DB} db @param {Pick<WriteRequest, "col" | "id" | "mode" | "opId" | "baseVersion">} req */
function answerAtOnce(db, { col, id, mode, opId, baseVersion }) {
  if (!MODES.includes(mode)) return fail("invalid_argument", "unknown mode");
  if (opId != null) {
    if (typeof opId !== "string" || !OP_ID.test(opId))
      return fail("invalid_argument", "x-op-id: 8 to 64 letters and digits");
    const done = replay(db, opId, col, id);
    if (done) return done;
  }
  if (baseVersion != null && !(Number.isInteger(baseVersion) && baseVersion >= 0))
    return fail("invalid_argument", "x-base-version: a version number");
  const locked = lockedBecause(db);
  return locked ? fail(locked) : null;
}

/** Why this actor can't make this change to the document as it is now, or null. sent: what was sent, checked. row and
 *  prev: the document now. @returns {Failure | null} */
function refusal(db, { actor, col, id, mode, sent, baseVersion, config, row, prev }) {
  const version = row?.version || 0;
  const current = { data: prev, version, seq: row?.seq || 0 };
  const langs = actor.role === "member" ? tripLangs(db) : null;
  const allow = /** @type {any} */ (config)?.assistant;
  const deleted = !!row?.deleted;
  const asksWhose =
    actor.role === "editor" && col === "places" && (mode === "delete" || (mode === "restore" && deleted));
  const theirs = asksWhose && isTheirs(db, actor, id, deleted);
  const refused = writeRefusal(actor, { col, id, mode, body: sent, deleted, theirs, allow, langs });
  if (refused) return refused;
  if (mode === "create" && prev) return fail("exists", undefined, { current });
  if (mode === "patch" && !prev && col === "places") return fail("not_found"); // an edit must not bring a deleted place back as a ghost
  if (baseVersion == null || baseVersion === version) return null;
  const base = versionOf(db, col, id, baseVersion);
  return conflicts(col, id, { mode, body: sent, base, current: prev })
    ? fail("conflict", undefined, { current })
    : null;
}
/** Whether this person added the place, and if it is deleted, deleted it themselves. The history says so: the place's own
 *  `by` is a field that anyone who edits can write. Rows without a version are of the time before an import: that place had
 *  the same id, but is another one. @param {DB} db */
function isTheirs(db, actor, id, deleted) {
  const lastWho = (action) =>
    db.all(
      "SELECT who_id FROM activity WHERE col = 'places' AND doc_id = ? AND action = ? AND version IS NOT NULL ORDER BY id DESC LIMIT 1",
      id,
      action,
    )[0]?.who_id;
  return lastWho("create") === actor.id && (!deleted || lastWho("delete") === actor.id);
}
/** The languages of the trip: English and its own. @param {DB} db */
const tripLangs = (db) => [
  "en",
  ...db.all("SELECT id FROM docs WHERE col = 'i18n' AND deleted = 0").map((row) => String(row.id)),
];

/** The document as it will be. @returns {Doc} */
function nextDoc({ actor, col, id, mode, sent, prev, now }) {
  const next = mode === "patch" ? applyPatch(prev, sent) : { ...sent };
  // replacing the settings must not drop what the owner allows assistants either
  if (actor.role === "assistant" && col === "trip" && id === "config" && prev?.assistant)
    next.assistant = prev.assistant;
  if (col === "comments") next.at = prev?.at ?? Math.min(sent.at ?? now, now); // (written offline: when it was written)
  if (col === "places") noteWho(actor, prev, next);
  if (col !== "marks" && col !== "comments" && col !== "meet")
    Object.assign(next, { updatedAt: now, updatedBy: actor.name });
  return next;
}

/** Who switched on a place's star, or its "we've been here". It stays theirs until it is switched off. */
function noteWho(actor, prev, next) {
  for (const [field, who] of Object.entries(WHO_SET)) {
    const by = prev?.[field] ? prev[who] : actor.id;
    if (next[field] && by) next[who] = by;
    else delete next[who];
  }
}

/** What the history calls this write. @param {string} mode @param {Doc | null} prev @param {Doc | null} next @returns {Written["action"]} */
function actionOf(mode, prev, next) {
  if (mode === "restore") return "restore";
  if (!next) return "delete";
  return prev ? "update" : "create";
}

/** Note that this edit is done, for when it is sent again. */
function remember(db, opId, now, result) {
  if (opId == null) return;
  db.run("INSERT INTO ops (op_id, at, result) VALUES (?, ?, ?)", opId, now, JSON.stringify(result));
}

/** Write the document and its history row, and move seq and bytes. notes: more for the history row. */
function save(db, { actor, col, id, action, row, prev, next, changes, notes, now }) {
  const snapshot = JSON.stringify(next || prev);
  // A pin says where someone is. Where they were is never kept: not in a deleted pin, and not in the history.
  const isPin = col === "meet";
  const stored = isPin && !next ? null : snapshot; // any other deleted document keeps its data
  const logged = isPin ? null : snapshot;
  const shownChanges = isPin ? {} : changes;
  const loggedChanges = JSON.stringify({ ...shownChanges, ...notes });
  const version = (row?.version || 0) + 1;
  const seq = Number(getMeta(db, "seq") || 0) + 1;
  db.run(
    `INSERT INTO docs (col, id, data, version, updated_at, deleted, seq) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (col, id) DO UPDATE SET data = excluded.data, version = excluded.version,
       updated_at = excluded.updated_at, deleted = excluded.deleted, seq = excluded.seq`,
    col,
    id,
    stored,
    version,
    now,
    next ? 0 : 1,
    seq,
  );
  db.run(
    `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes, version, data)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    now,
    actor.id,
    actor.name,
    action,
    col,
    id,
    nameOf(db, col, id, next || prev),
    loggedChanges,
    version,
    logged,
  );
  setMeta(db, "seq", seq);
  const added = byteLength(stored) - byteLength(row?.data) + byteLength(logged) + byteLength(loggedChanges);
  addBytes(db, added, { always: !next });
  return { seq, version, changes: shownChanges };
}

/** The answer to a write that was already done. An id used for another document is refused: "done" would lose this write.
 *  @param {DB} db @param {string} opId @param {Collection} col @param {string} id @returns {Written | Failure | null} */
function replay(db, opId, col, id) {
  const op = /** @type {{result: string} | undefined} */ (db.all("SELECT result FROM ops WHERE op_id = ?", opId)[0]);
  if (!op) return null;
  const { action, ...of } = JSON.parse(op.result);
  if (of.col !== col || of.id !== id) return fail("invalid_argument", "x-op-id: already used for another document");
  const row = rowOf(db, col, id);
  return {
    ok: true,
    action,
    seq: row?.seq || 0,
    version: row?.version || 0,
    data: dataOf(row),
    changes: {},
    replayed: true,
  };
}

/** The document as it was at a version, or null when the history doesn't have it.
 *  @param {DB} db @param {string} col @param {string} id @param {number} version @returns {Doc | null} */
function versionOf(db, col, id, version) {
  const row = /** @type {{data: string} | undefined} */ (
    db.all(
      `SELECT data FROM activity
       WHERE doc_id = ? AND col = ? AND version = ? AND action != 'delete' AND data IS NOT NULL
       ORDER BY id DESC LIMIT 1`,
      id,
      col,
      version,
    )[0]
  );
  return row ? JSON.parse(row.data) : null;
}

/**
 * Put a document back as a history row has it (a delete's row: as it was when it was deleted).
 * @param {DB} db @param {{actor: Actor, entry: number, opId?: string}} req
 * @returns {(Written & {col: Collection, id: string}) | Failure}
 */
export function restore(db, { actor, entry, opId }) {
  if (!Number.isSafeInteger(entry)) return fail("not_found");
  const row = /** @type {{at: number, col: Collection, doc_id: string, data: string | null} | undefined} */ (
    db.all("SELECT at, col, doc_id, data FROM activity WHERE id = ?", entry)[0]
  );
  if (!row?.data || !COLLECTIONS.includes(row.col)) return fail("not_found");
  const { at, col, doc_id: id, data } = row;
  const written = inBudget(db, () =>
    apply(db, { actor, col, id, mode: "restore", body: JSON.parse(data), opId }, { restoredFrom: [null, at] }),
  );
  return "error" in written ? written : { ...written, col, id };
}

/** What to look for in a text that went through SQLite's lower(), which only changes A to Z: "кафе" is also "Кафе" and
 *  "КАФЕ". @param {string} words */
function spellings(words) {
  const small = words.toLowerCase();
  const start = (text, pattern) => text.replace(pattern, (letter) => letter.toUpperCase());
  const all = [words, small, start(small, /^\p{L}/u), start(small, /(?<![\p{L}\p{M}])\p{L}/gu), words.toUpperCase()];
  return [...new Set(all.map((text) => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())))];
}

/** The kinds of rows activity() can be asked for, and the condition for each. "access" is for owners only. */
export const HISTORY_KINDS = {
  places: "col = 'places'",
  deleted: "action = 'delete' AND col != 'comments'", // (a comment that someone took back is not looked for)
  settings: "col IN ('trip', 'i18n')",
  access: "col = 'people'",
};
/**
 * The history, newest first. who: a person's id or name. before: a row's id, for the next page. Rows about people and
 * their sign-ins are the owner's alone: they come only with withAccess, which the caller sets for an owner.
 * @param {DB} db @param {import("../../lib/schema.js").ActivityQuery & {withAccess?: boolean}} [query]
 * @returns {import("../../lib/schema.js").ActivityRow[]}
 */
export function activity(db, { limit, who, doc, before, withImports = false, kind, q, withAccess = false } = {}) {
  const where = [];
  const args = [];
  const and = (sql, ...values) => {
    where.push(sql);
    args.push(...values);
  };
  if (!withImports) and("action != 'import'");
  if (!withAccess) and("col != 'people'");
  if (kind && Object.hasOwn(HISTORY_KINDS, kind)) and(HISTORY_KINDS[kind]);
  if (who) and("(who_id = ? OR who = ?)", who, who);
  if (doc) and("doc_id = ?", doc);
  if (Number.isSafeInteger(Number(before)) && Number(before) > 0) and("id < ?", Number(before));
  const words = typeof q === "string" ? q.trim().slice(0, 100) : "";
  // instr, not LIKE: Cloudflare allows 50 bytes in a LIKE pattern
  const spelled = spellings(words);
  const has = (column) => spelled.map(() => `instr(lower(${column}), ?) > 0`).join(" OR ");
  if (words) and(`(${has("name")} OR ${has("who")} OR ${has("doc_id")})`, ...spelled, ...spelled, ...spelled);
  const rows = /** @type {any[]} */ (
    db.all(
      `SELECT id, at, who_id, who, action, col, doc_id, name, changes, version, data IS NOT NULL AS restorable
       FROM activity ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`,
      ...args,
      Math.min(Math.max(Math.trunc(Number(limit)) || 100, 1), 500),
    )
  );
  return rows.map((row) => ({
    ...row,
    restorable: !!row.restorable,
    changes: JSON.parse(row.changes || "{}"),
  }));
}

/** The history's row for a trip that an owner archived or opened again. It has no version and nothing to put back.
 *  @param {DB} db @param {{actor: Actor, status: "active" | "archived", now: number}} o */
export function logStatus(db, { actor, status, now }) {
  const action = status === "archived" ? "archive" : "reopen";
  db.run(
    `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes)
     VALUES (?, ?, ?, ?, 'trip', 'config', 'config', '{}')`,
    now,
    actor.id,
    actor.name,
    action,
  );
  addBytes(db, byteLength("{}"), { always: true });
}

/** Forget writes too old to be sent again (part of the object's daily purge). @param {DB} db @param {number} now */
export const purgeOps = (db, now) => db.run("DELETE FROM ops WHERE at < ?", now - LIMITS.opDays * DAY_MS);
