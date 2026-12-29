// Types for lib/schema.js, which passes on what the files below hold, and the types the Worker's parts share. What they
// mean: docs/CONTRACTS.md and docs/API.md.
export * from "./limits.js";
export * from "./ids.js";
export {
  type FieldSpec,
  type PlaceContext,
  PEOPLE_LISTS,
  PLACE_FIELDS,
  PLACE_TR_FIELDS,
  REMOVED_FIELDS,
  SERVER_FIELDS,
  WHO_SET,
  byAssistant,
  placeContext,
  placeJsonSchema,
} from "./place-fields.js";
export * from "./check-doc.js";
export * from "./permissions.js";

/** What someone may do on a trip. An assistant is a role of its own: it never manages people. */
export type Role = "owner" | "editor" | "member" | "viewer" | "assistant";
/** A kind of document. */
export type Collection = "trip" | "places" | "marks" | "comments" | "meet" | "i18n";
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
  env: { ASSETS?: { fetch(req: Request): Promise<Response> }; PHOTO_HOSTS?: string; PHOTON_URL?: string };
  /** The object that keeps the list of trips and their addresses. */
  registry: {
    setSlug(tripId: string, slug: string): Promise<{ slug: string } | Failure>;
    ownerSetStatus(tripId: string, status: "active" | "archived"): Promise<void>;
  };
  /** Answer with the live socket. watches: this app shows people. */
  accept(hello: Omit<Extract<LiveMessage, { type: "hello" }>, "type">, watches: boolean): Response;
  /** Keep the hash of an "add this phone" code in the Registry. */
  saveCode(code: { hash: string; tripId: string; personId: string; expiresAt: number }): Promise<void>;
};
/** What answers a route. */
export type Handler = (req: Request, ctx: Ctx) => Response | Promise<Response>;
/** What a module in worker/routes/ exports as `routes`: "METHOD path" (under /t/<id>/api/) → handler. */
export type Routes = Record<string, Handler>;

/** How many migrations a trip has when it is up to date (worker/trip/migrations.js counts them itself; a test compares the two). */
export const SCHEMA_VERSION: number;
/** A trip's state (meta.status). archived: everything reads, nothing writes. deleted: every trip route answers 410. */
export const STATUSES: TripStatus[];
/** The names of the icons (lib/categories.js). */
export const ICONS: string[];
/** The names of the templates (lib/presets.js). */
export const TEMPLATES: string[];
/** The tables of a trip (lib/tables.js). */
export const TABLES_SQL: string[];
/** The tables of the Registry (lib/tables.js). */
export const REGISTRY_SQL: string[];
/** The live message for a successful write. result: what write() returned. */
export function docMessage(actor: Actor, col: Collection, id: string, result: Written, now: number): DocMessage;
