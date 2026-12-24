// A whole trip as one zip file, and how it gets out of a trip and into another. Web APIs only: the same code runs in the
// app, in Node (scripts/import-trip.mjs, scripts/legacy-export.mjs) and, for the shared parts, in the Worker
// (worker/routes/archive.js, the other end of the requests made here). Types: lib/archive.d.ts.
//
//   manifest.json    {format: "tripmap", version: 1, exportedAt, counts}
//   trip.json        {docs: [{col, id, version, updated_at, deleted?, data}], media: [{id, type, size, created_at, sha256}]}
//   people.json      [{id, name, role, lang, created_at, removed?}]   the owner the importing person becomes comes first
//   history.ndjson   one history row per line, oldest first: {id, at, who_id, who, action, col, doc_id, name, changes, version, data}
//   media/<blobId>   the photos (<id>, and <id>-s for the small one)
//
// Never in it: links, sessions, passkeys, sign-in history, meet pins.
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { unzip } from "unzipit";
import { BLOB_ID, LIMITS, PERSON_ID, ROLES, checkDoc, checkWrite, validId } from "./schema.js";

/** In manifest.json: which kind of file it is, and which version of the format. */
export const FORMAT = "tripmap";
export const VERSION = 1;
/** What one request of an import or export carries, about. */
export const BATCH = { bytes: 4_000_000, rows: 500, docs: 200, media: 100 };
/** One photo at most (Cloudflare stores up to 8 MB in a row). The app's own uploads are far smaller. */
export const MAX_FILE = 7_500_000;
/** The collections an archive holds. Meet pins say where someone is now: they stay behind. */
export const ARCHIVED = ["trip", "places", "marks", "i18n"];

const enc = new TextEncoder();
const dec = new TextDecoder();
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
/** SHA-256 of bytes, as hex. (The one in worker/tokens.js takes a text.) */
export const sha256 = async (bytes) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** code: "bad_archive" (the file), or the server's error code with its HTTP status. */
export class ArchiveError extends Error {
  constructor(code, message, status) {
    super(message || code);
    this.name = "ArchiveError";
    this.code = code;
    this.status = status;
  }
}
const bad = (message) => new ArchiveError("bad_archive", message);

/* ---------- many files in one body ---------- */
/** 4 bytes: the length of the list; the list as JSON [{…head, n}]; then the files, n bytes each. */
export function pack(items) {
  const list = enc.encode(JSON.stringify(items.map((i) => ({ ...i.head, n: i.bytes.byteLength }))));
  const out = new Uint8Array(4 + list.byteLength + items.reduce((s, i) => s + i.bytes.byteLength, 0));
  new DataView(out.buffer).setUint32(0, list.byteLength);
  out.set(list, 4);
  let at = 4 + list.byteLength;
  for (const { bytes } of items) {
    out.set(bytes, at);
    at += bytes.byteLength;
  }
  return out;
}
/** Throws when the body is cut short or not a pack. */
export function unpack(buffer) {
  const size = buffer.byteLength;
  const length = size >= 4 ? new DataView(buffer).getUint32(0) : Infinity;
  if (4 + length > size) throw bad("not a pack of files");
  const list = JSON.parse(dec.decode(new Uint8Array(buffer, 4, length)));
  let at = 4 + length;
  const items = list.map(({ n, ...head }) => {
    if (!Number.isInteger(n) || n < 0 || at + n > size) throw bad("not a pack of files");
    const bytes = new Uint8Array(buffer, at, n);
    at += n;
    return { head, bytes };
  });
  if (at !== size) throw bad("not a pack of files");
  return items;
}

/** What a photo is, from its first bytes (not from what someone says it is), or null. */
export function imageType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const text = (from, to) => String.fromCharCode(...b.subarray(from, to));
  return text(0, 4) === "RIFF" && text(8, 12) === "WEBP" ? "image/webp" : null;
}

/** A document as an import stores it: like a restore (what is not allowed any more is dropped), but it keeps who changed it
 *  and when. Returns {data} or {error, status, message}. */
export function cleanDoc(col, id, data) {
  const r = checkWrite(col, id, "restore", data);
  if (r.error !== undefined) return r;
  const doc = { .../** @type {{body: object}} */ (r).body };
  if (col !== "marks") {
    if (Number.isFinite(data.updatedAt)) doc.updatedAt = data.updatedAt;
    if (typeof data.updatedBy === "string") doc.updatedBy = data.updatedBy.slice(0, 100);
  }
  return checkDoc(col, id, doc, { mode: "restore" }) || { data: doc };
}

