// A whole trip as one zip file, and how it gets out of a trip and into another. Web APIs only: the same code runs in the
// app, in Node (scripts/import-trip.mjs, scripts/legacy-export.mjs) and, for the shared parts, in the Worker
// (worker/routes/archive.ts, the other end of the requests made here).
//
//   manifest.json    {format: "tripmap", version: 1, exportedAt, counts}
//   trip.json        {docs: [{col, id, version, updated_at, deleted?, data}], media: [{id, type, size, created_at, sha256}]}
//   people.json      [{id, name, role, lang, created_at, removed?}]   the owner the importing person becomes comes first
//   history.ndjson   one history row per line, oldest first: {id, at, who_id, who, action, col, doc_id, name, changes, version, data}
//   media/<blobId>   the photos (<id>, and <id>-s for the small one)
//
// Never in it: links, sessions, passkeys, sign-in history, meet pins.
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { type ZipEntry, unzip } from "unzipit";
import { BLOB_ID, LIMITS, PERSON_ID, ROLES, WHO_SET, checkDoc, checkWrite, validId } from "./schema.ts";
import type { Collection, Doc, Failure, Role } from "./types.ts";
import { isObject, toHex } from "./util.ts";

/** A document in an archive (trip.json). A deleted one is there too, with `deleted`. */
export type ArchivedDoc = {
  col: Collection;
  id: string;
  version: number;
  updated_at: number;
  deleted?: true;
  data: Doc | null;
};
/** id: a blob id (…-s: the small photo). size in bytes; sha256 as hex. */
export type ArchivedPhoto = { id: string; type: string; size: number; created_at: number; sha256?: string };
/** removed: when the person was removed (ms). */
export type ArchivedPerson = {
  id: string;
  name: string;
  role: Role;
  lang: string;
  created_at: number;
  removed?: number;
};
/** One change in the archive's history. */
export type ArchivedRow = {
  id: number;
  at: number;
  who_id: string | null;
  who: string;
  action: string;
  col: string;
  doc_id: string;
  name: string | null;
  changes: Record<string, [unknown, unknown]>;
  version: number | null;
  data: Doc | null;
};
/** What the archive says about itself: manifest.json. */
export type Manifest = {
  format: "tripmap";
  version: 1;
  exportedAt?: number;
  counts?: { docs: number; media: number; people: number; history: number };
};
/** An opened archive. key: its fingerprint. last: the newest history id. bytes: the space it needs in a trip, at
 *  least. */
export type Archive = {
  key: string;
  manifest: Manifest;
  docs: ArchivedDoc[];
  media: ArchivedPhoto[];
  people: ArchivedPerson[];
  history: ArchivedRow[];
  last: number;
  bytes: number;
  skipped: { col: string; id: string; why: string }[]; // documents that can't be imported: tell the person
  photo(id: string): Promise<Uint8Array<ArrayBuffer>>;
};
/** What the trip holds after an import. owner: who the importing person now is. */
export type ImportResult = {
  epoch: string;
  owner: { id: string; name: string };
  bytes: number;
  places: number;
  marks: number;
  languages: number;
  docs: number;
  history: number;
  media: number;
  people: number;
  alreadyImported?: number; // when (ms) this archive was imported before: nothing was sent now, and the counts are of then
};
/** fetch for a path under /t/<tripId>/api/, with the person's cookie or an import token. */
export type TripRequest = (path: string, init?: RequestInit) => Promise<Response>;
/** done and total count photo files. wait: for tests. */
export type TransferOptions = {
  onProgress?: (p: { done: number; total: number }) => void;
  wait?: (ms: number) => Promise<void>;
};
/** One file of a pack: its head (id and more) and its bytes. */
export type PackItem = { head: Record<string, any>; bytes: Uint8Array };
/** A zip that is being written: add files, then end it. */
export type ZipSink = { add(name: string, bytes: Uint8Array): void; end(): void };

/** In manifest.json: which kind of file it is, and which version of the format. */
export const FORMAT: "tripmap" = "tripmap";
/** The version of the format, in manifest.json beside FORMAT. */
export const VERSION: 1 = 1;
/** What one request of an import or export carries, about. */
export const BATCH = {
  bytes: 4_000_000,
  rows: 500,
  docs: 200,
  media: 100,
};
/** One photo at most (Cloudflare stores up to 8 MB in a row). The app's own uploads are far smaller. */
export const MAX_FILE = 7_500_000;
/** The collections an archive holds. Meet pins say where someone is now: they stay behind. */
export const ARCHIVED: Collection[] = ["trip", "places", "marks", "comments", "i18n"];
/** The last moment a date can say (ms): a later one in a history row is not a date. */
export const LATEST = 8.64e15;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
/** SHA-256 of bytes, as hex. (The one in worker/tokens.ts takes a text.) */
export const sha256 = async (bytes: BufferSource): Promise<string> =>
  toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));

