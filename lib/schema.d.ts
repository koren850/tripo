// Types for lib/schema.js, and the types the Worker's parts share. What they mean: docs/CONTRACTS.md and docs/API.md.
export type Role = "owner" | "editor" | "member" | "viewer" | "assistant";
export type Collection = "trip" | "places" | "marks" | "meet" | "i18n";
export type TripStatus = "active" | "archived" | "deleted";
export type Mode = "create" | "set" | "patch" | "delete" | "restore";
export type Doc = Record<string, unknown>;
export type Actor = { id: string; name: string; role: Role; sessionId?: string; passkeyAt?: number | null }; // role: see actingRole
export type Failure = {
  error: string;
  status: number;
  message?: string;
  current?: { data: Doc | null; version: number; seq: number };
};

/* ---------- the store (worker/trip/{db,store}.js) ---------- */
export type DB = {
  all<Row = Record<string, unknown>>(sql: string, ...args: unknown[]): Row[];
  run(sql: string, ...args: unknown[]): void;
  tx<T>(fn: () => T): T;
};
export type WriteRequest = {
  actor: Actor;
  col: Collection;
  id: string;
  mode: Mode;
  body?: Doc | null;
  opId?: string;
  baseVersion?: number;
};
export type Written = {
  ok: true;
  action: "create" | "update" | "delete" | "restore" | "none";
  seq: number;
  version: number;
  data: Doc | null;
  changes: Record<string, [unknown, unknown]>;
};
export type WriteResult = Written | Failure;
export type ReadResult = { data: Doc; version: number; seq: number } | null;
export type ActivityQuery = {
  limit?: number;
  who?: string;
  doc?: string;
  before?: number;
  withImports?: boolean;
  kind?: "access" | "deleted" | "places" | "settings";
  q?: string;
};
export type ActivityRow = {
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
  restorable: boolean;
};
export type Store = {
  write(db: DB, req: WriteRequest): WriteResult;
  read(db: DB, col: Collection, id: string): ReadResult;
  list(db: DB, col: Collection): { id: string; data: Doc; version: number; seq: number }[];
  activity(db: DB, query?: ActivityQuery): ActivityRow[];
  restore(db: DB, req: { actor: Actor; entry: number; opId?: string }): WriteResult & { col?: Collection; id?: string };
};

/* ---------- routes, run inside the Trip object after auth ---------- */
export type Client = { personId: string; role: Role; sessionId: string; people: boolean };
export type Message = { type: "doc" | "people" | "epoch" | "kick"; sids?: string[]; [k: string]: unknown };
export type Ctx = {
  db: DB;
  actor: Actor;
  params: Record<string, string>; // the path's :names, and tripId
  broadcast(msg: Message, filter?: (client: Client) => boolean): void;
  now: number;
};
export type Handler = (req: Request, ctx: Ctx) => Response | Promise<Response>;
/** What a module in worker/routes/ exports as `routes`: "METHOD path" (under /t/<id>/api/) → handler. */
export type Routes = Record<string, Handler>;

/** GET /t/<id>/api/docs?since&epoch&lang */
export type DocsResponse = {
  epoch: string;
  seq: number;
  me: { id: string; name: string; role: Role; passkey?: "create" | "confirm" };
  roster: { id: string; name: string }[];
  assistant?: true;
  lang: string;
  status: TripStatus;
  docs: { col: Collection; id: string; version: number; seq: number; deleted: boolean; data: Doc | null }[];
};

