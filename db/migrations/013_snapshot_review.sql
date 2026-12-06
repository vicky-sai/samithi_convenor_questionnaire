CREATE TABLE organisation_capture_review (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  created_by BIGINT NOT NULL,
  captured_at DATETIME(6) NOT NULL,
  source_mode ENUM('live','sample') NOT NULL,
  source_path VARCHAR(512) NOT NULL,
  cycle_id BIGINT,
  cycle_revision INT,
  capture_id BIGINT,
  unit_count INT NOT NULL,
  INDEX(created_by,capture_id),
  FOREIGN KEY(created_by) REFERENCES app_user(id),
  FOREIGN KEY(cycle_id) REFERENCES assessment_cycle(AssessmentCycleID),
  FOREIGN KEY(capture_id) REFERENCES organisation_capture(id)
);

CREATE TABLE organisation_capture_review_unit (
  review_id BIGINT NOT NULL,
  level_id INT NOT NULL,
  locale_id BIGINT NOT NULL,
  parent_level INT,
  parent_locale BIGINT,
  kind ENUM('national','state','district','unit') NOT NULL,
  name VARCHAR(255) NOT NULL,
  category_code VARCHAR(64),
  operational BOOLEAN,
  established_on DATE,
  PRIMARY KEY(review_id,level_id,locale_id),
  FOREIGN KEY(review_id) REFERENCES organisation_capture_review(id) ON DELETE CASCADE
);

ALTER TABLE assessment ADD organisation_capture_id BIGINT, ADD FOREIGN KEY(organisation_capture_id,unit_id) REFERENCES organisation_capture_unit(capture_id,unit_id);

CREATE TRIGGER assessment_pin_capture BEFORE INSERT ON assessment FOR EACH ROW SET NEW.organisation_capture_id=(SELECT i.capture_id FROM assessment_cycle c JOIN snapshot_import i ON i.id=c.snapshot_generation WHERE c.AssessmentCycleID=NEW.cycle_id);

UPDATE assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id JOIN snapshot_import i ON i.id=c.snapshot_generation SET a.organisation_capture_id=i.capture_id WHERE i.capture_id IS NOT NULL;

CREATE TRIGGER assessment_keep_capture BEFORE UPDATE ON assessment FOR EACH ROW BEGIN IF NOT (OLD.organisation_capture_id <=> NEW.organisation_capture_id) OR (OLD.organisation_capture_id IS NOT NULL AND (OLD.cycle_id<>NEW.cycle_id OR OLD.unit_id<>NEW.unit_id)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='The assessment snapshot is fixed'; END IF; END;

CREATE TRIGGER cycle_keep_snapshot BEFORE UPDATE ON assessment_cycle FOR EACH ROW BEGIN IF OLD.snapshot_generation IS NOT NULL AND OLD.status<>'DRAFT' AND NOT (NEW.snapshot_generation <=> OLD.snapshot_generation) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='The assessment cycle snapshot is frozen'; END IF; END;

CREATE TRIGGER import_keep_capture BEFORE UPDATE ON snapshot_import FOR EACH ROW BEGIN IF OLD.capture_id IS NOT NULL AND NOT (NEW.capture_id <=> OLD.capture_id) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='The capture link is permanent'; END IF; END;
