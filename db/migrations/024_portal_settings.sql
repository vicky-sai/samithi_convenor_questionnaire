-- Portal-wide settings changed in the Settings tab. A setting without a row uses its default.
CREATE TABLE portal_setting (
  setting_key VARCHAR(64) PRIMARY KEY,
  value_json JSON NOT NULL,
  lock_version INT NOT NULL DEFAULT 1,
  updated_by BIGINT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (updated_by) REFERENCES app_user (id)
);
