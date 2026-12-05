-- Portal-specific editing and display metadata extends the imported entities.
ALTER TABLE framework
  ADD COLUMN portal_revision INT NOT NULL DEFAULT 0,
  ADD COLUMN portal_label VARCHAR(250);
ALTER TABLE framework_version ADD COLUMN portal_metadata JSON;
ALTER TABLE app_user
  ADD COLUMN portal_revision INT NOT NULL DEFAULT 0,
  ADD COLUMN portal_profile JSON;
ALTER TABLE assessment_revision ADD COLUMN portal_details JSON;
ALTER TABLE indicator_input
  ADD COLUMN display_order INT NOT NULL DEFAULT 0,
  ADD COLUMN field_code VARCHAR(250);
