// Types for lib/archive.js: a whole trip as one zip file.
import type { Collection, Doc, Failure, Role } from "./schema.js";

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
/** What the archive says about itself: trip.json. */
export type Manifest = {
  format: "tripmap";
  version: 1;
  exportedAt?: number;
  counts?: { docs: number; media: number; people: number; history: number };
};
/** An opened archive. key: its fingerprint. last: the newest history id. bytes: the space it needs in a trip, at least. */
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
export const FORMAT: "tripmap";
/** The version of the format; an archive of another one is refused. */
export const VERSION: 1;
/** About how much one request of an import or export carries. */
export const BATCH: { bytes: number; rows: number; docs: number; media: number };
/** One photo at most (Cloudflare stores up to 8 MB in a row). */
export const MAX_FILE: number;
/** The collections an archive holds. */
export const ARCHIVED: Collection[];
/** The last moment a date can say (ms). */
export const LATEST: number;
/** What export and import throw. code: "bad_archive" (the file), or the server's error code with its HTTP status. */
export class ArchiveError extends Error {
  constructor(code: string, message?: string, status?: number);
  code: string;
  status?: number;
}
/** SHA-256 of bytes, as hex. */
export function sha256(bytes: BufferSource): Promise<string>;
/** Files as one body. 4 bytes: the length of the list; the list as JSON [{…head, n}]; then the files, n bytes each. */
export function pack(items: PackItem[]): Uint8Array<ArrayBuffer>;
/** The files of a pack. Throws when the body is cut short or not a pack. */
export function unpack(buffer: ArrayBuffer): { head: Record<string, any>; bytes: Uint8Array<ArrayBuffer> }[];
/** What a photo is, from its first bytes (not from what someone says it is), or null. */
export function imageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null;
/** A document as an import stores it: like a restore (what is not allowed any more is dropped), but it keeps who changed it and when. */
export function cleanDoc(
  col: string,
  id: string,
  data: unknown,
): { data: Doc; error?: undefined } | (Failure & { data?: undefined });
/** Make a zip: sink(chunk) gets its bytes as they are made. */
export function zipTo(sink: (chunk: Uint8Array<ArrayBuffer>) => void): ZipSink;
/** Write the archive's texts into a zip: everything but the photos, which the caller has added before (trip.media lists them, with their hashes). */
export function addTexts(
  zip: ZipSink,
  archive: {
    trip: { docs: ArchivedDoc[]; media: ArchivedPhoto[] };
    people: ArchivedPerson[];
    history: (ArchivedRow | string)[];
    exportedAt: number;
  },
): void;
/** The whole trip as a zip. request(path, init) → Response, for paths under /t/<tripId>/api/. */
export function exportTrip(request: TripRequest, options?: TransferOptions): Promise<Blob>;
/** Open and check an archive (a File, or in Node `await fs.openAsBlob(path)`). */
export function openArchive(file: Blob): Promise<Archive>;
/** Put an opened archive into an empty trip. request: as for exportTrip, by its owner (or with an import token). */
export function importTrip(request: TripRequest, archive: Archive, options?: TransferOptions): Promise<ImportResult>;
/** Give up an unfinished import: the trip is as it was before it. false: there was none. key: only if it is of this archive. */
export function cancelImport(request: TripRequest, options?: TransferOptions & { key?: string }): Promise<boolean>;
