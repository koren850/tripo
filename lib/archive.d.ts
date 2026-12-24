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
export type PackItem = { head: Record<string, any>; bytes: Uint8Array };
export type ZipSink = { add(name: string, bytes: Uint8Array): void; end(): void };

export const FORMAT: "tripmap";
export const VERSION: 1;
export const BATCH: { bytes: number; rows: number; docs: number; media: number };
export const MAX_FILE: number;
export const ARCHIVED: Collection[];
export class ArchiveError extends Error {
  constructor(code: string, message?: string, status?: number);
  code: string;
  status?: number;
}
export function sha256(bytes: BufferSource): Promise<string>;
export function pack(items: PackItem[]): Uint8Array<ArrayBuffer>;
export function unpack(buffer: ArrayBuffer): { head: Record<string, any>; bytes: Uint8Array<ArrayBuffer> }[];
export function imageType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null;
export function cleanDoc(
  col: string,
  id: string,
  data: unknown,
): { data: Doc; error?: undefined } | (Failure & { data?: undefined });
export function zipTo(sink: (chunk: Uint8Array<ArrayBuffer>) => void): ZipSink;
export function addTexts(
  zip: ZipSink,
  archive: {
    trip: { docs: ArchivedDoc[]; media: ArchivedPhoto[] };
    people: ArchivedPerson[];
    history: (ArchivedRow | string)[];
    exportedAt: number;
  },
): void;
export function exportTrip(request: TripRequest, options?: TransferOptions): Promise<Blob>;
export function openArchive(file: Blob): Promise<Archive>;
export function importTrip(request: TripRequest, archive: Archive, options?: TransferOptions): Promise<ImportResult>;
export function cancelImport(request: TripRequest, options?: TransferOptions & { key?: string }): Promise<boolean>;