/* ---------- writing the zip ---------- */
/** sink(chunk) gets the zip's bytes as they are made. Photos are stored as they are, texts are compressed. */
export function zipTo(sink) {
  let failed = null;
  const zip = new Zip((err, chunk) => {
    if (err) failed ||= err;
    else sink(chunk);
  });
  const add = (name, bytes) => {
    const file = name.startsWith("media/") ? new ZipPassThrough(name) : new ZipDeflate(name, { level: 6 });
    zip.add(file);
    file.push(bytes, true);
    if (failed) throw failed;
  };
  return {
    add,
    end() {
      zip.end();
      if (failed) throw failed;
    },
  };
}
/** Everything but the photos, which the caller has added before (trip.media lists them, with their hashes). */
export function addTexts(zip, { trip, people, history, exportedAt }) {
  const lines = history.map((r) => (typeof r === "string" ? r : JSON.stringify(r)));
  const manifest = {
    format: FORMAT,
    version: VERSION,
    exportedAt,
    counts: { docs: trip.docs.length, media: trip.media.length, people: people.length, history: lines.length },
  };
  zip.add("trip.json", enc.encode(JSON.stringify(trip)));
  zip.add("people.json", enc.encode(JSON.stringify(people)));
  zip.add("history.ndjson", enc.encode(lines.map((l) => l + "\n").join("")));
  zip.add("manifest.json", enc.encode(JSON.stringify(manifest)));
}

/* ---------- talking to a trip ---------- */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Every request made here can be repeated without harm, so a lost connection or a busy server is only tried again. */
function caller(request, wait = pause) {
  return async (path, init) => {
    for (let attempt = 1; ; attempt++) {
      let res = null;
      let lost = null;
      try {
        res = await request(path, init);
      } catch (e) {
        lost = e;
      }
      if (res?.ok) return res;
      const again = !res || res.status === 429 || (res.status >= 500 && res.status !== 507);
      if (!again || attempt >= 6) {
        if (!res) throw new ArchiveError("offline", `no answer: ${lost?.message || lost}`);
        const body = await res.json().catch(() => ({}));
        throw new ArchiveError(
          body.error || "failed",
          body.message || `${path.split("?")[0]}: ${res.status} ${body.error || ""}`.trim(),
          res.status,
        );
      }
      await wait(Math.max(1000 * Number(res?.headers.get("retry-after") || 0), 500 * 2 ** attempt));
    }
  };
}

/**
 * The whole trip as a zip. request(path, init) → Response, for paths under /t/<tripId>/api/. The person must be an owner
 * who has just confirmed with a passkey (else 403 passkey_needed). onProgress({done, total}) in photos.
 * @param {import("./archive.js").TripRequest} request @param {import("./archive.js").TransferOptions} [options]
 */
export async function exportTrip(request, { onProgress, wait } = {}) {
  const call = caller(request, wait);
  const json = async (path) => (await call(path)).json();
  const start = await json("export");
  const parts = [];
  const zip = zipTo((c) => parts.push(new Blob([c])));
  const history = [];
  for (let after = 0; ;) {
    const lines = (await (await call(`export?history=${after}&to=${start.history.last}`)).text())
      .split("\n")
      .filter(Boolean);
    if (!lines.length) break;
    history.push(...lines);
    after = JSON.parse(lines[lines.length - 1]).id;
  }
  if (history.length !== start.history.count) throw bad("the history changed during the export: try again");
  const todo = new Map(start.media.map((m) => [m.id, m]));
  const media = [];
  while (todo.size) {
    const ids = [...todo.keys()].slice(0, BATCH.media);
    const items = unpack(await (await call(`export?media=${ids.join(",")}`)).arrayBuffer());
    if (!items.length) throw bad("a photo was removed during the export: try again");
    for (const { head, bytes } of items) {
      const about = todo.get(head.id);
      if (!about) throw bad("an unexpected photo");
      todo.delete(head.id);
      zip.add(`media/${head.id}`, bytes);
      media.push({ ...about, sha256: await sha256(bytes) });
    }
    onProgress?.({ done: media.length, total: start.media.length });
  }
  addTexts(zip, { trip: { docs: start.docs, media }, people: start.people, history, exportedAt: start.exportedAt });
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}

