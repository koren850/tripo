-- v2: every change gets a global sequence number (activity.id) and a full snapshot, so any version can be restored.
ALTER TABLE activity ADD COLUMN version INTEGER;
ALTER TABLE activity ADD COLUMN data TEXT;
ALTER TABLE docs ADD COLUMN seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS docs_seq ON docs (seq);
