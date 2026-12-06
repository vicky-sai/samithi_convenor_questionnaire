CREATE TABLE sai_review_admin_code (
  sai_id VARCHAR(80) PRIMARY KEY,
  profile_revision INT NOT NULL,
  code_hash BINARY(32) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  FOREIGN KEY (sai_id) REFERENCES sai_admin_profile(sai_id) ON DELETE CASCADE
);
