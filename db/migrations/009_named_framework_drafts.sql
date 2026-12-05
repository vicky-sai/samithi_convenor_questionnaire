-- Additional working copies have no publication number until they are published.
ALTER TABLE framework_version
  MODIFY version_no INT NULL,
  ADD COLUMN edition_name VARCHAR(100) NULL;

UPDATE framework_version v JOIN framework f ON f.id=v.framework_id
SET v.edition_name='Working draft', v.lock_version=f.portal_revision
WHERE v.status='DRAFT' AND v.version_no=0;
