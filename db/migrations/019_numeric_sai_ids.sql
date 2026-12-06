ALTER TABLE sai_admin_profile ADD CONSTRAINT ck_sai_admin_numeric_id
  CHECK (CHAR_LENGTH(sai_id) > 0 AND sai_id NOT REGEXP '[^0-9]');
ALTER TABLE sai_login_challenge ADD CONSTRAINT ck_sai_challenge_numeric_id
  CHECK (CHAR_LENGTH(sai_id) > 0 AND sai_id NOT REGEXP '[^0-9]');
