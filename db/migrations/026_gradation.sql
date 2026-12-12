-- Level 2 (pillar) and Level 3 (overall) gradation, stored relationally.
-- A configuration belongs to one category: either the master default of a framework
-- version, or a cycle's own copy. A cycle without a copy uses its bound version's default.
CREATE TABLE grade_config (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  version_id BIGINT NULL,
  cycle_id BIGINT NULL,
  category_id BIGINT NOT NULL,
  version_key BIGINT AS (IFNULL(version_id,0)) STORED,
  cycle_key BIGINT AS (IFNULL(cycle_id,0)) STORED,
  revision INT NOT NULL DEFAULT 0,
  UNIQUE (version_key, cycle_key, category_id),
  CHECK ((version_id IS NULL) <> (cycle_id IS NULL)),
  FOREIGN KEY (version_id) REFERENCES framework_version(id),
  FOREIGN KEY (cycle_id) REFERENCES assessment_cycle(AssessmentCycleID),
  FOREIGN KEY (category_id) REFERENCES category(id)
);

-- Whether a pillar receives a grade, and whether that grade counts in the overall grade.
CREATE TABLE grade_pillar_setting (
  config_id BIGINT NOT NULL,
  pillar_id BIGINT NOT NULL,
  graded BOOLEAN NOT NULL,
  include_in_overall BOOLEAN NOT NULL,
  PRIMARY KEY (config_id, pillar_id),
  FOREIGN KEY (config_id) REFERENCES grade_config(id) ON DELETE CASCADE,
  FOREIGN KEY (pillar_id) REFERENCES master_entity(id)
);

-- The default pillar rules (no pillar), a pillar's own rules, or the overall rules.
CREATE TABLE grade_rule_set (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  config_id BIGINT NOT NULL,
  level ENUM('PILLAR','OVERALL') NOT NULL,
  pillar_id BIGINT NULL,
  pillar_key BIGINT AS (IFNULL(pillar_id,0)) STORED,
  fallback ENUM('NONE','C') NOT NULL DEFAULT 'NONE',
  UNIQUE (config_id, level, pillar_key),
  CHECK (level='PILLAR' OR pillar_id IS NULL),
  FOREIGN KEY (config_id) REFERENCES grade_config(id) ON DELETE CASCADE,
  FOREIGN KEY (pillar_id) REFERENCES master_entity(id)
);

-- One rule per grade, checked in execution priority order (1 first).
CREATE TABLE grade_rule (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  rule_set_id BIGINT NOT NULL,
  grade ENUM('A','B','C') NOT NULL,
  priority_no TINYINT NOT NULL,
  join_mode ENUM('all','any','minimum') NOT NULL,
  minimum_count INT NULL,
  UNIQUE (rule_set_id, grade),
  UNIQUE (rule_set_id, priority_no),
  CHECK (priority_no BETWEEN 1 AND 3),
  CHECK ((join_mode='minimum') = (minimum_count IS NOT NULL)),
  FOREIGN KEY (rule_set_id) REFERENCES grade_rule_set(id) ON DELETE CASCADE
);

-- Evaluation parameter, operator and qualifying value. Qualifying outcome or grade
-- sets are member rows; the parameter's population comes from the effective framework.
CREATE TABLE grade_condition (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  rule_id BIGINT NOT NULL,
  position_no INT NOT NULL,
  condition_key VARCHAR(64) NOT NULL,
  parameter ENUM('allMeet','countMeet','percentMeet','indicatorOutcome','completeness',
    'pillarGrade','pillarsAll','pillarsCount','pillarsPercent') NOT NULL,
  indicator_scope ENUM('pillar','direct','all') NULL,
  classification_code VARCHAR(12) NULL,
  critical_only BOOLEAN NOT NULL DEFAULT FALSE,
  subject_id BIGINT NULL,
  operator_code ENUM('eq','ne','gt','ge','lt','le') NOT NULL,
  number_value DECIMAL(9,2) NULL,
  value_code VARCHAR(2) NULL,
  flag_value BOOLEAN NULL,
  empty_group ENUM('unknown','true','false') NOT NULL DEFAULT 'unknown',
  UNIQUE (rule_id, position_no),
  FOREIGN KEY (rule_id) REFERENCES grade_rule(id) ON DELETE CASCADE,
  FOREIGN KEY (classification_code) REFERENCES indicator_classification(code),
  FOREIGN KEY (subject_id) REFERENCES master_entity(id)
);
CREATE TABLE grade_condition_member (
  condition_id BIGINT NOT NULL,
  member_code VARCHAR(2) NOT NULL,
  PRIMARY KEY (condition_id, member_code),
  FOREIGN KEY (condition_id) REFERENCES grade_condition(id) ON DELETE CASCADE
);

-- Findings and developmental recommendations, for a result or for a condition's truth.
CREATE TABLE grade_guidance (
  rule_set_id BIGINT NOT NULL,
  position_no INT NOT NULL,
  result_code VARCHAR(2) NULL,
  condition_key VARCHAR(64) NULL,
  expected_truth BOOLEAN NULL,
  finding_text TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  responsibility VARCHAR(160) NOT NULL,
  PRIMARY KEY (rule_set_id, position_no),
  CHECK ((result_code IS NULL) <> (condition_key IS NULL)),
  CHECK ((condition_key IS NULL) = (expected_truth IS NULL)),
  FOREIGN KEY (rule_set_id) REFERENCES grade_rule_set(id) ON DELETE CASCADE
);

