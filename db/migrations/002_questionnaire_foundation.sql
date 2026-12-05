-- Apply after 001_initial.sql, with no concurrent schema or application writers.
-- Each DDL statement commits independently on MariaDB and MySQL.
SET NAMES utf8mb4;

-- A definition's parent must exist in the same published version or draft.
ALTER TABLE version_definition
  ADD COLUMN applicable BOOLEAN NOT NULL DEFAULT TRUE,
  ADD CONSTRAINT fk_definition_version_parent FOREIGN KEY (version_id, parent_entity_id)
    REFERENCES version_definition (version_id, entity_id);

CREATE TABLE indicator_classification (
  code VARCHAR(12) PRIMARY KEY,
  description VARCHAR(255) NOT NULL
);
INSERT INTO indicator_classification (code, description) VALUES
  ('E', 'Essential: prescribed minimum requirements or indispensable conditions'),
  ('C', 'Core: fundamental developmental characteristics'),
  ('EN', 'Enrichment: quality, diversity and effectiveness enhancements'),
  ('D', 'Diagnostic: context, constraints and support needs');

-- The indicator's stable code is in master_entity and its active switch in
-- version_definition. Its description, frequency, formula, outcome rules and
-- responsibility can be authored in the versioned definition JSON.
CREATE TABLE indicator_setting (
  version_id BIGINT NOT NULL,
  indicator_id BIGINT NOT NULL,
  pillar_id BIGINT NOT NULL,
  classification_code VARCHAR(12) NOT NULL,
  critical BOOLEAN NOT NULL,
  assess_indicator BOOLEAN NOT NULL,
  include_in_pillar BOOLEAN NOT NULL DEFAULT FALSE,
  include_in_overall BOOLEAN NOT NULL DEFAULT (include_in_pillar),
  include_in_findings BOOLEAN NOT NULL,
  PRIMARY KEY (version_id, indicator_id),
  FOREIGN KEY (version_id, indicator_id) REFERENCES version_definition (version_id, entity_id),
  FOREIGN KEY (version_id, pillar_id) REFERENCES version_definition (version_id, entity_id),
  FOREIGN KEY (classification_code) REFERENCES indicator_classification (code),
  CHECK (critical IN (0,1) AND assess_indicator IN (0,1) AND include_in_pillar IN (0,1)
    AND include_in_overall IN (0,1) AND include_in_findings IN (0,1))
);

CREATE TABLE indicator_input (
  version_id BIGINT NOT NULL,
  indicator_id BIGINT NOT NULL,
  input_entity_id BIGINT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  source_selection ENUM('ORIGINAL','MANUAL','CONFIRMED','DERIVED') NOT NULL,
  PRIMARY KEY (version_id, indicator_id, input_entity_id),
  FOREIGN KEY (version_id, indicator_id) REFERENCES indicator_setting (version_id, indicator_id),
  FOREIGN KEY (version_id, input_entity_id) REFERENCES version_definition (version_id, entity_id),
  CHECK (active IN (0,1))
);

-- Pin a category to a version of its own framework, then pin an assessment
-- to both the snapshot category and the cycle's version for that category.
ALTER TABLE framework ADD UNIQUE KEY uq_framework_category (id, category_id);
ALTER TABLE framework_version ADD UNIQUE KEY uq_version_framework (id, framework_id);
ALTER TABLE cycle_framework ADD COLUMN framework_id BIGINT;
UPDATE cycle_framework b JOIN framework_version v ON v.id = b.version_id
  SET b.framework_id = v.framework_id;
ALTER TABLE cycle_framework
  MODIFY framework_id BIGINT NOT NULL,
  ADD UNIQUE KEY uq_cycle_binding (cycle_id, category_id, version_id),
  ADD CONSTRAINT fk_binding_framework_category FOREIGN KEY (framework_id, category_id)
    REFERENCES framework (id, category_id),
  ADD CONSTRAINT fk_binding_version_framework FOREIGN KEY (version_id, framework_id)
    REFERENCES framework_version (id, framework_id);
