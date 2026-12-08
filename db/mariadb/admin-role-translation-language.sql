-- Seed each existing assignment with its previous scope only on first installation.
CREATE TABLE IF NOT EXISTS admin_role_translation_language (
  sai_id VARCHAR(80) NOT NULL,
  role_id BIGINT NOT NULL,
  locale_code VARCHAR(35) NOT NULL,
  PRIMARY KEY (sai_id, role_id, locale_code),
  FOREIGN KEY (sai_id, role_id) REFERENCES sai_admin_role(sai_id, role_id) ON DELETE CASCADE,
  FOREIGN KEY (locale_code) REFERENCES language_locale(code),
  CHECK (locale_code <> 'en')
) ENGINE=InnoDB AS
SELECT a.sai_id, a.role_id, l.locale_code
FROM sai_admin_role a
JOIN role_permission p ON p.role_id=a.role_id AND p.permission_code='translate'
JOIN role_translation_language l ON l.role_id=a.role_id;