-- Each level has its own run. A gradation run names the run whose results it used.
ALTER TABLE evaluation_run
  ADD COLUMN source_run_id BIGINT NULL,
  ADD COLUMN grade_revision BIGINT AS (IF(engine_version IN ('pillar-gradation-v1','overall-gradation-v1'),revision_id,NULL)) STORED,
  ADD CONSTRAINT fk_evaluation_source_run FOREIGN KEY (source_run_id) REFERENCES evaluation_run(id),
  ADD UNIQUE INDEX uq_graded_revision (grade_revision, engine_version);

-- Results keep their own copy of what was evaluated, so later rule edits leave them readable.
CREATE TABLE pillar_grade_result (
  run_id BIGINT NOT NULL,
  pillar_id BIGINT NOT NULL,
  rule_set_id BIGINT NULL,
  grade ENUM('A','B','C') NULL,
  status ENUM('GRADED','NOT_APPLICABLE','UNABLE_TO_DETERMINE','NO_MATCH','NOT_GRADED','CONFIGURATION_ERROR') NOT NULL,
  reason TEXT NOT NULL,
  included_in_overall BOOLEAN NOT NULL,
  criteria_hash CHAR(64) NOT NULL,
  PRIMARY KEY (run_id, pillar_id),
  CHECK ((status='GRADED') = (grade IS NOT NULL)),
  FOREIGN KEY (run_id) REFERENCES evaluation_run(id),
  FOREIGN KEY (pillar_id) REFERENCES master_entity(id),
  FOREIGN KEY (rule_set_id) REFERENCES grade_rule_set(id) ON DELETE SET NULL
);
CREATE TABLE overall_grade_result (
  run_id BIGINT PRIMARY KEY,
  rule_set_id BIGINT NULL,
  grade ENUM('A','B','C') NULL,
  status ENUM('GRADED','NOT_APPLICABLE','UNABLE_TO_DETERMINE','NO_MATCH','NOT_GRADED','CONFIGURATION_ERROR') NOT NULL,
  reason TEXT NOT NULL,
  criteria_hash CHAR(64) NOT NULL,
  CHECK ((status='GRADED') = (grade IS NOT NULL)),
  FOREIGN KEY (run_id) REFERENCES evaluation_run(id),
  FOREIGN KEY (rule_set_id) REFERENCES grade_rule_set(id) ON DELETE SET NULL
);
-- The indicator outcomes or pillar grades a run evaluated, with the settings in force.
CREATE TABLE grade_input (
  run_id BIGINT NOT NULL,
  position_no INT NOT NULL,
  pillar_id BIGINT NULL,
  input_kind ENUM('INDICATOR','PILLAR') NOT NULL,
  entity_id BIGINT NOT NULL,
  value_code VARCHAR(2) NULL,
  classification_code VARCHAR(12) NULL,
  critical BOOLEAN NOT NULL DEFAULT FALSE,
  direct BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (run_id, position_no),
  FOREIGN KEY (run_id) REFERENCES evaluation_run(id),
  FOREIGN KEY (entity_id) REFERENCES master_entity(id)
);
CREATE TABLE grade_trace (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  run_id BIGINT NOT NULL,
  pillar_id BIGINT NULL,
  grade ENUM('A','B','C') NOT NULL,
  priority_no TINYINT NOT NULL,
  truth_value BOOLEAN NULL,
  FOREIGN KEY (run_id) REFERENCES evaluation_run(id)
);
CREATE TABLE grade_condition_trace (
  trace_id BIGINT NOT NULL,
  position_no INT NOT NULL,
  condition_key VARCHAR(64) NOT NULL,
  summary VARCHAR(500) NOT NULL,
  observed VARCHAR(120) NULL,
  observed_low DECIMAL(9,2) NULL,
  observed_high DECIMAL(9,2) NULL,
  truth_value BOOLEAN NULL,
  PRIMARY KEY (trace_id, position_no),
  FOREIGN KEY (trace_id) REFERENCES grade_trace(id) ON DELETE CASCADE
);
CREATE TABLE grade_finding (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  run_id BIGINT NOT NULL,
  pillar_id BIGINT NULL,
  finding_text TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  responsibility VARCHAR(160) NOT NULL,
  FOREIGN KEY (run_id) REFERENCES evaluation_run(id)
);

-- Manual gradation runs report progress like question assessment batches.
CREATE TABLE grade_batch (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  cycle_id BIGINT NOT NULL,
  level ENUM('PILLAR','OVERALL') NOT NULL,
  processed_count INT NOT NULL,
  pending_count INT NOT NULL,
  failed_count INT NOT NULL,
  FOREIGN KEY (cycle_id) REFERENCES assessment_cycle(AssessmentCycleID)
);
ALTER TABLE idempotency_record
  ADD COLUMN grade_batch_id BIGINT NULL,
  ADD CONSTRAINT fk_idempotency_grade_batch FOREIGN KEY (grade_batch_id) REFERENCES grade_batch(id) ON DELETE SET NULL;
