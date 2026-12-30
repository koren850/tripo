// The data model of one trip, in one place to import from: this file passes on what the files below hold.
//   limits.ts        sizes, times and numbers; the errors
//   ids.ts           what documents, people, photos, tokens and page addresses are called
//   place-fields.ts  what a place can hold
//   booking.ts        what a booking is for, when its place moves to another day
//   check-doc.ts     what every other document can hold; a write, checked from end to end; two edits of the same text
//   permissions.ts   roles, and who may write what
//   tables.ts        the database
//   types.ts         the types that the Worker's parts share
// Used by the Worker, the scripts and the app. docs/CONTRACTS.md explains it.
//
// What the names of the checks promise:
//   check…     what is wrong with a value, as a text or a Failure, or null
//   …Refusal   why it can't be done, as a Failure, or null
//   clean…     {value} or {body}: what is kept; or what is wrong: {message}, or a Failure for a whole document
// So null always means "go on". Server messages are plain English (the app shows its own, translated, texts by error code).
import { ICON_NAMES } from "./categories.ts";
import { PRESETS } from "./presets.ts";
import type { Actor, Collection, DocMessage, TripStatus, Written } from "./types.ts";

export type * from "./types.ts";
export { REGISTRY_SQL, TABLES_SQL } from "./tables.ts";
export { CODE, ERRORS, LIMITS, fail } from "./limits.ts";
export {
  BLOB_ID,
  COLLECTIONS,
  DOC_COLLECTIONS,
  DOC_ID,
  HOST_COOKIE,
  OP_ID,
  PERSON_ID,
  RESERVED_SLUGS,
  SLUG,
  TRIP_DOCS,
  TRIP_ID,
  cookieName,
  okSlug,
  parseCommentId,
  parseMarkId,
  personOf,
  parseSiteToken,
  parseToken,
  siteToken,
  suggestSlug,
  validId,
} from "./ids.ts";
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
} from "./place-fields.ts";
export { GUARDED, UI_TEXT, checkDoc, checkWrite, conflicts, wholeText } from "./check-doc.ts";
export { ROLES, actingRole, isFresh, writeRefusal } from "./permissions.ts";

/** How many migrations a trip has when it is up to date (worker/trip/migrations.ts counts them itself; a test
 *  compares the two). */
export const SCHEMA_VERSION = 1;
/** A trip's state (meta.status). archived: everything reads, nothing writes. deleted: every trip route answers 410. */
export const STATUSES: TripStatus[] = ["active", "archived", "deleted"];
/** Icon and template names, taken from where they are defined (the connector's tool schemas use these). */
export const ICONS = ICON_NAMES;
/** The names of the templates (lib/presets.ts). */
export const TEMPLATES = Object.keys(PRESETS);

/** The live message for a successful write (the route broadcasts it). result: what write() returned. */
export const docMessage = (actor: Actor, col: Collection, id: string, result: Written, now: number): DocMessage => ({
  type: "doc",
  col,
  id,
  seq: result.seq,
  version: result.version,
  deleted: !result.data,
  data: result.data,
  by: actor.name,
  byId: actor.id,
  at: now,
  action: result.action,
});
