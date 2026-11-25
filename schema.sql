-- A new trip's database, complete (run once on an empty database). Older trips were upgraded with migrations/*.sql.
CREATE TABLE IF NOT EXISTS docs (
  col TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (col, id)
);
CREATE INDEX IF NOT EXISTS docs_updated ON docs (updated_at);
CREATE INDEX IF NOT EXISTS docs_seq ON docs (seq);
CREATE TABLE IF NOT EXISTS blobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  who TEXT NOT NULL,
  action TEXT NOT NULL,
  col TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  name TEXT,
  changes TEXT,
  version INTEGER,
  data TEXT
);
CREATE INDEX IF NOT EXISTS activity_who ON activity (who, id);
CREATE INDEX IF NOT EXISTS activity_doc ON activity (doc_id, id);
-- v3: people (who can open the map) live in the database instead of a secret. Only SHA-256 hashes of link tokens are stored.
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer', 'claude')),
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  created_by TEXT,
  revoked_at INTEGER,
  last_seen INTEGER,
  lang TEXT NOT NULL DEFAULT 'en', -- "en" or one of the trip's languages
  max_devices INTEGER NOT NULL DEFAULT 2 -- v6: devices the link may be signed in on at once (1–5)
);
CREATE INDEX IF NOT EXISTS people_token ON people (token_hash);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  person_id TEXT NOT NULL REFERENCES people(id),
  created_at INTEGER NOT NULL,
  last_seen INTEGER,
  user_agent TEXT,
  device TEXT,
  place TEXT,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS sessions_person ON sessions (person_id);
-- v6: links that no longer work (replaced by a new link, or the person was removed), so opening one says
-- "this link has expired, ask <owner> for a new one" instead of the plain private page. Hashes only, like people.
CREATE TABLE IF NOT EXISTS retired_links (
  token_hash TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  retired_at INTEGER NOT NULL,
  why TEXT -- "new-link" | "removed"
);

-- v5: map tiles live in the database (per trip), like photos. Filled on demand from Esri World Street Map, or imported.
CREATE TABLE IF NOT EXISTS tiles (
  z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,
  data BLOB NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (z, x, y)
);
