ALTER TABLE app_role ADD portal_name VARCHAR(120), ADD portal_revision INT NOT NULL DEFAULT 0;

CREATE TABLE sai_access_rule (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  access_type ENUM('respondent','viewer') NOT NULL,
  source_type ENUM('designation','customRole') NOT NULL,
  source_id BIGINT NOT NULL,
  name VARCHAR(160) NOT NULL,
  scope_kind ENUM('national','state','district','unit') NOT NULL,
  active BOOLEAN NOT NULL,
  revision INT NOT NULL DEFAULT 0,
  review_only BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (review_only,access_type,source_type,source_id,scope_kind)
);

CREATE TABLE sai_admin_profile (
  sai_id VARCHAR(80) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  active BOOLEAN NOT NULL,
  revision INT NOT NULL DEFAULT 0
);

CREATE TABLE sai_admin_role (
  sai_id VARCHAR(80) NOT NULL,
  role_id BIGINT NOT NULL,
  PRIMARY KEY (sai_id,role_id),
  FOREIGN KEY (sai_id) REFERENCES sai_admin_profile(sai_id),
  FOREIGN KEY (role_id) REFERENCES app_role(id)
);

-- These example assignments apply only to the isolated review organisation.
INSERT INTO sai_access_rule(access_type,source_type,source_id,name,scope_kind,active,review_only) VALUES
('respondent','designation',101,'Review convenor','unit',1,1),
('viewer','designation',201,'Review district president','district',1,1),
('viewer','customRole',501,'Review state IT incharge','state',1,1),
('viewer','designation',301,'Review national officer','national',1,1);

CREATE TABLE sai_login_challenge (
  sai_id VARCHAR(80) PRIMARY KEY,
  token_hash BINARY(32) NOT NULL UNIQUE,
  member_id VARCHAR(20) NOT NULL,
  provider_reference VARCHAR(255),
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  sent_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL
);
