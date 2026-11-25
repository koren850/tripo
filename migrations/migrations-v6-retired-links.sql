-- v6: links that no longer work (replaced by a new link, or the person was removed), so opening one says
-- "this link has expired, ask <owner> for a new one" instead of the plain private page. Hashes only, like people.
CREATE TABLE IF NOT EXISTS retired_links (
  token_hash TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  retired_at INTEGER NOT NULL,
  why TEXT -- "new-link" | "removed"
);
-- v6: how many devices each person's link may be signed in on at once (1–5, default 2). A link that is already in use on
-- that many devices refuses new sign-ins (a leaked link can't add devices), and the attempt shows in Activity.
-- The owner gets 3: their phone and computer, plus a slot for scripts and smoke tests (they sign out when done).
ALTER TABLE people ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 2;
UPDATE people SET max_devices = 3 WHERE role = 'owner';
