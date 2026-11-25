-- v5: map tiles live in the database (per trip), like photos. Filled on demand from Esri World Street Map, or imported.
CREATE TABLE IF NOT EXISTS tiles (
  z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,
  data BLOB NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (z, x, y)
);
