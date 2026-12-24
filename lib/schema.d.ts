// Types for lib/schema.js, and the types the Worker's parts share. What they mean: docs/CONTRACTS.md and docs/API.md.
export type Role = "owner" | "editor" | "member" | "viewer" | "assistant";
/** A kind of document. */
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
/** What a write answers. */
export type WriteResult = Written | Failure;
/** A document as it is now, or null. */
export type ReadResult = { data: Doc; version: number; seq: number } | null;
/** What to find in the history. */
export type ActivityQuery = {
  limit?: number;
  who?: string;
  doc?: string;
  before?: number;
  withImports?: boolean;
  kind?: "access" | "deleted" | "places" | "settings";
  q?: string;
};
/** One row of the history. */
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
/** What worker/trip/store.js offers. */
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
/** What answers a route. */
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

/** How many migrations a trip has when it is up to date (worker/trip/migrations.js counts them itself; a test compares the two). */
export const SCHEMA_VERSION: number;
/** The kinds of documents (docs.col). */
export const COLLECTIONS: Collection[];
/** The ids in the collection "trip": the settings and the trip info. */
export const TRIP_DOCS: string[];
/** What the doc route takes. */
export const DOC_COLLECTIONS: Collection[];
/** What a person can be in a trip. */
export const ROLES: Role[];
/** A trip's state (meta.status). archived: everything reads, nothing writes. deleted: every trip route answers 410. */
export const STATUSES: TripStatus[];
/** The names of the icons (lib/shared.js). */
export const ICONS: string[];
/** The names of the templates (lib/presets.js). */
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
/** The code of "Add a phone". */
export const CODE: { length: number; ttlMs: number; alphabet: string };
/** Error code → HTTP status. */
export const ERRORS: Record<string, number>;
/** An error result, as write() returns it and routes send it. */
export function fail(error: string, message?: string, more?: Record<string, unknown>): Failure;
/** A trip's id. */
export const TRIP_ID: RegExp;
/** A person's id. No dots: a mark's id is <placeId>.<personId>. */
export const PERSON_ID: RegExp;
/** A document's id (the languages, marks and pins have stricter ones: validId). */
export const DOC_ID: RegExp;
/** The header x-op-id: random, made by the app once per edit. */
export const OP_ID: RegExp;
/** A photo's id; with -s its small version. */
export const BLOB_ID: RegExp;
/** "<tripId>~<secret>" (invitations, session cookies, assistants' tokens) → {tripId, secret}, or null. */
export function parseToken(token: unknown): { tripId: string; secret: string } | null;
/** The cookie of one trip. __Host- : only over https, only for this address, for all of its paths. */
export function cookieName(tripId: string): string;
/** The cookie of the site's host. */
export const HOST_COOKIE: string;
/** The id of someone's "want to go" on a place. */
export function markId(placeId: string, personId: string): string;
/** The two ids in a mark's id, or null. */
export function parseMarkId(id: string): { placeId: string; personId: string } | null;
/** First path parts that mean something else. */
export const RESERVED_SLUGS: string[];
/** The shape of a page address. okSlug also refuses the reserved words. */
export const SLUG: RegExp;
/** Whether a trip may be called this (that no other trip is: ask the Registry). */
export function okSlug(slug: unknown): slug is string;
/** A first suggestion from the trip's city and start date: "lisbon-2027". The Registry adds -2, -3… when it is taken. */
export function suggestSlug(city?: string | null, start?: string | null): string;
/** The role a session acts with. */
export function actingRole(person: { role: Role }, session: { passkey_at?: number | null } | null | undefined): Role;
/** Whether the passkey was checked in the last few minutes (the actions that need this are listed in docs/CONTRACTS.md). */
export function isFresh(session: { passkey_at?: number | null } | null | undefined, now: number): boolean;
/** The tables of a trip (lib/tables.js). */
export const TABLES_SQL: string[];
/** The tables of the Registry (lib/tables.js). */
export const REGISTRY_SQL: string[];
/** What a field of a place can hold. */
export type FieldSpec = {
  type: string;
  max?: number;
  min?: number;
  values?: string[];
  of?: FieldSpec;
  pattern?: RegExp;
  hard?: boolean;
};
/** Every field a place can have, with its type and limit. */
export const PLACE_FIELDS: Record<string, FieldSpec>;
/** Fields older versions wrote. */
export const REMOVED_FIELDS: string[];
/** The fields of a place that can be translated ("text" is the trip info's). */
export const PLACE_TR_FIELDS: string[];
/** Whether an assistant suggested this place ("claude" is what assistants were called before). */
export function byAssistant(p: { by?: unknown } | null | undefined): boolean;
/** What the trip's settings say about places: its categories and its own fields. */
export type PlaceContext = { cats?: string[]; fields?: import("./shared").TripField[] };
/** The trip's category keys and own fields, for checking places. */
export function placeContext(config: unknown): Required<PlaceContext>;
/** Whether col/id names a document at all. */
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
/** Check the whole document as it will be stored (a patch sends only part of it). patch: the cleaned patch, if it was one. */
export function checkDoc(col: string, id: string, doc: Doc, opts?: { mode?: Mode; patch?: Doc | null }): Failure | null;
/** Fields where a lost change hurts: a write that names the version it started from (x-base-version) is refused when someone else changed them since. "*" is any field. */
export const GUARDED: Record<string, string[]>;
/** Would this write undo someone's change to a guarded field? Only fields it touches count, so marking a place done never blocks an edit of its notes. w: {mode, body (cleaned), base: the document as it was at the version the writer started from (null: not known any more), current}. */
export function conflicts(
  col: string,
  id: string,
  w: { mode: Mode; body: Doc | null; base: Doc | null; current: Doc | null },
): boolean;
/** May this actor make this write? Returns null or {error, status}. w: {col, id, mode, body (cleaned), deleted: the document is deleted now (pass it for every mode), allow: the trip's config.assistant, what its owner lets an assistant do; langs: the trip's languages (null: not checked), the only ones a member may write notes in}. */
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
/** A place's fields as a JSON schema. cats: the trip's category keys (default: the built-in ones). */
export function placeJsonSchema(cats?: string[]): {
  type: "object";
  properties: Record<string, object>;
  additionalProperties: false;
};
