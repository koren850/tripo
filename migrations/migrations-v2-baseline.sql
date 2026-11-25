-- Baseline: one "import" row per existing doc, holding its current state.
INSERT INTO activity (at, who, action, col, doc_id, name, changes, version, data)
  SELECT updated_at, 'Import', 'import', col, id, json_extract(data, '$.name'), '{}', version, data FROM docs WHERE deleted = 0 ORDER BY col, id;
UPDATE docs SET seq = (SELECT MAX(a.id) FROM activity a WHERE a.col = docs.col AND a.doc_id = docs.id);
