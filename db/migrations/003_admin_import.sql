-- The legacy cycle has a stable string identifier and may have an unbounded
-- submission window. Reference dates are always required.
ALTER TABLE assessment_cycle
  ADD COLUMN source_code VARCHAR(80) NULL,
  ADD UNIQUE KEY uq_cycle_source_code (source_code),
  MODIFY opens_at DATETIME(6) NULL,
  MODIFY closes_at DATETIME(6) NULL;

-- A field may source its value, its available choices, or both. The source
-- path and its contract metadata live in the versioned DATA_POINT definition.
CREATE TABLE definition_source (
  version_id BIGINT NOT NULL,
  entity_id BIGINT NOT NULL,
  binding_kind ENUM('VALUE','OPTIONS') NOT NULL,
  data_point_id BIGINT NOT NULL,
  PRIMARY KEY (version_id, entity_id, binding_kind),
  FOREIGN KEY (version_id, entity_id) REFERENCES version_definition (version_id, entity_id),
  FOREIGN KEY (version_id, data_point_id) REFERENCES version_definition (version_id, entity_id)
);

-- Neon stores the class display name and order independently of its description.
ALTER TABLE indicator_classification
  ADD COLUMN display_name VARCHAR(120),
  ADD COLUMN display_order INT;

ALTER TABLE category
  ADD CONSTRAINT fk_category_label FOREIGN KEY (label_key) REFERENCES translation_key(code);
