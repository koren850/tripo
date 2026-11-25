-- v6: links that no longer work (replaced by a new link, or the person was removed), so opening one says
-- "this link has expired, ask <owner> for a new one" instead of the plain private page. Hashes only, like people.
CREATE TABLE IF NOT EXISTS retired_links (
  token_hash TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  retired_at INTEGER NOT NULL,
  why TEXT -- "new-link" | "removed"
);
