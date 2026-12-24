// The SQL tables of a trip and of the Registry: what migration 1 makes. Sites that are online have run it, so nothing here
// ever changes. A new table or column is a new entry in worker/trip/migrations.js (or in worker/registry.js).
// Times are in ms. Secrets are only here as hashes. More about each column: docs/CONTRACTS.md, "Database tables".

const table = (name, ...columns) => `CREATE TABLE IF NOT EXISTS ${name} (${columns.join(", ")})`;

/** The same in a trip and in the Registry (there person_id is "host"). Only public keys are stored. */
const PASSKEYS_SQL = [
  table(
    "passkeys",
    "id TEXT PRIMARY KEY", // the credential id, base64url
    "person_id TEXT NOT NULL",
    "handle TEXT NOT NULL", // the user handle: the same for all passkeys of a person
    "public_key BLOB NOT NULL",
    "alg INTEGER NOT NULL", // -7 (ES256) or -257 (RS256)
    "counter INTEGER NOT NULL DEFAULT 0",
    "label TEXT",
    "created_at INTEGER NOT NULL",
    "last_used INTEGER",
  ),
  table(
    "challenges",
    "challenge TEXT PRIMARY KEY",
    "purpose TEXT NOT NULL", // create:<handle> | confirm | signin | code:<personId> (no challenge: which session made that code)
    "session_id TEXT",
    "expires_at INTEGER NOT NULL",
  ),
];

/** Run once in every new trip. */
export const TABLES_SQL = [
  // single values; the keys: docs/CONTRACTS.md, "Meta: single values of a trip"
  table("meta", "k TEXT PRIMARY KEY", "v TEXT"),
  table(
    "docs",
    "col TEXT NOT NULL", // one of COLLECTIONS
    "id TEXT NOT NULL",
    "data TEXT", // the document as JSON
    "version INTEGER NOT NULL DEFAULT 1", // of this document
    "updated_at INTEGER NOT NULL",
    "deleted INTEGER NOT NULL DEFAULT 0", // 1: the row stays, because phones have to hear of it
    "seq INTEGER NOT NULL DEFAULT 0", // the trip's change number, for "what is new since…"
    "PRIMARY KEY (col, id)",
  ),
  "CREATE INDEX IF NOT EXISTS docs_seq ON docs (seq)",
  // the history
  table(
    "activity",
    "id INTEGER PRIMARY KEY AUTOINCREMENT",
    "at INTEGER NOT NULL",
    "who_id TEXT",
    "who TEXT NOT NULL", // the name they had then
    "action TEXT NOT NULL",
    "col TEXT NOT NULL",
    "doc_id TEXT NOT NULL",
    "name TEXT", // what the document was called
    "changes TEXT NOT NULL DEFAULT '{}'", // {field: [before, after]}
    "version INTEGER",
    "data TEXT", // the whole document at that version, for putting it back
  ),
  "CREATE INDEX IF NOT EXISTS activity_doc ON activity (doc_id, id)",
  // photos: <id>, and <id>-s for the small one
  table(
    "blobs",
    "id TEXT PRIMARY KEY",
    "type TEXT NOT NULL",
    "size INTEGER NOT NULL",
    "created_at INTEGER NOT NULL",
    "data BLOB NOT NULL", // last: a column after it can only be read through the whole photo
  ),
  table(
    "people",
    "id TEXT PRIMARY KEY",
    "name TEXT NOT NULL",
    "role TEXT NOT NULL",
    "token_hash TEXT UNIQUE", // assistants only
    "max_devices INTEGER NOT NULL DEFAULT 3",
    "lang TEXT NOT NULL DEFAULT 'en'",
    "created_at INTEGER NOT NULL",
    "revoked_at INTEGER", // removed then
    "owner_until INTEGER", // until then this person becomes an owner by creating a passkey
  ),
  // signed-in devices
  table(
    "sessions",
    "id TEXT PRIMARY KEY",
    "token_hash TEXT NOT NULL UNIQUE",
    "person_id TEXT NOT NULL",
    "device TEXT", // "iPhone · Safari"
    "created_at INTEGER NOT NULL",
    "last_seen INTEGER",
    "revoked_at INTEGER",
    "passkey_at INTEGER", // the passkey was last checked
    "enroll INTEGER NOT NULL DEFAULT 0", // 1: came from an owner's invitation, may create the passkey
  ),
  // edits already done, by x-op-id
  table("ops", "op_id TEXT PRIMARY KEY", "at INTEGER NOT NULL", "result TEXT NOT NULL"),
  // a personal invitation has person_id and max_uses 1; the group link has role
  table(
    "invites",
    "id TEXT PRIMARY KEY",
    "token_hash TEXT NOT NULL UNIQUE",
    "person_id TEXT",
    "role TEXT",
    "enroll INTEGER NOT NULL DEFAULT 0", // 1: an owner's, which lets them create a passkey
    "created_at INTEGER NOT NULL",
    "expires_at INTEGER",
    "max_uses INTEGER",
    "uses INTEGER NOT NULL DEFAULT 0",
    "revoked_at INTEGER",
  ),
  ...PASSKEYS_SQL,
];

/** Run once in the Registry. */
export const REGISTRY_SQL = [
  table("meta", "k TEXT PRIMARY KEY", "v TEXT"), // schema_version, and setup_used (worker/routes/setup.js)
  // a copy: the trip's own object is the truth
  table(
    "trips",
    "id TEXT PRIMARY KEY",
    "name TEXT NOT NULL",
    "status TEXT NOT NULL",
    "created_at INTEGER NOT NULL",
    "deleted_at INTEGER",
  ),
  table(
    "slugs",
    "slug TEXT PRIMARY KEY",
    "trip_id TEXT NOT NULL",
    "current INTEGER NOT NULL DEFAULT 1", // 0: an old name, which leads to the trip until another one takes it
  ),
  "CREATE UNIQUE INDEX IF NOT EXISTS slugs_current ON slugs (trip_id) WHERE current = 1",
  // "add this phone"
  table(
    "codes",
    "code_hash TEXT PRIMARY KEY",
    "trip_id TEXT NOT NULL",
    "person_id TEXT NOT NULL",
    "expires_at INTEGER NOT NULL",
  ),
  // the host's devices
  table(
    "sessions",
    "id TEXT PRIMARY KEY",
    "token_hash TEXT NOT NULL UNIQUE",
    "created_at INTEGER NOT NULL",
    "last_seen INTEGER",
    "revoked_at INTEGER",
    "passkey_at INTEGER",
    "enroll INTEGER NOT NULL DEFAULT 0",
  ),
  // for a connector of the host: planned, not built. It stays, because sites that are online have it
  table(
    "tokens",
    "id TEXT PRIMARY KEY",
    "token_hash TEXT NOT NULL UNIQUE",
    "name TEXT",
    "created_at INTEGER NOT NULL",
    "last_used INTEGER",
    "revoked_at INTEGER",
  ),
  // host sign-ins and recoveries, trips made and deleted
  table("log", "id INTEGER PRIMARY KEY AUTOINCREMENT", "at INTEGER NOT NULL", "action TEXT NOT NULL", "detail TEXT"),
  // limits on guessing (setup secret, codes, passkeys)
  table("tries", "k TEXT PRIMARY KEY", "n INTEGER NOT NULL", "reset_at INTEGER NOT NULL"),
  ...PASSKEYS_SQL,
];
