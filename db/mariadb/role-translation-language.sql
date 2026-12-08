-- Preserve existing grants once, when the table is first installed.
CREATE TABLE IF NOT EXISTS role_translation_language (
  role_id BIGINT NOT NULL,
  locale_code VARCHAR(35) NOT NULL,
  PRIMARY KEY (role_id, locale_code),
  FOREIGN KEY (role_id) REFERENCES app_role(id) ON DELETE CASCADE,
  FOREIGN KEY (locale_code) REFERENCES language_locale(code),
  CHECK (locale_code <> 'en')
) ENGINE=InnoDB AS
SELECT p.role_id, l.code AS locale_code
FROM role_permission p CROSS JOIN language_locale l
WHERE p.permission_code = 'translate' AND l.code <> 'en' AND l.active = 1;
