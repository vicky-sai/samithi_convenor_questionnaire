ALTER TABLE organisation_capture
  ADD name VARCHAR(120),
  ADD description VARCHAR(1000),
  ADD details_revision INT NOT NULL DEFAULT 0;
