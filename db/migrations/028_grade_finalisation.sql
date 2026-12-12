-- Pillar and overall grades of a cycle are Draft until they are finalised, a whole level at
-- a time. A finalisation records the level's runs when it was made: how many, and the newest.
-- It holds only while they are unchanged, so a rerun, or runs superseded by a rule, question
-- or coverage change, put the level back to Draft. Reopening with a reason removes the row.
CREATE TABLE grade_finalisation (
  cycle_id BIGINT NOT NULL,
  level ENUM('PILLAR','OVERALL') NOT NULL,
  run_count INT NOT NULL,
  last_run_id BIGINT NOT NULL,
  finalised_by BIGINT NULL,
  finalised_at DATETIME(6) NOT NULL,
  PRIMARY KEY (cycle_id, level),
  FOREIGN KEY (cycle_id) REFERENCES assessment_cycle(AssessmentCycleID),
  FOREIGN KEY (finalised_by) REFERENCES app_user(id)
);
