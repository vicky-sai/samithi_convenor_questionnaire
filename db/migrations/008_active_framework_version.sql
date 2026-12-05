-- Old editions remain available by version to pinned assessment cycles.
UPDATE framework_version older
JOIN framework_version newer ON newer.framework_id=older.framework_id
  AND newer.status='PUBLISHED' AND newer.version_no>older.version_no
SET older.status='ARCHIVED' WHERE older.status='PUBLISHED';

ALTER TABLE framework_version
  ADD COLUMN active_edition TINYINT GENERATED ALWAYS AS (CASE WHEN status='PUBLISHED' THEN 1 ELSE NULL END) STORED,
  ADD UNIQUE KEY uq_framework_active_edition (framework_id,active_edition);