/** code: "bad_archive" (the file), or the server's error code with its HTTP status. */
export class ArchiveError extends Error {
  code: string;
  status?: number;
  constructor(code: string, message?: string, status?: number) {
    super(message || code);
    this.name = "ArchiveError";
    this.code = code;
    this.status = status;
  }
}
const badArchive = (message: string) => new ArchiveError("bad_archive", message);

/* ---------- many files in one body ---------- */
/** 4 bytes: the length of the list; the list as JSON [{…head, n}]; then the files, n bytes each. */
export function pack(items: PackItem[]): Uint8Array<ArrayBuffer> {
  const list = encoder.encode(JSON.stringify(items.map((item) => ({ ...item.head, n: item.bytes.byteLength }))));
  const total = items.reduce((sum, item) => sum + item.bytes.byteLength, 0);
  const out = new Uint8Array(4 + list.byteLength + total);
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
export function unpack(buffer: ArrayBuffer): { head: Record<string, any>; bytes: Uint8Array<ArrayBuffer> }[] {
  const size = buffer.byteLength;
  const length = size >= 4 ? new DataView(buffer).getUint32(0) : Infinity;
  if (4 + length > size) throw badArchive("not a pack of files");
  const list = JSON.parse(decoder.decode(new Uint8Array(buffer, 4, length)));
  let at = 4 + length;
  const items = list.map(({ n, ...head }: Record<string, any> & { n: number }) => {
    if (!Number.isInteger(n) || n < 0 || at + n > size) throw badArchive("not a pack of files");
    const bytes = new Uint8Array(buffer, at, n);
    at += n;
    return { head, bytes };
  });
  if (at !== size) throw badArchive("not a pack of files");
  return items;
}

/** What a photo is, from its first bytes (not from what someone says it is), or null. */
export function imageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const startsWith = (...start: number[]) => start.every((byte, i) => bytes[i] === byte);
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (startsWith(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return "image/png"; // "P", "N", "G" after the first
  return text(0, 4) === "RIFF" && text(8, 12) === "WEBP" ? "image/webp" : null;
}

/** A document as an import stores it: like a restore (what is not allowed any more is dropped), but it keeps who
 *  changed it and when. Returns {data} or {error, status, message}. */
export function cleanDoc(
  col: string,
  id: string,
  data: any,
): { data: Doc; error?: undefined } | (Failure & { data?: undefined }) {
  const checked = checkWrite(col, id, "restore", data);
  if (checked.error !== undefined) return checked;
  const doc = { ...(checked.body as Doc) };
  if (col !== "marks" && col !== "comments") {
    if (Number.isFinite(data.updatedAt)) doc.updatedAt = data.updatedAt;
    if (typeof data.updatedBy === "string") doc.updatedBy = data.updatedBy.slice(0, 100);
  }
  if (col === "places")
    for (const who of Object.values(WHO_SET)) if (PERSON_ID.test(data[who] || "")) doc[who] = data[who];
  return checkDoc(col, id, doc, { mode: "restore" }) || { data: doc };
}

/* ---------- writing the zip ---------- */
/** sink(chunk) gets the zip's bytes as they are made. Photos are stored as they are, texts are compressed. */
export function zipTo(sink: (chunk: Uint8Array<ArrayBuffer>) => void): ZipSink {
  let failed: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failed ||= err;
    else sink(chunk);
  });
  const add = (name: string, bytes: Uint8Array) => {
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
export function addTexts(
  zip: ZipSink,
  {
    trip,
    people,
    history,
    exportedAt,
  }: {
    trip: { docs: ArchivedDoc[]; media: ArchivedPhoto[] };
    people: ArchivedPerson[];
    history: (ArchivedRow | string)[];
    exportedAt: number;
  },
): void {
  const lines = history.map((row) => (typeof row === "string" ? row : JSON.stringify(row)));
  const manifest = {
    format: FORMAT,
    version: VERSION,
    exportedAt,
    counts: { docs: trip.docs.length, media: trip.media.length, people: people.length, history: lines.length },
  };
  zip.add("trip.json", encoder.encode(JSON.stringify(trip)));
  zip.add("people.json", encoder.encode(JSON.stringify(people)));
  zip.add("history.ndjson", encoder.encode(lines.map((l) => l + "\n").join("")));
  zip.add("manifest.json", encoder.encode(JSON.stringify(manifest)));
}

/* ---------- talking to a trip ---------- */
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** A TripRequest that throws an ArchiveError unless the answer is a good one. */
type Call = (path: string, init?: RequestInit) => Promise<Response>;
/** Every request made here can be repeated without harm, so a lost connection or a busy server is only tried again. */
function caller(request: TripRequest, wait = pause): Call {
  return async (path, init) => {
    for (let attempt = 1; ; attempt++) {
      let res = null;
      let lost: any = null;
      try {
        res = await request(path, init);
      } catch (e) {
        lost = e;
      }
      if (res?.ok) return res;
      const again = !res || res.status === 429 || (res.status >= 500 && res.status !== 507);
      if (!again || attempt >= 6) {
        if (!res) throw new ArchiveError("offline", `no answer: ${lost?.message || lost}`);
        const body: any = await res.json().catch(() => ({}));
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
 * The whole trip as a zip. request(path, init) → Response, for paths under /t/<tripId>/api/. The person must be an
 * owner who has just confirmed with a passkey (else 403 passkey_needed). onProgress({done, total}) in photos.
 */
export async function exportTrip(request: TripRequest, { onProgress, wait }: TransferOptions = {}): Promise<Blob> {
  const call = caller(request, wait);
  const start: any = await (await call("export")).json();
  const parts: Blob[] = [];
  const zip = zipTo((chunk) => parts.push(new Blob([chunk])));
  const history = await fetchHistory(call, start.history);

  const todo = new Map<string, ArchivedPhoto>(start.media.map((photo: ArchivedPhoto) => [photo.id, photo]));
  const media = [];
  while (todo.size) {
    const ids = [...todo.keys()].slice(0, BATCH.media);
    const items = unpack(await (await call(`export?media=${ids.join(",")}`)).arrayBuffer());
    if (!items.length) throw badArchive("a photo was removed during the export: try again");
    for (const { head, bytes } of items) {
      const photo = todo.get(head.id);
      if (!photo) throw badArchive("an unexpected photo");
      todo.delete(head.id);
      zip.add(`media/${head.id}`, bytes);
      media.push({ ...photo, sha256: await sha256(bytes) });
    }
    onProgress?.({ done: media.length, total: start.media.length });
  }

  addTexts(zip, { trip: { docs: start.docs, media }, people: start.people, history, exportedAt: start.exportedAt });
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}
/** Every history row, as a line of JSON. last: the newest id when the export began; count: how many there were. */
async function fetchHistory(call: Call, { last, count }: { last: number; count: number }) {
  const history = [];
  for (let after = 0; ;) {
    const text = await (await call(`export?history=${after}&to=${last}`)).text();
    const lines = text.split("\n").filter(Boolean);
    if (!lines.length) break;
    history.push(...lines);
    after = JSON.parse(lines[lines.length - 1]).id;
  }
  if (history.length !== count) throw badArchive("the history changed during the export: try again");
  return history;
}

/** Open and check an archive (a File, or in Node `await fs.openAsBlob(path)`). Photos are read later, one by one. */
export async function openArchive(file: Blob): Promise<Archive> {
  let entries;
  try {
    ({ entries } = await unzip(file));
  } catch {
    throw badArchive("this is not a zip file");
  }
  const manifest = parseJson("manifest.json", decoder.decode(await readEntry(entries, "manifest.json", 100_000)));
  if (manifest?.format !== FORMAT) throw badArchive("this zip is not an exported trip");
  if (manifest.version !== VERSION)
    throw badArchive(`this file is of version ${manifest.version}; this app reads version ${VERSION}`);

  const raw: Record<string, Uint8Array<ArrayBuffer>> = {};
  for (const name of ["trip.json", "people.json", "history.ndjson"])
    raw[name] = await readEntry(entries, name, 300_000_000);
  const trip = parseJson("trip.json", decoder.decode(raw["trip.json"]));
  const people = parseJson("people.json", decoder.decode(raw["people.json"]));
  if (!Array.isArray(trip?.docs) || !Array.isArray(trip.media) || !Array.isArray(people))
    throw badArchive("trip.json or people.json is damaged");

  const { docs, skipped } = checkDocs(trip.docs);
  checkPhotos(trip.media, entries);
  checkPeople(people);
  const { history, last, count } = readHistory(decoder.decode(raw["history.ndjson"]));
  const { counts } = manifest;
  const isComplete =
    !counts ||
    (counts.docs === trip.docs.length &&
      counts.media === trip.media.length &&
      counts.people === people.length &&
      counts.history === count);
  if (!isComplete) throw badArchive("the file is not complete");

  const hashes = await Promise.all(Object.values(raw).map(sha256));
  return {
    key: await sha256(encoder.encode(hashes.join(""))),
    manifest,
    docs,
    media: trip.media,
    people,
    history,
    last,
    skipped,
    bytes: spaceFor(docs, trip.media, history),
    photo: (id) => readEntry(entries, `media/${id}`, MAX_FILE),
  };
}

/** The files of a zip, by their names in it. */
type Entries = Record<string, ZipEntry>;
/** One file of the zip. Throws when it is missing, damaged or larger than max bytes. */
async function readEntry(entries: Entries, name: string, max: number) {
  const entry = Object.hasOwn(entries, name) ? entries[name] : null;
  if (!entry) throw badArchive(`${name} is missing`);
  if (entry.size > max) throw badArchive(`${name} is too large`);
  try {
    return new Uint8Array(await entry.arrayBuffer());
  } catch {
    throw badArchive(`${name} is damaged`);
  }
}
function parseJson(name: string, text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw badArchive(`${name} is damaged`);
  }
}
/** A function that throws when it is called with the same key again. */
function onlyOnce() {
  const seen = new Set();
  return (key: unknown) => {
    if (seen.has(key)) throw badArchive(`${key} is there twice`);
    seen.add(key);
  };
}

/** The documents that can be imported, and those that can't, with the reason. */
function checkDocs(all: any[]) {
  const once = onlyOnce();
  const docs: ArchivedDoc[] = [];
  const skipped: Archive["skipped"] = [];
  for (const doc of all) {
    if (!isObject(doc) || !ARCHIVED.includes(doc.col) || !validId(doc.col, doc.id)) {
      skipped.push({ col: String(doc?.col), id: String(doc?.id), why: "not a document of a trip" });
      continue;
    }
    once(`${doc.col}/${doc.id}`);
    const cleaned: Partial<Failure> = doc.data === null && doc.deleted ? {} : cleanDoc(doc.col, doc.id, doc.data);
    if (cleaned.error) skipped.push({ col: doc.col, id: doc.id, why: cleaned.message || cleaned.error });
    else docs.push(doc as ArchivedDoc);
  }
  return { docs, skipped };
}
/** Every photo in the list has its file, once, of the size the list says. Throws a message for people otherwise. */
function checkPhotos(media: ArchivedPhoto[], entries: Entries) {
  const once = onlyOnce();
  for (const photo of media) {
    if (!isObject(photo) || !BLOB_ID.test(photo.id) || !Object.hasOwn(entries, `media/${photo.id}`))
      throw badArchive(`the photo ${photo?.id} is missing`);
    once(`media/${photo.id}`);
    const size = entries[`media/${photo.id}`].size;
    if (size > MAX_FILE) throw badArchive(`the photo ${photo.id} is too large`);
    if (photo.size !== size) throw badArchive(`the photo ${photo.id} is damaged`);
  }
}
/** Everyone in the file has an id, a name and a role, and is there once. */
function checkPeople(people: ArchivedPerson[]) {
  const once = onlyOnce();
  for (const person of people) {
    const isRight =
      isObject(person) &&
      PERSON_ID.test(person.id) &&
      typeof person.name === "string" &&
      person.name.trim() &&
      ROLES.includes(person.role);
    if (!isRight) throw badArchive("people.json is damaged");
    once(`people/${person.id}`);
  }
}

/** The rows of history.ndjson. last: the newest id. count: how many lines the file has, also those that are left
 *  out. */
function readHistory(text: string) {
  const lines = text.split("\n").filter(Boolean);
  const history = [];
  let last = 0;
  for (const line of lines) {
    const row = parseJson("history.ndjson", line);
    const isNext = Number.isSafeInteger(row?.id) && row.id > last && row.id <= LIMITS.number;
    if (!isNext || !(Math.abs(row.at ?? 0) <= LATEST)) throw badArchive("history.ndjson is damaged");
    last = row.id;
    if (row.col === "people") continue; // sign-ins are not part of a trip
    history.push(row.col === "meet" ? { ...row, changes: {}, data: null } : row);
  }
  return { history, last, count: lines.length };
}

/** What an archive needs in a trip at least: of each document's history only the versions that a full trip keeps
 *  too. */
function spaceFor(docs: ArchivedDoc[], media: ArchivedPhoto[], history: ArchivedRow[]) {
  const sizeOf = (value: unknown) => (value ? encoder.encode(JSON.stringify(value)).length : 0);
  const photos = media.reduce((sum, photo) => sum + photo.size, 0);
  const documents = docs.reduce((sum, doc) => sum + sizeOf(doc.data), 0);
  let bytes = photos + documents;
  const versions = new Map(); // of each document, counted from the newest
  for (const row of [...history].reverse()) {
    const doc = `${row.col}/${row.doc_id}`;
    const newer = versions.get(doc) || 0;
    if (row.data) versions.set(doc, newer + 1);
    if (newer < Math.min(...LIMITS.versions)) bytes += sizeOf(row.data) + sizeOf(row.changes);
  }
  return bytes;
}

/** items in groups of at most `rows`, and about `bytes` as JSON. */
function* batches<Item>(items: Item[], rows: number, bytes: number) {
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
 * Put an opened archive into an empty trip. request: as for exportTrip, by its owner (or with an import token). Can be
 * run again after it stopped anywhere: it sends only what is missing. Returns what the trip then holds. If this archive
 * was imported before and the trip still has places, nothing is sent: the result is that of the first time, with
 * alreadyImported, when that was. From its first request on, the trip takes no edits until it is done. So the photos
 * are checked before, and when it turns out that it can't be finished (no space left, something in it is refused), it
 * is cancelled. cancelImport is for one that somebody gave up.
 */
export async function importTrip(
  request: TripRequest,
  archive: Archive,
  { onProgress, wait }: TransferOptions = {},
): Promise<ImportResult> {
  const call = caller(request, wait);
  const { key, docs, history, media, people, last } = archive;
  const step = async (body: { step: string; [more: string]: unknown }): Promise<any> =>
    (await call("import", jsonPost({ key, ...body }))).json();
  for (const photo of media) await photoItem(archive, photo);
  const begun = await step({ step: "begin", last, bytes: archive.bytes });
  if (begun.done) return { ...begun.result, alreadyImported: begun.alreadyImported };
  try {
    // Documents and history first: a photo nothing refers to could be taken for an unused upload.
    for (const group of batches(docs, BATCH.docs, BATCH.bytes / 2)) await step({ step: "docs", docs: group });
    const missing = history.filter((row) => row.id > begun.history);
    for (const group of batches(missing, BATCH.rows, BATCH.bytes / 2)) await step({ step: "history", rows: group });
    await sendPhotos(call, archive, new Set(begun.media), onProgress);
    const finished = await step({
      step: "finish",
      people,
      docs: docs.map((doc) => `${doc.col}/${doc.id}`),
      media: media.map((photo) => photo.id),
      history: history.length,
    });
    return finished.result;
  } catch (e: any) {
    const cantBeFinished = e.code === "bad_archive" || [400, 413, 507].includes(e.status);
    if (cantBeFinished) await cancelImport(request, { wait, key }).catch(() => {});
    throw e;
  }
}
const jsonPost = (body: object) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** A photo of the archive as pack() takes it. Throws when it is damaged or not a photo. */
async function photoItem(archive: Archive, { id, created_at, sha256: expected }: ArchivedPhoto) {
  const bytes = await archive.photo(id);
  const hash = await sha256(bytes);
  if (expected && expected !== hash) throw badArchive(`the photo ${id} is damaged`);
  if (!imageType(bytes)) throw badArchive(`the photo ${id} is not a JPEG, PNG or WebP picture`);
  return { head: { id, created_at, sha256: hash }, bytes };
}

/** Send the photos the trip doesn't have yet, several in one request. here: the ids of those it has. */
async function sendPhotos(call: Call, archive: Archive, here: Set<string>, onProgress: TransferOptions["onProgress"]) {
  const { key, media } = archive;
  const total = media.length;
  let done = media.filter((photo) => here.has(photo.id)).length;
  let batch: PackItem[] = [];
  let size = 0;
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
  for (const photo of media) {
    if (here.has(photo.id)) continue;
    if (size + photo.size > BATCH.bytes || batch.length >= BATCH.media) await send();
    const item = await photoItem(archive, photo);
    batch.push(item);
    size += item.bytes.byteLength;
  }
  await send();
}

/** Give up an unfinished import: the trip is as it was before it. false: there was none. key: only if it is of this
 *  archive. */
export async function cancelImport(
  request: TripRequest,
  { wait, key }: TransferOptions & { key?: string } = {},
): Promise<boolean> {
  const res = await caller(request, wait)("import", jsonPost({ step: "cancel", key }));
  return ((await res.json()) as { cancelled: boolean }).cancelled;
}