export const SCHEMA_VERSION: number;
export const COLLECTIONS: Collection[];
export const TRIP_DOCS: string[];
export const DOC_COLLECTIONS: Collection[];
export const ROLES: Role[];
export const STATUSES: TripStatus[];
export const ICONS: string[];
export const TEMPLATES: string[];
/** Every size, number and time that is limited, for the Worker, the app and the scripts. Listed in docs/CONTRACTS.md, "Limits". */
export const LIMITS: {
  tripBytes: number;
  versions: number[];
  docChars: number;
  requestBytes: number;
  photoBytes: number;
  thumbBytes: number;
  opDays: number;
  devices: { min: number; max: number; default: number };
  inviteDays: { min: number; max: number; default: number };
  challengeMs: number;
  freshMs: number;
  importMs: number;
  idleDays: number;
  note: number;
  number: number;
};
export const CODE: { length: number; ttlMs: number; alphabet: string };
export const ERRORS: Record<string, number>;
export function fail(error: string, message?: string, more?: Record<string, unknown>): Failure;
export const TRIP_ID: RegExp;
export const PERSON_ID: RegExp;
export const DOC_ID: RegExp;
export const OP_ID: RegExp;
export const BLOB_ID: RegExp;
export function parseToken(token: unknown): { tripId: string; secret: string } | null;
export function cookieName(tripId: string): string;
export const HOST_COOKIE: string;
export function markId(placeId: string, personId: string): string;
export function parseMarkId(id: string): { placeId: string; personId: string } | null;
export const RESERVED_SLUGS: string[];
/** The shape of a page address. okSlug also refuses the reserved words. */
export const SLUG: RegExp;
/** Whether a trip may be called this (that no other trip is: ask the Registry). */
export function okSlug(slug: unknown): slug is string;
/** A first suggestion from the trip's city and start date: "lisbon-2027". The Registry adds -2, -3… when it is taken. */
export function suggestSlug(city?: string | null, start?: string | null): string;
export function actingRole(person: { role: Role }, session: { passkey_at?: number | null } | null | undefined): Role;
export function isFresh(session: { passkey_at?: number | null } | null | undefined, now: number): boolean;
export const TABLES_SQL: string[];
export const REGISTRY_SQL: string[];
export type FieldSpec = {
  type: string;
  max?: number;
  min?: number;
  values?: string[];
  of?: FieldSpec;
  pattern?: RegExp;
  hard?: boolean;
};
export const PLACE_FIELDS: Record<string, FieldSpec>;
export const REMOVED_FIELDS: string[];
export const PLACE_TR_FIELDS: string[];
export function byAssistant(p: { by?: unknown } | null | undefined): boolean;
export type PlaceContext = { cats?: string[]; fields?: import("./shared").TripField[] };
/** The trip's category keys and own fields, for checking places. */
export function placeContext(config: unknown): Required<PlaceContext>;
export function validId(col: string, id: unknown): boolean;
/**
 * Check and clean what a write sends, before it is applied. mode: "create" | "set" | "patch" | "delete" | "restore".
 * Returns {body} (what to apply) or {error, status, message}. ctx: placeContext(config) for places.
 */
export function checkWrite(
  col: string,
  id: string,
  mode: Mode,
  body: unknown,
  ctx?: PlaceContext,
): { body: Doc | null; error?: undefined } | Failure;
export function checkDoc(col: string, id: string, doc: Doc, opts?: { mode?: Mode; patch?: Doc | null }): Failure | null;
export const GUARDED: Record<string, string[]>;
export function conflicts(
  col: string,
  id: string,
  w: { mode: Mode; body: Doc | null; base: Doc | null; current: Doc | null },
): boolean;
export function canWrite(
  actor: Actor,
  w: {
    col: string;
    id: string;
    mode: Mode;
    body?: Doc | null;
    deleted?: boolean;
    allow?: { delete?: boolean; settings?: boolean } | null;
    langs?: string[] | null;
  },
): Failure | null;
/** A text cut in the middle of an emoji holds half a character, and an address made from it throws: "\ufffd" instead. */
export function wholeText(s: string): string;
export function docMessage(actor: Actor, col: Collection, id: string, result: Written, now: number): Message;
export function placeJsonSchema(cats?: string[]): {
  type: "object";
  properties: Record<string, object>;
  additionalProperties: false;
};
