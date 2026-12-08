-- Additive Level 1 storage for the existing MariaDB portal.
CREATE TABLE IF NOT EXISTS question_assessment_rule (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  version_id BIGINT NOT NULL,
  question_id BIGINT NOT NULL,
  cycle_id BIGINT NULL,
  category_id BIGINT NULL,
  cycle_key BIGINT AS (IFNULL(cycle_id,0)) STORED,
  category_key BIGINT AS (IFNULL(category_id,0)) STORED,
  method ENUM('direct','multi','value') NOT NULL,
  primary_input VARCHAR(255) NOT NULL,
  gate_failure ENUM('NF','PF') NOT NULL,
  UNIQUE(version_id,question_id,cycle_key,category_key),
  CHECK ((cycle_id IS NULL) = (category_id IS NULL)),
  FOREIGN KEY(version_id,question_id) REFERENCES version_definition(version_id,entity_id) ON DELETE CASCADE,
  FOREIGN KEY(cycle_id) REFERENCES assessment_cycle(AssessmentCycleID),
  FOREIGN KEY(category_id) REFERENCES category(id)
);
CREATE TABLE IF NOT EXISTS question_assessment_mapping (
  rule_id BIGINT NOT NULL, option_code VARCHAR(250) NOT NULL, outcome ENUM('F','PF','NF') NOT NULL,
  PRIMARY KEY(rule_id,option_code), FOREIGN KEY(rule_id) REFERENCES question_assessment_rule(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS question_assessment_group (
  id BIGINT PRIMARY KEY AUTO_INCREMENT, rule_id BIGINT NOT NULL,
  purpose ENUM('applies','full','partial','gate','conflict','fail') NOT NULL, join_mode ENUM('all','any','minimum') NOT NULL, minimum_count INT NOT NULL,
  UNIQUE(rule_id,purpose), FOREIGN KEY(rule_id) REFERENCES question_assessment_rule(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS question_assessment_condition (
  id BIGINT PRIMARY KEY AUTO_INCREMENT, group_id BIGINT NOT NULL, position_no INT NOT NULL, condition_key VARCHAR(64) NULL,
  input_key VARCHAR(255) NOT NULL, operator_code VARCHAR(16) NOT NULL, selection_count INT NOT NULL,
  UNIQUE(group_id,position_no), FOREIGN KEY(group_id) REFERENCES question_assessment_group(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS question_assessment_operand (
  condition_id BIGINT NOT NULL, position_no INT NOT NULL, operand VARCHAR(500) NOT NULL,
  PRIMARY KEY(condition_id,position_no), FOREIGN KEY(condition_id) REFERENCES question_assessment_condition(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS question_assessment_guidance (
  rule_id BIGINT NOT NULL, position_no INT NOT NULL, outcome VARCHAR(3) NULL, condition_key VARCHAR(64) NULL, expected_truth BOOLEAN NOT NULL, finding_text TEXT NOT NULL,
  recommendation TEXT NOT NULL, responsibility TEXT NOT NULL,
  PRIMARY KEY(rule_id,position_no), FOREIGN KEY(rule_id) REFERENCES question_assessment_rule(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS question_assessment_result (
  run_id BIGINT NOT NULL, question_id BIGINT NOT NULL, rule_id BIGINT NULL,
  outcome ENUM('F','PF','NF','NA','UA') NULL, processing_status ENUM('ASSESSED','NOT_ASSESSED','CONFIGURATION_ERROR') NOT NULL,
  reason TEXT NOT NULL, reportable BOOLEAN NOT NULL, show_findings BOOLEAN NOT NULL,
  PRIMARY KEY(run_id,question_id), FOREIGN KEY(run_id) REFERENCES evaluation_run(id),
  FOREIGN KEY(question_id) REFERENCES master_entity(id), FOREIGN KEY(rule_id) REFERENCES question_assessment_rule(id),
  CHECK ((processing_status='ASSESSED') = (outcome IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS question_assessment_trace (
  id BIGINT PRIMARY KEY AUTO_INCREMENT, run_id BIGINT NOT NULL, question_id BIGINT NOT NULL, purpose VARCHAR(16) NOT NULL,
  position_no INT NOT NULL, condition_key VARCHAR(64) NULL, input_key VARCHAR(255) NOT NULL, truth_value BOOLEAN NULL,
  FOREIGN KEY(run_id,question_id) REFERENCES question_assessment_result(run_id,question_id)
);
CREATE TABLE IF NOT EXISTS question_assessment_trace_value (
  trace_id BIGINT NOT NULL, position_no INT NOT NULL, observed_value TEXT NOT NULL,
  PRIMARY KEY(trace_id,position_no), FOREIGN KEY(trace_id) REFERENCES question_assessment_trace(id)
);
CREATE TABLE IF NOT EXISTS question_assessment_calculation (
  version_id BIGINT NOT NULL, point_id BIGINT NOT NULL, source_question_id BIGINT NOT NULL,
  operation ENUM('count','sum','average','percentage','rosterPercentage') NOT NULL,
  value_field VARCHAR(250) NOT NULL, filter_field VARCHAR(250) NOT NULL, filter_option VARCHAR(250) NOT NULL,
  PRIMARY KEY(version_id,point_id), FOREIGN KEY(version_id,point_id) REFERENCES version_definition(version_id,entity_id) ON DELETE CASCADE,
  FOREIGN KEY(source_question_id) REFERENCES master_entity(id)
);

ALTER TABLE question_assessment_rule
  ADD COLUMN IF NOT EXISTS match_resolution ENUM('unique','first') NULL,
  ADD COLUMN IF NOT EXISTS measure_kind ENUM('percentage','elapsed','optionValue','selections') NULL,
  ADD COLUMN IF NOT EXISTS denominator_input VARCHAR(255) NULL;
ALTER TABLE question_assessment_condition ADD COLUMN IF NOT EXISTS upper_count INT NULL;
CREATE TABLE IF NOT EXISTS question_assessment_option_value (
  rule_id BIGINT NOT NULL, option_code VARCHAR(250) NOT NULL, numeric_value VARCHAR(100) NOT NULL,
  PRIMARY KEY(rule_id,option_code),
  FOREIGN KEY(rule_id) REFERENCES question_assessment_rule(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS cycle_answer_options (
  cycle_id BIGINT NOT NULL, category_id BIGINT NOT NULL, version_id BIGINT NOT NULL, question_id BIGINT NOT NULL,
  allow_unknown BOOLEAN NULL, allow_not_applicable BOOLEAN NULL,
  PRIMARY KEY (cycle_id,category_id,question_id),
  FOREIGN KEY (cycle_id) REFERENCES assessment_cycle(AssessmentCycleID),
  FOREIGN KEY (category_id) REFERENCES category(id),
  FOREIGN KEY (version_id,question_id) REFERENCES version_definition(version_id,entity_id),
  CHECK (allow_unknown IS NOT NULL OR allow_not_applicable IS NOT NULL)
);
ALTER TABLE evaluation_run
  ADD COLUMN IF NOT EXISTS question_revision BIGINT AS (IF(engine_version='question-assessment-v1',revision_id,NULL)) STORED,
  ADD UNIQUE INDEX IF NOT EXISTS uq_question_assessed_revision (question_revision);
CREATE TABLE IF NOT EXISTS question_assessment_batch (
  id BIGINT PRIMARY KEY AUTO_INCREMENT, cycle_id BIGINT NOT NULL,
  processed_count INT NOT NULL, pending_count INT NOT NULL,
  FOREIGN KEY (cycle_id) REFERENCES assessment_cycle(AssessmentCycleID)
);

ALTER TABLE idempotency_record
  ADD COLUMN IF NOT EXISTS submitted_revision_id BIGINT REFERENCES assessment_revision(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS published_version_id BIGINT REFERENCES framework_version(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS batch_id BIGINT REFERENCES question_assessment_batch(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS snapshot_import_id BIGINT REFERENCES snapshot_import(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS capture_review_id BIGINT REFERENCES organisation_capture_review(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS capture_id BIGINT REFERENCES organisation_capture(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS completed_at DATETIME(6),
  ADD INDEX IF NOT EXISTS ix_request_expiry (completed_at);
