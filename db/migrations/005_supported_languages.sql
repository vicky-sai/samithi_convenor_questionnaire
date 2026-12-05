-- Remove translations, release memberships and locale records as one data change.
START TRANSACTION;
UPDATE language_locale SET fallback_code=NULL
  WHERE fallback_code NOT IN ('en','hi','ta','te','kn','ml','or','mr','gu','bn','pa','ne');
UPDATE translation_release_locale SET fallback_locale_code=NULL
  WHERE fallback_locale_code NOT IN ('en','hi','ta','te','kn','ml','or','mr','gu','bn','pa','ne');
DELETE FROM translation_entry
  WHERE locale_code NOT IN ('en','hi','ta','te','kn','ml','or','mr','gu','bn','pa','ne');
DELETE FROM translation_release_locale
  WHERE locale_code NOT IN ('en','hi','ta','te','kn','ml','or','mr','gu','bn','pa','ne');
UPDATE response SET text_language_code=NULL
  WHERE text_language_code NOT IN ('en','hi','ta','te','kn','ml','or','mr','gu','bn','pa','ne');
DELETE FROM language_locale
  WHERE code NOT IN ('en','hi','ta','te','kn','ml','or','mr','gu','bn','pa','ne');
COMMIT;
ALTER TABLE language_locale ADD CONSTRAINT ck_portal_language
  CHECK (BINARY code IN ('en','hi','ta','te','kn','ml','or','mr','gu','bn','pa','ne'));
ALTER TABLE response ADD CONSTRAINT fk_response_text_language
  FOREIGN KEY (text_language_code) REFERENCES language_locale(code);
