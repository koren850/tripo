// Single write path for the whole app (web app, API, Claude connector).
// Every change is one atomic D1 batch that: applies it, appends a row to `activity` (who, what changed, full snapshot),
// and stamps the doc with that row's id as its global sequence number (`seq`), which clients use to sync.
import { TR_FIELDS as SHARED_TR_FIELDS, isLangCode, checkTripConfig, checkTripConfigWhole, checkPlace, tripCategories, tripFields } from "./shared.js";
const NOISE = new Set(["updatedAt", "updatedBy", "createdAt", "createdBy"]);
const MAX_DOC = 200_000;

const short = (v) => {
  if (v === undefined) return null;
  if (typeof v === "string") return v.length > 300 ? v.slice(0, 300) + "…" : v;
  const s = JSON.stringify(v);
  return s.length > 300 ? s.slice(0, 300) + "…" : v;
};

export function diff(prev, next) {
  const out = {};
  const keys = new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]);
  for (const k of keys) {
    if (NOISE.has(k)) continue;
    const a = prev?.[k], b = next?.[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) out[k] = [short(a), short(b)];
  }
  return out;
}

export async function readDoc(env, col, id) {
  const row = await env.DB.prepare("SELECT data, deleted, version, seq FROM docs WHERE col=?1 AND id=?2").bind(col, id).first();
  return row && !row.deleted ? { data: JSON.parse(row.data), version: row.version, seq: row.seq } : null;
}

const docName = (col, id, d) => d?.name || (col === "trip" ? (id === "brief" ? "Trip brief" : id) : id);

// Translations live in data.tr = { ru: { about: "…" }, uk: {…}, sk: {…} }. When the original text of a field changes and the
// same write doesn't bring new translations of it, the old translations of that field are dropped (they'd describe the old text);
// readers then see the new original until someone (usually Claude) translates it again.
const TR_FIELDS = new Set(/** @type {readonly string[]} */ (SHARED_TR_FIELDS));
function mergeTranslations(prev, body) {
  const hasOld = prev?.tr && typeof prev.tr === "object";
  const incoming = body.tr && typeof body.tr === "object" ? body.tr : null;
  if (!hasOld && !incoming) return;
  const stale = Object.keys(body).filter((k) => TR_FIELDS.has(k) && JSON.stringify(body[k] ?? null) !== JSON.stringify(prev?.[k] ?? null));
  if (!incoming && !stale.length) return;
  const tr = {};
  for (const [l, v] of Object.entries(hasOld ? prev.tr : {})) {
    if (!v || typeof v !== "object") continue;
    tr[l] = Object.fromEntries(Object.entries(v).filter(([k]) => !stale.includes(k)));
  }
  // A patch's tr is merged per language and field (null removes one), so callers only send what they translated.
  if (incoming) for (const [l, v] of Object.entries(incoming)) {
    if (!isLangCode(l)) continue;
    if (v === null) { delete tr[l]; continue; }
    if (typeof v !== "object") continue;
    tr[l] = { ...(tr[l] || {}) };
    for (const [k, x] of Object.entries(v)) {
      if (!TR_FIELDS.has(k)) continue;
      if (x === null || x === "") delete tr[l][k]; else if (typeof x === "string") tr[l][k] = x;
    }
  }
  for (const l of Object.keys(tr)) if (!Object.keys(tr[l]).length) delete tr[l];
  body.tr = Object.keys(tr).length ? tr : null;
}

const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/; // field names: no "__proto__", no paths, no quotes
export const badKeys = (o) => Object.keys(o || {}).filter((k) => !KEY.test(k) || k === "constructor" || k === "prototype");

/**
 * mode: "set" (replace whole doc), "patch" (top-level fields; null removes a field), "delete", "restore" (set, logged as restore).
 * opts.defer(promise): hand the live broadcast to ctx.waitUntil so the response doesn't wait for it.
 * opts.append {field, value, max}: (patch) add value to the list field atomically, refused (list_full) at max items.
 * Two database round trips: read the current doc (for the history diff), then one atomic batch.
 * Returns { ok, action, seq, version, data, changes } or { error, status }.
 */