ALTER TABLE organisation_snapshot
  ADD UNIQUE KEY uq_snapshot_unit_category (AssessmentCycleID, unit_id, category_id);
ALTER TABLE assessment ADD COLUMN category_id BIGINT;
UPDATE assessment a JOIN organisation_snapshot s
  ON s.AssessmentCycleID = a.cycle_id AND s.unit_id = a.unit_id
  SET a.category_id = s.category_id;
ALTER TABLE assessment
  MODIFY category_id BIGINT NOT NULL,
  ADD CONSTRAINT fk_assessment_snapshot_category FOREIGN KEY (cycle_id, unit_id, category_id)
    REFERENCES organisation_snapshot (AssessmentCycleID, unit_id, category_id),
  ADD CONSTRAINT fk_assessment_cycle_binding FOREIGN KEY (cycle_id, category_id, version_id)
    REFERENCES cycle_framework (cycle_id, category_id, version_id);

-- SQL imports can be validated and reconciled before the approved snapshot
-- receives any rows. Review decisions use publication_approval and audit_event.
CREATE TABLE snapshot_import (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  cycle_id BIGINT NOT NULL,
  created_by BIGINT NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  source_count INT UNSIGNED NOT NULL,
  validation_report JSON,
  applied_at DATETIME(6),
  FOREIGN KEY (cycle_id) REFERENCES assessment_cycle (AssessmentCycleID),
  FOREIGN KEY (created_by) REFERENCES app_user (id)
);
CREATE TABLE snapshot_import_row (
  import_id BIGINT NOT NULL,
  admin_level_id INT NOT NULL,
  locale_id BIGINT NOT NULL,
  parent_admin_level_id INT,
  parent_locale_id BIGINT,
  source_unit_key VARCHAR(160) NOT NULL,
  name VARCHAR(255) NOT NULL,
  category_id BIGINT,
  selected BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (import_id, admin_level_id, locale_id),
  UNIQUE KEY uq_import_unit (import_id, source_unit_key),
  FOREIGN KEY (import_id) REFERENCES snapshot_import (id),
  CHECK ((parent_admin_level_id IS NULL) = (parent_locale_id IS NULL))
);

-- Keep language availability and authorised fallback attached to a particular
-- release. A null fallback means that the target locale needs its own text.
ALTER TABLE language_locale ADD COLUMN display_name VARCHAR(120);
ALTER TABLE translation_release ADD COLUMN lock_version INT NOT NULL DEFAULT 0;
CREATE TABLE translation_release_locale (
  release_id BIGINT NOT NULL,
  locale_code VARCHAR(35) NOT NULL,
  fallback_locale_code VARCHAR(35),
  PRIMARY KEY (release_id, locale_code),
  FOREIGN KEY (release_id) REFERENCES translation_release (id),
  FOREIGN KEY (locale_code) REFERENCES language_locale (code),
  FOREIGN KEY (release_id, fallback_locale_code) REFERENCES translation_release_locale (release_id, locale_code),
  CHECK (fallback_locale_code IS NULL OR locale_code <> fallback_locale_code)
);
INSERT INTO translation_release_locale (release_id, locale_code)
  SELECT DISTINCT release_id, locale_code FROM translation_entry;
ALTER TABLE translation_entry
  ADD CONSTRAINT fk_entry_release_locale FOREIGN KEY (release_id, locale_code)
    REFERENCES translation_release_locale (release_id, locale_code);
ALTER TABLE response ADD COLUMN text_language_code VARCHAR(35);
ALTER TABLE source_snapshot
  ADD COLUMN reference_start DATE,
  ADD COLUMN reference_end DATE,
  ADD COLUMN correlation_id VARCHAR(100),
  ADD CONSTRAINT ck_source_reference_period CHECK (
    (reference_start IS NULL AND reference_end IS NULL) OR
    (reference_start IS NOT NULL AND reference_end IS NOT NULL AND reference_start <= reference_end)
  );
ALTER TABLE user_scope ADD CONSTRAINT ck_scope_dates CHECK (valid_to IS NULL OR valid_from < valid_to);
