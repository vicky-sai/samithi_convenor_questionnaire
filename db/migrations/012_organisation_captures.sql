CREATE TABLE organisation_capture (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  captured_at DATETIME(6) NOT NULL,
  source_mode ENUM('live','sample') NOT NULL,
  created_by BIGINT NOT NULL,
  unit_count INT NOT NULL,
  FOREIGN KEY(created_by) REFERENCES app_user(id)
);

CREATE TABLE organisation_capture_unit (
  capture_id BIGINT NOT NULL,
  unit_id BIGINT NOT NULL,
  parent_id BIGINT,
  level_id INT NOT NULL,
  locale_id BIGINT NOT NULL,
  kind ENUM('national','state','district','unit') NOT NULL,
  name VARCHAR(255) NOT NULL,
  category_id BIGINT,
  operational BOOLEAN,
  established_on DATE,
  PRIMARY KEY(capture_id,unit_id),
  UNIQUE(capture_id,level_id,locale_id),
  FOREIGN KEY(capture_id) REFERENCES organisation_capture(id),
  FOREIGN KEY(unit_id) REFERENCES stable_unit(id),
  FOREIGN KEY(category_id) REFERENCES category(id)
);

ALTER TABLE snapshot_import ADD capture_id BIGINT, ADD FOREIGN KEY(capture_id) REFERENCES organisation_capture(id);

-- The current tree is available in full for each previously managed cycle.
INSERT INTO organisation_capture(id,captured_at,source_mode,created_by,unit_count)
SELECT i.id,MIN(s.captured_at),COALESCE(i.source_mode,'live'),i.created_by,SUM(s.level_kind='unit')
FROM assessment_cycle c JOIN snapshot_import i ON i.id=c.snapshot_generation
JOIN organisation_snapshot s ON s.AssessmentCycleID=c.AssessmentCycleID
WHERE s.level_kind IS NOT NULL GROUP BY i.id,i.source_mode,i.created_by;

INSERT INTO organisation_capture_unit(capture_id,unit_id,parent_id,level_id,locale_id,kind,name,category_id,operational,established_on)
SELECT c.snapshot_generation,s.unit_id,p.unit_id,s.AdminLevelID,s.LocaleID,s.level_kind,s.name,s.category_id,s.operational,s.established_on
FROM assessment_cycle c JOIN organisation_capture h ON h.id=c.snapshot_generation
JOIN organisation_snapshot s ON s.AssessmentCycleID=c.AssessmentCycleID
LEFT JOIN organisation_snapshot p ON p.AssessmentCycleID=s.AssessmentCycleID AND p.AdminLevelID=s.ParentAdminLevelID AND p.LocaleID=s.ParentLocaleID;

UPDATE snapshot_import i JOIN organisation_capture h ON h.id=i.id SET i.capture_id=h.id;
