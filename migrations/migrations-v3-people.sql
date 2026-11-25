-- v3: people (who can open the map) live in the database instead of a secret. Only SHA-256 hashes of link tokens are stored.
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer', 'claude')),
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  created_by TEXT,
  revoked_at INTEGER,
  last_seen INTEGER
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
