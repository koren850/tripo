// Photos from the web: downloaded once and kept in the trip (an outside address in a place would tell that server about
// everyone who opens the trip).
import { BRAND } from "../../../lib/brand.js";
import { LIMITS, PLACE_FIELDS } from "../../../lib/schema.js";
import { addBytes, byteLength, getMeta, inBudget } from "../../trip/db.js";
import { read, write } from "../../trip/store.js";
import { GONE, announce, done, failed, problem, stillHere } from "../common.js";

const GALLERY = PLACE_FIELDS.imgs.max; // photos besides the main one
const TOO_LARGE = "image is larger than 1.8 MB; find a smaller version (≤1600 px)";

/** The image type by its first bytes (what a server says about its files can be wrong). @param {Uint8Array} b */
function imageType(b) {
  const at = (i, ...bytes) => bytes.every((x, j) => b[i + j] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50) ? "image/webp" : null;
}

const HOPS = 3;
/** An https address without a user name or port of its own, or null. */
function parse(url, base) {
  try {
    const u = new URL(url, base);
    return u.protocol === "https:" && !u.port && !u.username && !u.password ? u : null;
  } catch { return null; }
}
/** One answer for whatever is there instead of a photo: what another server says is not for the assistant to look at. */
const NO_PHOTO = "no photo there (it must be a public https address that leads to a JPEG, PNG or WebP image)";
/** Download an https image, never reading more than a photo may have. Throws with a message for the model. */
async function download(url) {
  let u = parse(url);
  if (!u) throw new Error("url must be https, without a port or a user name");
  const signal = AbortSignal.timeout(20_000);
  let r;
  for (let hop = 0; ; hop++) { // every step is checked like the first
    r = await fetch(u.href, { headers: { "User-Agent": `${BRAND.slug}/2.0 (private trip planner)`, Accept: "image/*" }, redirect: "manual", signal }).catch(() => null);
    if (!r || r.status < 300 || r.status >= 400) break;
    await r.body?.cancel().catch(() => {});
    u = parse(r.headers.get("location") || "", u.href);
    if (!u || hop >= HOPS) throw new Error(NO_PHOTO);
  }
  if (!r?.ok || !r.body) { await r?.body?.cancel().catch(() => {}); throw new Error(NO_PHOTO); }
  if (Number(r.headers.get("content-length") || 0) > LIMITS.photoBytes) { await r.body.cancel(); throw new Error(TOO_LARGE); }
  const chunks = [], reader = r.body.getReader();
  let size = 0;
  for (let part; !(part = await reader.read()).done;) {
    size += part.value.length;
    if (size > LIMITS.photoBytes) { await reader.cancel(); throw new Error(TOO_LARGE); }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  const type = imageType(bytes);
  if (!type) throw new Error(NO_PHOTO);
  return { bytes, type };
}

const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

class Refused extends Error { constructor(failure) { super(failure.error); this.failure = failure; } }
/** Keep a photo, note the upload in the history and put it in its place: all of it, or (when the trip is full or the place
 *  can't take it) nothing. Returns the place's write or a failure.
 *  @param {import("../common.js").McpCtx} X */
function addPhoto({ db, actor, now }, id, add, { bytes, type }, url) {
  const pid = newId(), asset = `asset:${pid}`;
  const changes = JSON.stringify({ source: [null, url.slice(0, 200)] });
  try {
    return inBudget(db, () => {
      db.run("INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, ?, ?, ?, ?)", pid, type, bytes.length, now, bytes);
      db.run("INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (?, ?, ?, 'upload', 'blobs', ?, 'Photo upload', ?)", now, actor.id, actor.name, pid, changes);
      addBytes(db, bytes.length + byteLength(changes));
      const r = write(db, { actor, col: "places", id, mode: "patch", body: add ? { $add: { imgs: [asset] } } : { img: asset } });
      if ("error" in r) throw new Refused(r); // undoes the photo too
      return r;
    });
  } catch (e) {
    if (e instanceof Refused) return e.failure;
    throw e;
  }
}

/** @type {Record<string, import("../common.js").Tool>} */
export const media = {
  set_place_photo: {
    description: `Give a place a photo: the server downloads the https image (JPEG/PNG/WebP, ≤1.8 MB; prefer freely licensed, e.g. Wikimedia Commons, ~1600px wide or less) and stores it on the site. Without add it becomes the main photo; add:true adds it to the place's gallery (up to ${GALLERY} photos that show what the place offers: the inside, a dish, the view; one call per photo).`,
    inputSchema: { type: "object", properties: { id: { type: "string" }, url: { type: "string" }, add: { type: "boolean", description: "add to the gallery instead of replacing the main photo" } }, required: ["id", "url"] },
    async run(a, X) {
      const id = String(a.id), url = String(a.url || ""), full = `The gallery is full (${GALLERY} photos besides the main one). Remove one first: update_place {fields: {$remove: {imgs: ["asset:<id>"]}}}.`;
      /** The place now, or why the photo can't be added. Asked again after the download: the trip, the place or this assistant may be gone by then. */
      const look = () => {
        if (getMeta(X.db, "status") === "deleted") return { why: "trip_deleted: this trip was deleted" };
        if (getMeta(X.db, "status") !== "active" || getMeta(X.db, "importing")) return { why: "read_only: this trip can't be changed now" };
        if (!stillHere(X)) return { why: GONE };
        const place = /** @type {any} */ (read(X.db, "places", id)?.data);
        if (!place) return { why: `No place with id "${id}"` };
        const add = a.add === true && !!place.img; // a place without a main photo gets this one as its main photo
        return add && (place.imgs?.length || 0) >= GALLERY ? { why: full } : { add };
      };
      const before = look();
      if (before.why) return failed(before.why);
      let photo;
      try { photo = await download(url); } catch (e) { return failed(`Couldn't add the photo: ${e.message}`); }
      const { why, add } = look();
      if (why) return failed(why);
      // from here to the end nothing waits, so no other request comes in between
      const r = addPhoto(X, id, add, photo, url);
      if ("error" in r) return failed(`Couldn't add the photo: ${problem(r)}${r.error === "quota" ? ": the trip's space is full" : ""}`);
      announce(X, "places", id, r);
      return done(X, r);
    },
  },
};
