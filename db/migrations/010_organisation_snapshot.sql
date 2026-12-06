ALTER TABLE organisation_snapshot
  ADD COLUMN level_kind ENUM('national','state','district','unit'),
  ADD COLUMN operational BOOLEAN,
  ADD COLUMN established_on DATE;

ALTER TABLE assessment_cycle
  ADD COLUMN snapshot_generation BIGINT,
  ADD COLUMN coverage_confirmed_at DATETIME(6),
  ADD FOREIGN KEY (snapshot_generation) REFERENCES snapshot_import(id);

ALTER TABLE snapshot_import
  ADD COLUMN operation VARCHAR(32),
  ADD COLUMN outcome VARCHAR(16),
  ADD COLUMN explanation VARCHAR(512);

CREATE TABLE snapshot_change (
  import_id BIGINT NOT NULL,
  unit_id BIGINT NOT NULL,
  attribute VARCHAR(32) NOT NULL,
  before_value VARCHAR(255),
  after_value VARCHAR(255),
  PRIMARY KEY(import_id,unit_id,attribute),
  FOREIGN KEY(import_id) REFERENCES snapshot_import(id),
  FOREIGN KEY(unit_id) REFERENCES stable_unit(id)
);

ALTER TABLE audit_event ADD COLUMN operation_detail VARCHAR(512);

CREATE TABLE organisation_service (
  service_code VARCHAR(40) PRIMARY KEY,
  endpoint_path VARCHAR(512) NOT NULL
);

CREATE VIEW convenor_organisation AS
SELECT a.external_subject AS phone,x.unit_id
FROM app_user a JOIN unit_crosswalk x ON x.source_key=CONCAT('sc-functional:',JSON_UNQUOTE(JSON_EXTRACT(a.portal_profile,'$.saiConnectSamithiId')))
WHERE JSON_UNQUOTE(JSON_EXTRACT(a.portal_profile,'$.role'))='convenor';

CREATE VIEW cycle_participant AS
SELECT c.source_code AS cycle_code,s.unit_id AS unitId,s.name AS samithi,cat.code AS category,
  p.name AS district,g.name AS state
FROM organisation_snapshot s JOIN assessment_cycle c ON c.AssessmentCycleID=s.AssessmentCycleID
JOIN category cat ON cat.id=s.category_id
JOIN organisation_snapshot p ON p.AssessmentCycleID=s.AssessmentCycleID AND p.AdminLevelID=s.ParentAdminLevelID AND p.LocaleID=s.ParentLocaleID
JOIN organisation_snapshot g ON g.AssessmentCycleID=p.AssessmentCycleID AND g.AdminLevelID=p.ParentAdminLevelID AND g.LocaleID=p.ParentLocaleID
WHERE s.level_kind='unit' AND s.selected=1 AND c.snapshot_generation IS NOT NULL;

INSERT INTO organisation_service(service_code,endpoint_path) VALUES ('hierarchy','/api/v1/organisation/snapshot');

-- Existing imported cycles retain their original write rules. Managed snapshots freeze at opening.
CREATE TRIGGER org_snapshot_frozen_update BEFORE UPDATE ON organisation_snapshot FOR EACH ROW BEGIN IF EXISTS(SELECT 1 FROM assessment_cycle WHERE AssessmentCycleID IN (OLD.AssessmentCycleID,NEW.AssessmentCycleID) AND snapshot_generation IS NOT NULL AND status<>'DRAFT') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Organisational snapshot is frozen'; END IF; END;
CREATE TRIGGER org_snapshot_frozen_delete BEFORE DELETE ON organisation_snapshot FOR EACH ROW BEGIN IF EXISTS(SELECT 1 FROM assessment_cycle WHERE AssessmentCycleID=OLD.AssessmentCycleID AND snapshot_generation IS NOT NULL AND status<>'DRAFT') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Organisational snapshot is frozen'; END IF; END;
CREATE TRIGGER org_snapshot_frozen_insert BEFORE INSERT ON organisation_snapshot FOR EACH ROW BEGIN IF EXISTS(SELECT 1 FROM assessment_cycle WHERE AssessmentCycleID=NEW.AssessmentCycleID AND snapshot_generation IS NOT NULL AND status<>'DRAFT') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Organisational snapshot is frozen'; END IF; END;

CREATE TABLE snapshot_identity_review (
  import_id BIGINT PRIMARY KEY,
  source_key VARCHAR(160) NOT NULL,
  verified_in BIGINT,
  FOREIGN KEY(import_id) REFERENCES snapshot_import(id),
  FOREIGN KEY(source_key) REFERENCES unit_crosswalk(source_key),
  FOREIGN KEY(verified_in) REFERENCES snapshot_import(id)
);