export async function writeDoc(env, who, col, id, body, mode, extra = {}, opts = {}) {
  if (body && badKeys(body).length) return { error: "invalid_field", status: 400 };
  // Trip settings are checked here, whoever writes them (app or Claude), so a bad value can't break the map for everyone.
  if (col === "trip" && id === "config" && body && mode !== "delete") {
    const bad = checkTripConfig(body);
    if (bad) return { error: "invalid_config", message: bad, status: 400 };
  }
  // A place's fields must have the right types (a text lat or a text tags breaks the map and search for everyone).
  // The category is checked against the trip's when a new one is sent (not on restore: an old version stays restorable).
  if (col === "places" && body && mode !== "delete") {
    const check = mode !== "restore" && ("cat" in body || "extra" in body), cfg = check ? (await readDoc(env, "trip", "config"))?.data : null;
    const bad = checkPlace(body, check && "cat" in body ? Object.keys(tripCategories(cfg)) : undefined, check && "extra" in body ? tripFields(cfg) : undefined);
    if (bad) return { error: "invalid_field", message: bad, status: 400 };
  }
  const cur = await readDoc(env, col, id);
  const prev = cur?.data || null;
  if (col === "trip" && id === "config" && body && mode !== "delete") {
    const whole = mode === "patch" ? Object.fromEntries(Object.entries({ ...(prev || {}), ...body }).filter(([, v]) => v !== null)) : body;
    const bad = checkTripConfigWhole(whole);
    if (bad) return { error: "invalid_config", message: bad, status: 400 };
  }
  // An edit to a place that no longer exists (e.g. deleted on the other phone while this one was offline) must not
  // bring it back as an empty ghost.
  if (mode === "patch" && !prev && col === "places") return { error: "not_found", status: 404 };
  const now = Date.now();
  if (mode === "patch" && prev) { body = { ...body }; mergeTranslations(prev, body); }
  let next = null;
  if (mode === "set" || mode === "restore") next = { ...body, updatedAt: now, updatedBy: who };
  else if (mode === "patch") {
    next = { ...(prev || {}) };
    for (const [k, v] of Object.entries(body)) v === null ? delete next[k] : (next[k] = v);
    if (opts.append) next[opts.append.field] = [...(Array.isArray(next[opts.append.field]) ? next[opts.append.field] : []), opts.append.value];
    next.updatedAt = now; next.updatedBy = who;
  } else if (mode === "delete") {
    if (!prev) return { ok: true, unchanged: true };
  }
  // A stay's dates, checked on the whole place (a patch may change only one of them).
  if (col === "places" && next && typeof next.from === "string" && typeof next.to === "string" && next.to < next.from) return { error: "invalid_field", message: "to (check-out) is before from (check-in)", status: 400 };
  const changes = diff(prev, next);
  const action = mode === "restore" ? "restore" : !next ? "delete" : !prev ? "create" : "update";
  if (action === "update" && !Object.keys(changes).length) return { ok: true, unchanged: true, seq: cur.seq, version: cur.version, data: prev };
  const nextJson = next ? JSON.stringify(next) : null;
  if (nextJson && nextJson.length > MAX_DOC) return { error: "too_large", status: 413 };

  if (mode === "patch" && Object.keys(body).length > 90) return { error: "too_many_fields", status: 400 };
  const stmts = [];
  let appendGuard = "";
  if (mode === "patch" && prev) {
    // Field-level and atomic: set/remove only the fields in this patch, so two people editing different fields
    // at the same moment never overwrite each other. The size check runs in SQL against the merged result.
    const patch = { ...body, updatedAt: now, updatedBy: who };
    let expr = "data", args = [];
    const sets = Object.entries(patch).filter(([, v]) => v !== null), dels = Object.keys(patch).filter((k) => patch[k] === null);
    // Numbered parameters, because the expression is used twice (the update and the size check).
    // D1 allows at most 32 arguments per SQL function: nest json_set in groups of 15 fields, json_remove of 30.
    for (let i = 0; i < sets.length; i += 15) expr = `json_set(${expr}, ${sets.slice(i, i + 15).map(([k], j) => `'$.${k}', json(?${i + j + 1})`).join(", ")})`;
    args.push(...sets.map(([, v]) => JSON.stringify(v)));
    for (let i = 0; i < dels.length; i += 30) expr = `json_remove(${expr}, ${dels.slice(i, i + 30).map((k) => `'$.${k}'`).join(", ")})`;
    // An item added to a list (opts.append: the gallery), in SQL, so two at once both land (no read-modify-write).
    if (opts.append) {
      const { field, value, max } = opts.append;
      const list = `COALESCE(json_extract(data, '$.${field}'), json('[]'))`;
      expr = `json_set(${expr}, '$.${field}', json_insert(${list}, '$[#]', ?${args.length + 1}))`;
      args.push(value);
      appendGuard = ` AND json_array_length(${list}) < ${max}`;
    }
    const n = args.length;
    stmts.push(env.DB.prepare(`UPDATE docs SET data = ${expr}, version = version + 1, updated_at = ?${n + 1}, deleted = 0
      WHERE col = ?${n + 2} AND id = ?${n + 3} AND deleted = 0 AND length(${expr}) <= ${MAX_DOC}${appendGuard}`).bind(...args, now, col, id));
  } else {
    stmts.push(env.DB.prepare(
      `INSERT INTO docs (col, id, data, version, updated_at, deleted) VALUES (?1, ?2, ?3, 1, ?4, ?5)
       ON CONFLICT(col, id) DO UPDATE SET data = COALESCE(excluded.data, docs.data), version = docs.version + 1, updated_at = excluded.updated_at, deleted = excluded.deleted`
    ).bind(col, id, nextJson, now, next ? 0 : 1));
  }
  // Snapshot: the doc as it now is (for a delete: as it was, so it can be brought back). Skipped if the update didn't apply.
  stmts.push(env.DB.prepare(
    `INSERT INTO activity (at, who, action, col, doc_id, name, changes, version, data)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, version, data FROM docs WHERE col=?4 AND id=?5 AND updated_at=?1`
  ).bind(now, who, action, col, id, docName(col, id, next || prev), JSON.stringify({ ...changes, ...extra })));
  stmts.push(env.DB.prepare("UPDATE docs SET seq = (SELECT MAX(id) FROM activity WHERE col=?1 AND doc_id=?2 AND at=?3) WHERE col=?1 AND id=?2 AND updated_at=?3").bind(col, id, now));
  stmts.push(env.DB.prepare("SELECT data, version, seq, deleted, updated_at FROM docs WHERE col=?1 AND id=?2").bind(col, id));
  // A new map style: the stored tiles are of the old one (they are drawn again, in the new style, as they are needed).
  // (first: the last statement must stay the read-back below)
  if (col === "trip" && id === "config" && (prev?.mapStyle === "topo") !== (next?.mapStyle === "topo")) stmts.unshift(env.DB.prepare("DELETE FROM tiles"));
  const out = await env.DB.batch(stmts);
  const row = out[out.length - 1].results[0];
  if (!row || row.updated_at !== now) return opts.append ? { error: "list_full", status: 409 } : { error: "too_large", status: 413 };

  const data = row.deleted ? null : JSON.parse(row.data);
  const res = { ok: true, action, seq: row.seq, version: row.version, data, changes };
  const b = broadcast(env, { type: "doc", col, id, seq: row.seq, version: row.version, deleted: !data, data, by: who, at: now, action });
  if (opts.defer) opts.defer(b); else await b;
  return res;
}

