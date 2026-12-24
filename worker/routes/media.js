// The trip's photos. Ids are random and never used again, so phones keep a photo for good.
//   POST upload (multipart: full, and small, both made by the browser) → {id}
//   GET  blob/<id>            the photo; <id>-s: its small version (or the photo itself, when there is none). Only the app
//        keeps it (the trip's own cache, which signing out removes), never the browser: that copy would outlive the sign-in.
//   POST pack {ids: […]}      many photos in one answer: a phone takes a whole trip offline in tens of requests, not thousands.
//        The format is pack() in lib/archive.js (the app reads it with unpack()): a list [{id, type, n}], then the bytes.
//        {id, missing: true, n: 0}: the trip doesn't have it. Ids that are not in the list didn't fit: ask again.
//   GET  media                → {media: [{id, size}]}: the photos the places show, in the order to fetch them
//   POST resolve-link {url}   → {url}: where a short Google Maps link leads (it has no pin in it)
import { imageType, pack } from "../../lib/archive.js";
import { BLOB_ID, LIMITS } from "../../lib/schema.js";
import { addBytes, byteLength, getMeta, inBudget } from "../trip/db.js";
import { list } from "../trip/store.js";
import { callerNow, readBytes, readJson, refuse } from "./doc.js";
import { answer } from "./people.js";
/** @typedef {import("../../lib/schema.js").DB} DB @typedef {import("../../lib/schema.js").Handler} Handler */

const DAY = 86_400_000;
const UNUSED_MS = LIMITS.opDays * DAY; // as long as an edit that names the photo may wait on a phone without a connection
const PACK = { ids: 200, bytes: 4_000_000 };
/** Who adds photos and places. The store decides about documents; a photo is not one. */
const mayAdd = (role) => role === "owner" || role === "editor" || role === "assistant";

/** @type {Handler} */
async function upload(req, ctx) {
  if (!mayAdd(ctx.actor.role)) return refuse("read_only");
  const bytes = await readBytes(req, LIMITS.photoBytes + LIMITS.thumbBytes + 10_000); // and the form around them
  if (!bytes) return refuse("too_large");
  const form = await new Response(bytes, { headers: { "Content-Type": req.headers.get("content-type") || "" } })
    .formData()
    .catch(() => null);
  const full = form?.get("full");
  const small = form?.get("small");
  if (!(full instanceof File) || (small && !(small instanceof File)))
    return refuse("invalid_argument", "full, small: image files");
  const photos = [];
  for (const [file, end, max] of /** @type {[File, string, number][]} */ ([
    [full, "", LIMITS.photoBytes],
    ...(small ? [[small, "-s", LIMITS.thumbBytes]] : []),
  ])) {
    if (file.size > max) return refuse("too_large");
    const data = new Uint8Array(await file.arrayBuffer());
    const type = imageType(data); // by its bytes, whatever the sender calls it
    if (!type) return refuse("invalid_argument", "a JPEG, PNG or WebP image");
    photos.push({ end, data, type });
  }
  const { actor, error } = callerNow(ctx);
  const { db, now } = ctx; // from here on nothing waits
  if (error) return error;
  if (!mayAdd(actor.role)) return refuse("read_only");
  if (getMeta(db, "status") !== "active" || getMeta(db, "importing")) return refuse("read_only");
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const changes = JSON.stringify({ size: [null, full.size] });
  return answer(
    inBudget(db, () => {
      for (const { end, data, type } of photos)
        db.run(
          "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, ?, ?, ?, ?)",
          id + end,
          type,
          data.length,
          now,
          data,
        );
      db.run(
        "INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (?, ?, ?, 'upload', 'blobs', ?, 'Photo upload', ?)",
        now,
        actor.id,
        actor.name,
        id,
        changes,
      );
      addBytes(
        db,
        photos.reduce((n, p) => n + p.data.length, byteLength(changes)),
      );
      return { id };
    }),
  );
}

/** Without the bytes: {id, type, size} of what is stored for this id. @param {DB} db @param {string} id */
const find = (db, id) =>
  /** @type {{id: string, type: string, size: number} | undefined} */ (
    db.all(
      "SELECT id, type, size FROM blobs WHERE id IN (?, ?) ORDER BY LENGTH(id) DESC LIMIT 1",
      id,
      id.slice(0, 32),
    )[0]
  );
/** @param {DB} db @param {string} id @returns {ArrayBuffer} */
const bytesOf = (db, id) => /** @type {any} */ (db.all("SELECT data FROM blobs WHERE id = ?", id)[0]).data;

