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
import { DAY_MS } from "../../lib/util.js";
import { answer, callerNow, httpsUrl, readBytes, readJson, refuse } from "../http.js";
import { newPhotoId } from "../tokens.js";
import { addBytes, byteLength, getMeta, inBudget } from "../trip/db.js";
import { list } from "../trip/store.js";
/** @typedef {import("../../lib/schema.js").DB} DB @typedef {import("../../lib/schema.js").Handler} Handler */

const UNUSED_MS = LIMITS.opDays * DAY_MS; // as long as an edit that names the photo may wait on a phone without a connection
/** The most in one answer of "POST pack". */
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
  const { actor, error: signedOut } = callerNow(ctx);
  const { db, now } = ctx; // from here on nothing waits
  if (signedOut) return signedOut;
  if (!mayAdd(actor.role)) return refuse("read_only");
  if (getMeta(db, "status") !== "active" || getMeta(db, "importing")) return refuse("read_only");
  const id = newPhotoId();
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
        `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes)
         VALUES (?, ?, ?, 'upload', 'blobs', ?, 'Photo upload', ?)`,
        now,
        actor.id,
        actor.name,
        id,
        changes,
      );
      const added = photos.reduce((sum, photo) => sum + photo.data.length, byteLength(changes));
      addBytes(db, added);
      return { id };
    }),
  );
}

/** The photo stored for this id (or, for a small one that is missing, the photo itself), without its bytes.
 *  @param {DB} db @param {string} id */
const findPhoto = (db, id) =>
  /** @type {{id: string, type: string, size: number} | undefined} */ (
    db.all(
      "SELECT id, type, size FROM blobs WHERE id IN (?, ?) ORDER BY LENGTH(id) DESC LIMIT 1",
      id,
      id.slice(0, 32),
    )[0]
  );
/** A photo's bytes. @param {DB} db @param {string} id @returns {ArrayBuffer} */
const bytesOf = (db, id) => /** @type {any} */ (db.all("SELECT data FROM blobs WHERE id = ?", id)[0]).data;

/** @type {Handler} */
function blob(_req, { db, params }) {
  const photo = BLOB_ID.test(params.id) ? findPhoto(db, params.id) : null;
  if (!photo) return refuse("not_found");
  return new Response(bytesOf(db, photo.id), {
    headers: { "Content-Type": photo.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/** @type {Handler} */
async function packed(req, ctx) {
  const { body, error } = await readJson(req, 10_000);
  const { db } = ctx;
  if (error) return error;
  const { error: signedOut } = callerNow(ctx);
  if (signedOut) return signedOut;
  const { ids } = body;
  const isRight =
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= PACK.ids &&
    ids.every((id) => typeof id === "string" && BLOB_ID.test(id));
  if (!isRight) return refuse("invalid_argument", `ids: up to ${PACK.ids} photo ids`);
  const items = [];
  let size = 0;
  for (const id of new Set(ids)) {
    const photo = findPhoto(db, id);
    if (!photo) {
      items.push({ head: { id, missing: true }, bytes: new Uint8Array(0) });
      continue;
    }
    if (size && size + photo.size > PACK.bytes) break;
    items.push({ head: { id, type: photo.type }, bytes: new Uint8Array(bytesOf(db, photo.id)) });
    size += photo.size;
  }
  return new Response(pack(items), {
    headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
  });
}

/** @type {Handler} */
function media(_req, { db }) {
  const rows = /** @type {any[]} */ (db.all("SELECT id, size FROM blobs"));
  const sizes = new Map(rows.map((row) => [row.id, row.size]));
  const places = list(db, "places").map((place) => place.data);
  const idsIn = (values) =>
    values.filter((v) => typeof v === "string" && v.startsWith("asset:")).map((v) => v.slice("asset:".length));
  const main = idsIn(places.map((place) => place.img));
  const gallery = idsIn(places.flatMap((place) => (Array.isArray(place.imgs) ? place.imgs : [])));
  // the small ones first (the list is usable at once), then the main photos; the gallery's full ones only when looked at
  const smallOf = (id) => (sizes.has(`${id}-s`) ? `${id}-s` : id); // one without a small version is fetched whole
  const wanted = [...[...main, ...gallery].map(smallOf), ...main];
  const ids = new Set(wanted.filter((id) => sizes.has(id)));
  return answer({ media: [...ids].map((id) => ({ id, size: sizes.get(id) })) });
}

/* ---------- short map links ---------- */
const isShortLink = (url) =>
  url.hostname === "maps.app.goo.gl" || (url.hostname === "goo.gl" && url.pathname.startsWith("/maps/"));
const isGoogleMap = (url) =>
  /^(www\.|maps\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(url.hostname) &&
  (url.hostname.startsWith("maps.") || /^\/maps(\/|$)/.test(url.pathname));

/** Only the short links' own servers are ever asked, and only for where they lead: never a page, never another host. @type {Handler} */
async function resolveLink(req, { actor }) {
  if (!mayAdd(actor.role)) return refuse("read_only");
  const { body, error } = await readJson(req, 10_000);
  if (error) return error;
  let link = typeof body.url === "string" && body.url.length <= 2000 ? httpsUrl(body.url.trim()) : null;
  if (!link || !isShortLink(link)) return refuse("invalid_argument", "url: a https://maps.app.goo.gl/… link");
  for (let hops = 0; hops < 4; hops++) {
    /** @type {Response} */ let res;
    try {
      res = await fetch(link.href, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    } catch {
      break;
    }
    await res.body?.cancel().catch(() => {});
    const leadsTo = res.status >= 300 && res.status < 400 && res.headers.get("location");
    link = leadsTo ? httpsUrl(leadsTo, link.href) : null;
    if (link && isGoogleMap(link)) return answer({ url: link.href });
    if (!link || !isShortLink(link)) break;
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
  const old = /** @type {any[]} */ (
    db.all(
      "SELECT DISTINCT substr(id, 1, 32) AS id FROM blobs WHERE created_at < ?",
      Math.min(before, Number.MAX_SAFE_INTEGER),
    )
  );
  const unused = new Set(old.map((row) => row.id));
  const keepNamedIn = (text) => {
    for (const [id] of text.matchAll(/[0-9a-f]{32}/g)) unused.delete(id);
  };
  // Row by row from the key, a page at a time: the history of a big trip does not fit in memory at once.
  for (const table of ["docs", "activity"])
    for (let after = 0; unused.size;) {
      const columns = table === "activity" ? "data, changes" : "data";
      const rows = /** @type {any[]} */ (
        db.all(`SELECT rowid AS n, ${columns} FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT 200`, after)
      );
      if (!rows.length) break;
      for (const row of rows) {
        keepNamedIn(row.data || "");
        keepNamedIn(row.changes || "");
      }
      after = rows[rows.length - 1].n;
    }
  if (!unused.size) return;
  db.tx(() => {
    let freed = 0;
    for (const id of unused) {
      const both = [id, `${id}-s`];
      const sum = /** @type {any} */ (
        db.all("SELECT COALESCE(SUM(size), 0) AS n FROM blobs WHERE id IN (?, ?)", ...both)[0]
      );
      freed += Number(sum.n);
      db.run("DELETE FROM blobs WHERE id IN (?, ?)", ...both);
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