export function logStmt(env, at, who, action, col, id, name, changes) {
  return env.DB.prepare("INSERT INTO activity (at, who, action, col, doc_id, name, changes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(at, who, action, col, id, name, JSON.stringify(changes || {}));
}

// kind: "access" (people: sign-ins, refused devices, links, sign-outs, roles), "deleted", "places", "settings" (trip
// settings, brief, languages). q: words in the place/person name or who did it.
const KINDS = { access: "col = 'people'", deleted: "action = 'delete'", places: "col = 'places'", settings: "col IN ('trip', 'i18n')" };
export async function activity(env, { limit = 100, who = null, doc = null, before = null, withImports = false, kind = null, q = null } = {}) {
  const where = [], args = [];
  if (!withImports) where.push("action != 'import'");
  if (KINDS[kind]) where.push(KINDS[kind]);
  if (typeof q === "string" && q.trim()) { args.push(`%${q.trim().slice(0, 60).replace(/[%_\\]/g, (c) => "\\" + c)}%`); where.push(`(name LIKE ?${args.length} ESCAPE '\\' OR who LIKE ?${args.length} ESCAPE '\\' OR doc_id LIKE ?${args.length} ESCAPE '\\')`); }
  if (who) { args.push(who); where.push(`who = ?${args.length}`); }
  if (doc) { args.push(doc); where.push(`doc_id = ?${args.length}`); }
  if (Number.isInteger(Number(before)) && Number(before) > 0) { args.push(Number(before)); where.push(`id < ?${args.length}`); }
  args.push(Math.min(Math.max(Number(limit) || 100, 1), 500));
  const { results } = await env.DB.prepare(
    `SELECT id, at, who, action, col, doc_id, name, changes, version, data IS NOT NULL AS restorable FROM activity
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?${args.length}`
  ).bind(...args).all();
  return results.map((r) => ({ ...r, restorable: !!r.restorable, changes: JSON.parse(r.changes || "{}") }));
}

/** Put a document back to the state saved in activity row `entryId` (for a delete row: undo the delete). */
export async function restore(env, who, entryId, opts = {}) {
  const row = await env.DB.prepare("SELECT col, doc_id, data, version, at, action FROM activity WHERE id=?1").bind(Number(entryId)).first();
  if (!row || !row.data) return { error: "not_restorable", status: 404 };
  // The trip settings change the map for everyone: only the owner (and Claude) may put an old version back.
  // Editors can put back places and the brief (what they can edit); the settings and languages are the owner's.
  const editable = row.col === "places" || (row.col === "trip" && row.doc_id === "brief");
  if (!editable && opts.role && !["owner", "claude"].includes(opts.role)) return { error: "owner_only", status: 403 };
  const data = JSON.parse(row.data);
  delete data.updatedAt; delete data.updatedBy;
  return writeDoc(env, who, row.col, row.doc_id, data, "restore", { restoredFrom: [null, row.at], ...(row.action === "delete" ? { undeleted: [null, true] } : {}) }, opts);
}

/** This trip's live room. Every trip must have its own ROOM (trips/<trip>.toml), or two trips would see each other's changes. */
export function liveRoom(env) {
  if (!env.LIVE || !env.ROOM) return null;
  return env.LIVE.get(env.LIVE.idFromName(env.ROOM));
}

/** Tell every open app about a change (Durable Object fan-out). Never fails the write. */
export async function broadcast(env, msg) {
  const stub = liveRoom(env);
  if (!stub) return;
  try {
    await stub.fetch("https://live/broadcast", { method: "POST", body: JSON.stringify(msg) });
  } catch (e) { console.warn("broadcast failed", e?.message); }
}

/** Close the live connections of signed-out devices. */
export async function kick(env, sids) {
  const stub = liveRoom(env);
  if (!stub || !sids.length) return;
  try {
    await stub.fetch("https://live/kick", { method: "POST", body: JSON.stringify({ sids }) });
  } catch (e) { console.warn("kick failed", e?.message); }
}
