// Types for lib/schema.js, and the types the Worker's parts share. What they mean: docs/CONTRACTS.md and docs/API.md.
export type Role = "owner" | "editor" | "member" | "viewer" | "assistant";
export type Collection = "trip" | "places" | "marks" | "meet" | "i18n";
/** archived: everything reads, nothing writes. deleted: in the trash. */
export type TripStatus = "active" | "archived" | "deleted";
/** set replaces the whole document, patch changes some fields, restore puts an old version back. */
export type Mode = "create" | "set" | "patch" | "delete" | "restore";
/** What a document holds: the fields of a place, the settings… */
export type Doc = Record<string, unknown>;
/** Who makes a request. role: see actingRole. Without sessionId: an assistant, or the import script. */
export type Actor = { id: string; name: string; role: Role; sessionId?: string; passkeyAt?: number | null };
/** An error, made with fail(). current: at a conflict, the document as it is now. */
export type Failure = {
  error: string;
  status: number;
  message?: string;
  current?: { data: Doc | null; version: number; seq: number };
};

/* ---------- the store (worker/trip/{db,store}.js) ---------- */
/** The database of one object: synchronous. tx runs fn in a transaction, all or nothing. */
export type DB = {
  all<Row = Record<string, unknown>>(sql: string, ...args: unknown[]): Row[];
  run(sql: string, ...args: unknown[]): void;
  tx<T>(fn: () => T): T;
};
/** baseVersion: the version the edit started from. opId: the same one again changes nothing. */
export type WriteRequest = {
  actor: Actor;
  col: Collection;
  id: string;
  mode: Mode;
  body?: Doc | null;
  opId?: string;
  baseVersion?: number;
};
/** action "none": nothing was different. changes: {field: [before, after]}. */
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
/** An open app, as the object knows its socket. people: it shows people, so it wants to hear of them. */
export type Client = { personId: string; role: Role; sessionId: string; people: boolean };
/** One document changed. */
export type DocMessage = {
  type: "doc";
  col: Collection;
  id: string;
  seq: number;
  version: number;
  deleted: boolean;
  data: Doc | null;
  by: string; // who: name and id
  byId: string;
  at: number;
  action: Written["action"];
};
/** What a route can tell the open apps (Ctx.broadcast). */
export type Message =
  | DocMessage
  | { type: "epoch" } // everything is different: drop the copy and pull again
  | { type: "status"; status: TripStatus; importing?: true } // archived, brought back, or an import began
  | { type: "people" } // someone's access changed: read the people again
  | { type: "kick"; sids: string[] }; // never sent: the object closes the sockets of these sessions
/** What an open app gets over the live connection. docs/API.md describes it for the app. */
export type LiveMessage =
  | Exclude<Message, { type: "kick" }>
  | {
      type: "hello"; // the first one
      epoch: string;
      seq: number;
      status: TripStatus;
      importing?: true;
      me: { id: string; name: string; role: Role };
      sid: string; // this session
      lang: string;
    }
  | { type: "presence"; online: string[]; devices: string[] } // who is here now: person ids, session ids
  | { type: "signedout" } // the last one: this session has ended (close 4001)
  | { type: "deleted" }; // the last one: the trip is in the trash (close 4010)
/** What every route of a trip gets. */
export type Ctx = {
  db: DB;
  actor: Actor; // as the request began: after an await, ask callerNow (worker/http.js)
  params: Record<string, string>; // the path's :names, and tripId
  now: number; // when the request began (ms)
  /** Tell the open apps. "people" goes only to those that show people, unless a filter says otherwise. */
  broadcast(msg: Message, filter?: (client: Client) => boolean): void;
  /** The Worker's files and variables: the app's texts, more sites for photos. */
  env: { ASSETS?: { fetch(req: Request): Promise<Response> }; PHOTO_HOSTS?: string };
  /** The object that keeps the page addresses. */
  registry: { setSlug(tripId: string, slug: string): Promise<{ slug: string } | Failure> };
  /** Answer with the live socket. watches: this app shows people. */
  accept(hello: Omit<Extract<LiveMessage, { type: "hello" }>, "type">, watches: boolean): Response;
  /** Keep the hash of an "add this phone" code in the Registry. */
  saveCode(code: { hash: string; tripId: string; personId: string; expiresAt: number }): Promise<void>;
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
  importing?: true;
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
/** The live message for a successful write. result: what write() returned. */
export function docMessage(actor: Actor, col: Collection, id: string, result: Written, now: number): DocMessage;
export function placeJsonSchema(cats?: string[]): {
  type: "object";
  properties: Record<string, object>;
  additionalProperties: false;
};
