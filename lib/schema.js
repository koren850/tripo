// The data model of one trip, in one place to import from: this file passes on what the files below hold.
//   limits.js        sizes, times and numbers; the errors
//   ids.js           what documents, people, photos, tokens and page addresses are called
//   place-fields.js  what a place can hold
//   check-doc.js     what every other document can hold; a write, checked from end to end; two edits of the same text
//   permissions.js   roles, and who may write what
//   tables.js        the database
// Used by the Worker, the scripts and the app. docs/CONTRACTS.md explains it. Types: lib/schema.d.ts.
//
// What the names of the checks promise:
//   check…     what is wrong with a value, as a text or a Failure, or null
//   …Refusal   why it can't be done, as a Failure, or null
//   clean…     {value} or {body}: what is kept; or what is wrong: {message}, or a Failure for a whole document
// So null always means "go on". Server messages are plain English (the app shows its own, translated, texts by error code).
import { ICON_NAMES } from "./categories.js";
import { PRESETS } from "./presets.js";

export { REGISTRY_SQL, TABLES_SQL } from "./tables.js";
export { CODE, ERRORS, LIMITS, fail } from "./limits.js";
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
} from "./ids.js";
export {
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
export { GUARDED, UI_TEXT, checkDoc, checkWrite, conflicts, wholeText } from "./check-doc.js";
export { ROLES, actingRole, isFresh, writeRefusal } from "./permissions.js";

/** How many migrations a trip has when it is up to date (worker/trip/migrations.js counts them itself; a test compares the two). */
export const SCHEMA_VERSION = 1;
/** A trip's state (meta.status). archived: everything reads, nothing writes. deleted: every trip route answers 410. */
export const STATUSES = ["active", "archived", "deleted"];
/** Icon and template names, taken from where they are defined (the connector's tool schemas use these). */
export const ICONS = ICON_NAMES;
/** The names of the templates (lib/presets.js). */
export const TEMPLATES = Object.keys(PRESETS);

/** The live message for a successful write (the route broadcasts it). result: what write() returned. */
export const docMessage = (actor, col, id, result, now) => ({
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
