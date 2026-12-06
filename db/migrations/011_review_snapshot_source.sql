ALTER TABLE organisation_service ADD source_mode ENUM('live','sample') NOT NULL DEFAULT 'live';
ALTER TABLE snapshot_import ADD source_mode ENUM('live','sample') NULL;

CREATE OR REPLACE VIEW convenor_organisation AS
SELECT a.external_subject AS phone,x.unit_id
FROM app_user a JOIN unit_crosswalk x ON x.source_key=CONCAT('sc-functional:',JSON_UNQUOTE(JSON_EXTRACT(a.portal_profile,'$.saiConnectSamithiId')))
WHERE JSON_UNQUOTE(JSON_EXTRACT(a.portal_profile,'$.role'))='convenor'
UNION ALL
SELECT a.external_subject AS phone,x.unit_id
FROM app_user a JOIN unit_crosswalk x ON x.source_key=CONCAT('review-account:',a.external_subject)
WHERE JSON_UNQUOTE(JSON_EXTRACT(a.portal_profile,'$.role'))='convenor';