/** Open and check an archive (a File, or in Node `await fs.openAsBlob(path)`). Photos are read later, one by one. */
export async function openArchive(file) {
  let entries;
  try {
    ({ entries } = await unzip(file));
  } catch {
    throw bad("this is not a zip file");
  }
  const bytesOf = async (name, max) => {
    const e = Object.hasOwn(entries, name) ? entries[name] : null;
    if (!e) throw bad(`${name} is missing`);
    if (e.size > max) throw bad(`${name} is too large`);
    try {
      return new Uint8Array(await e.arrayBuffer());
    } catch {
      throw bad(`${name} is damaged`);
    }
  };
  const parse = (name, text) => {
    try {
      return JSON.parse(text);
    } catch {
      throw bad(`${name} is damaged`);
    }
  };
  const manifest = parse("manifest.json", dec.decode(await bytesOf("manifest.json", 100_000)));
  if (manifest?.format !== FORMAT) throw bad("this zip is not an exported trip");
  if (manifest.version !== VERSION)
    throw bad(`this file is of version ${manifest.version}; this app reads version ${VERSION}`);

  const raw = {};
  for (const name of ["trip.json", "people.json", "history.ndjson"]) raw[name] = await bytesOf(name, 300_000_000);
  const trip = parse("trip.json", dec.decode(raw["trip.json"]));
  const people = parse("people.json", dec.decode(raw["people.json"]));
  if (!Array.isArray(trip?.docs) || !Array.isArray(trip.media) || !Array.isArray(people))
    throw bad("trip.json or people.json is damaged");

  const skipped = [];
  const docs = [];
  const seen = new Set();
  const once = (key) => {
    if (seen.has(key)) throw bad(`${key} is there twice`);
    seen.add(key);
  };
  for (const d of trip.docs) {
    if (!plain(d) || !ARCHIVED.includes(d.col) || !validId(d.col, d.id)) {
      skipped.push({ col: String(d?.col), id: String(d?.id), why: "not a document of a trip" });
      continue;
    }
    once(`${d.col}/${d.id}`);
    const r = d.data === null && d.deleted ? {} : cleanDoc(d.col, d.id, d.data);
    if (r.error) skipped.push({ col: d.col, id: d.id, why: r.message || r.error });
    else docs.push(d);
  }
  for (const m of trip.media) {
    if (!plain(m) || !BLOB_ID.test(m.id) || !Object.hasOwn(entries, `media/${m.id}`))
      throw bad(`the photo ${m?.id} is missing`);
    once(`media/${m.id}`);
    const size = entries[`media/${m.id}`].size;
    if (size > MAX_FILE) throw bad(`the photo ${m.id} is too large`);
    if (m.size !== size) throw bad(`the photo ${m.id} is damaged`);
  }
  for (const p of people) {
    if (!plain(p) || !PERSON_ID.test(p.id) || typeof p.name !== "string" || !p.name.trim() || !ROLES.includes(p.role))
      throw bad("people.json is damaged");
    once(`people/${p.id}`);
  }
  const history = [];
  let last = 0;
  const lines = dec.decode(raw["history.ndjson"]).split("\n").filter(Boolean);
  for (const line of lines) {
    const row = parse("history.ndjson", line);
    if (
      !Number.isSafeInteger(row?.id) ||
      row.id <= last ||
      row.id > LIMITS.number ||
      !(Math.abs(row.at ?? 0) <= 8.64e15)
    )
      throw bad("history.ndjson is damaged"); // (the last date there is)
    last = row.id;
    if (row.col !== "people") history.push(row.col === "meet" ? { ...row, changes: {}, data: null } : row); // sign-ins are not part of a trip
  }
  const c = manifest.counts;
  if (
    c &&
    (c.docs !== trip.docs.length ||
      c.media !== trip.media.length ||
      c.people !== people.length ||
      c.history !== lines.length)
  )
    throw bad("the file is not complete");

  const key = await sha256(enc.encode((await Promise.all(Object.values(raw).map(sha256))).join("")));
  return {
    key,
    manifest,
    docs,
    media: trip.media,
    people,
    history,
    last,
    skipped,
    bytes: spaceFor(docs, trip.media, history),
    photo: (id) => bytesOf(`media/${id}`, MAX_FILE),
  };
}

