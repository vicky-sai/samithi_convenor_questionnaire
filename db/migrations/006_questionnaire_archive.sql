-- Pre-V1.3 records use different question and rubric IDs from current assessments.
CREATE TABLE questionnaire_archive (
  source_table VARCHAR(64) NOT NULL,
  source_key CHAR(64) NOT NULL,
  record_json JSON NOT NULL,
  PRIMARY KEY (source_table, source_key)
);