/** @type {Handler} */
function blob(_req, { db, params }) {
  const b = BLOB_ID.test(params.id) ? find(db, params.id) : null;
  if (!b) return refuse("not_found");
  return new Response(bytesOf(db, b.id), {
    headers: { "Content-Type": b.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/** @type {Handler} */
async function packed(req, ctx) {
  const { body, error } = await readJson(req, 10_000);
  const { db } = ctx;
  if (error) return error;
  const { error: gone } = callerNow(ctx);
  if (gone) return gone;
  const { ids } = body;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > PACK.ids ||
    !ids.every((id) => typeof id === "string" && BLOB_ID.test(id))
  )
    return refuse("invalid_argument", `ids: up to ${PACK.ids} photo ids`);
  const items = [];
  let size = 0;
  for (const id of new Set(ids)) {
    const b = find(db, id);
    if (!b) {
      items.push({ head: { id, missing: true }, bytes: new Uint8Array(0) });
      continue;
    }
    if (size && size + b.size > PACK.bytes) break;
    items.push({ head: { id, type: b.type }, bytes: new Uint8Array(bytesOf(db, b.id)) });
    size += b.size;
  }
  return new Response(pack(items), {
    headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
  });
}

/** @type {Handler} */
function media(_req, { db }) {
  const sizes = new Map(/** @type {any[]} */ (db.all("SELECT id, size FROM blobs")).map((b) => [b.id, b.size]));
  const places = list(db, "places").map((p) => p.data);
  const assets = (values) =>
    values.filter((v) => typeof v === "string" && v.startsWith("asset:")).map((v) => v.slice(6));
  const main = assets(places.map((p) => p.img));
  const gallery = assets(places.flatMap((p) => (Array.isArray(p.imgs) ? p.imgs : [])));
  // the small ones first (the list is usable at once), then the main photos; the gallery's full ones only when looked at
  const small = (id) => (sizes.has(`${id}-s`) ? `${id}-s` : id); // one without a small version is fetched whole
  const ids = new Set([...[...main, ...gallery].map(small), ...main].filter((id) => sizes.has(id)));
  return answer({ media: [...ids].map((id) => ({ id, size: sizes.get(id) })) });
}

/* ---------- short map links ---------- */
const short = (u) => u.hostname === "maps.app.goo.gl" || (u.hostname === "goo.gl" && u.pathname.startsWith("/maps/"));
const isMap = (u) =>
  /^(www\.|maps\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(u.hostname) &&
  (u.hostname.startsWith("maps.") || /^\/maps(\/|$)/.test(u.pathname));
/** An https address without a user name or port of its own, or null. */
function parse(url, base) {
  try {
    const u = new URL(url, base);
    return u.protocol === "https:" && !u.port && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

/** Only the short links' own servers are ever asked, and only for where they lead: never a page, never another host. @type {Handler} */
async function resolveLink(req, { actor }) {
  if (!mayAdd(actor.role)) return refuse("read_only");
  const { body, error } = await readJson(req, 10_000);
  if (error) return error;
  let u = typeof body.url === "string" && body.url.length <= 2000 ? parse(body.url.trim()) : null;
  if (!u || !short(u)) return refuse("invalid_argument", "url: a https://maps.app.goo.gl/… link");
  for (let hops = 0; hops < 4; hops++) {
    /** @type {Response} */ let r;
    try {
      r = await fetch(u.href, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    } catch {
      break;
    }
    await r.body?.cancel().catch(() => {});
    const to = r.status >= 300 && r.status < 400 && r.headers.get("location");
    u = to ? parse(to, u.href) : null;
    if (u && isMap(u)) return answer({ url: u.href });
    if (!u || !short(u)) break;
  }
  return refuse("not_found", "no map found behind this link");
}

/* ---------- cleaning up ---------- */
/**
 * Part of the object's daily purge: photos older than UNUSED_MS that nothing uses.
 * One that any document (deleted ones too) or any version in the history names stays, so everything can be restored.
 * @param {DB} db @param {number} now @param {number} [before] photos made before this moment
 */
export function purgeUploads(db, now, before = now - UNUSED_MS) {
  if (getMeta(db, "importing")) return; // its photos arrive before what names them is complete
  const old = new Set(
    /** @type {any[]} */ (
      db.all(
        "SELECT DISTINCT substr(id, 1, 32) AS id FROM blobs WHERE created_at < ?",
        Math.min(before, Number.MAX_SAFE_INTEGER),
      )
    ).map((b) => b.id),
  );
  const keep = (text) => {
    for (const [id] of text.matchAll(/[0-9a-f]{32}/g)) old.delete(id);
  };
  // Row by row from the key, a page at a time: the history of a big trip does not fit in memory at once.
  for (const table of ["docs", "activity"])
    for (let after = 0; old.size;) {
      const rows = /** @type {any[]} */ (
        db.all(
          `SELECT rowid AS n, data${table === "activity" ? ", changes" : ""} FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT 200`,
          after,
        )
      );
      if (!rows.length) break;
      for (const r of rows) {
        keep(r.data || "");
        keep(r.changes || "");
      }
      after = rows[rows.length - 1].n;
    }
  if (!old.size) return;
  db.tx(() => {
    let freed = 0;
    for (const id of old) {
      freed += Number(
        /** @type {any} */ (
          db.all("SELECT COALESCE(SUM(size), 0) AS n FROM blobs WHERE id IN (?, ?)", id, `${id}-s`)[0]
        ).n,
      );
      db.run("DELETE FROM blobs WHERE id IN (?, ?)", id, `${id}-s`);
    }
    addBytes(db, -freed);
  });
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "POST upload": upload,
  "GET blob/:id": blob,
  "POST pack": packed,
  "GET media": media,
  "POST resolve-link": resolveLink,
};