/** What an archive needs in a trip at least: of each document's history only the versions that a full trip keeps too. */
function spaceFor(docs, media, history) {
  const size = (x) => (x ? enc.encode(JSON.stringify(x)).length : 0);
  const seen = new Map();
  let bytes = media.reduce((s, m) => s + m.size, 0) + docs.reduce((s, d) => s + size(d.data), 0);
  for (const r of [...history].reverse()) {
    const doc = `${r.col}/${r.doc_id}`;
    const n = seen.get(doc) || 0;
    if (r.data) seen.set(doc, n + 1);
    if (n < Math.min(...LIMITS.versions)) bytes += size(r.data) + size(r.changes);
  }
  return bytes;
}

/** items in groups of at most `rows`, and about `bytes` as JSON. */
function* batches(items, rows, bytes) {
  let group = [];
  let size = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length;
    if (group.length && (group.length >= rows || size + n > bytes)) {
      yield group;
      group = [];
      size = 0;
    }
    group.push(item);
    size += n;
  }
  if (group.length) yield group;
}

/**
 * Put an opened archive into an empty trip. request: as for exportTrip, by its owner (or with an import token).
 * Can be run again after it stopped anywhere: it sends only what is missing. Returns what the trip then holds.
 * If this archive was imported before and the trip still has places, nothing is sent: the result is that of the first time,
 * with alreadyImported, when that was.
 * From its first request on, the trip takes no edits until it is done. So the photos are checked before, and when it
 * turns out that it can't be finished (no space left, something in it is refused), it is cancelled. cancelImport is for one that somebody gave up.
 * @param {import("./archive.js").TripRequest} request @param {import("./archive.js").Archive} archive @param {import("./archive.js").TransferOptions} [options]
 */
export async function importTrip(request, archive, { onProgress, wait } = {}) {
  const call = caller(request, wait);
  const { key, docs, history, media, people, last } = archive;
  const post = async (body) =>
    (
      await call("import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, ...body }),
      })
    ).json();
  const photo = async (m) => {
    const bytes = await archive.photo(m.id);
    const hash = await sha256(bytes);
    if (m.sha256 && m.sha256 !== hash) throw bad(`the photo ${m.id} is damaged`);
    if (!imageType(bytes)) throw bad(`the photo ${m.id} is not a JPEG, PNG or WebP picture`);
    return { head: { id: m.id, created_at: m.created_at, sha256: hash }, bytes };
  };
  for (const m of media) await photo(m);
  const begun = await post({ step: "begin", last, bytes: archive.bytes });
  if (begun.done) return { ...begun.result, alreadyImported: begun.alreadyImported };
  try {
    return await sendAll();
  } catch (e) {
    if (e.code === "bad_archive" || [400, 413, 507].includes(e.status))
      await cancelImport(request, { wait, key }).catch(() => {});
    throw e;
  }
  async function sendAll() {
    // Documents and history first: a photo nothing refers to could be taken for an unused upload.
    for (const group of batches(docs, BATCH.docs, BATCH.bytes / 2)) await post({ step: "docs", docs: group });
    for (const group of batches(
      history.filter((r) => r.id > begun.history),
      BATCH.rows,
      BATCH.bytes / 2,
    ))
      await post({ step: "history", rows: group });
    const have = new Set(begun.media);
    const total = media.length;
    let batch = [];
    let size = 0;
    let done = media.filter((m) => have.has(m.id)).length;
    onProgress?.({ done, total });
    const send = async () => {
      if (!batch.length) return;
      await call(`import?key=${key}`, {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: pack(batch),
      });
      done += batch.length;
      batch = [];
      size = 0;
      onProgress?.({ done, total });
    };
    for (const m of media) {
      if (have.has(m.id)) continue;
      if (size + m.size > BATCH.bytes || batch.length >= BATCH.media) await send();
      const item = await photo(m);
      batch.push(item);
      size += item.bytes.byteLength;
    }
    await send();
    return (
      await post({
        step: "finish",
        people,
        docs: docs.map((d) => `${d.col}/${d.id}`),
        media: media.map((m) => m.id),
        history: history.length,
      })
    ).result;
  }
}

/** Give up an unfinished import: the trip is as it was before it. false: there was none. key: only
 * if it is of this archive.
 * @param {import("./archive.js").TripRequest} request @param {import("./archive.js").TransferOptions & {key?: string}} [options] */
export async function cancelImport(request, { wait, key } = {}) {
  const r = await caller(request, wait)("import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ step: "cancel", key }),
  });
  return (await r.json()).cancelled;
}
