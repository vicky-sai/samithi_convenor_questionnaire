CREATE TABLE sai_permission_rule (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(160) NOT NULL,
  scope_kind ENUM('national','state','district','unit') NOT NULL,
  assignments JSON NOT NULL,
  can_fill BOOLEAN NOT NULL,
  can_view BOOLEAN NOT NULL,
  active BOOLEAN NOT NULL,
  review_only BOOLEAN NOT NULL,
  review_seed_key VARCHAR(64) UNIQUE,
  revision INT NOT NULL DEFAULT 0
);

INSERT INTO sai_permission_rule(id,name,scope_kind,assignments,can_fill,can_view,active,review_only,revision)
SELECT id,name,scope_kind,JSON_ARRAY(JSON_OBJECT('sourceType',source_type,'sourceId',source_id,'name',name)),
  access_type='respondent',access_type='viewer',active,review_only,revision FROM sai_access_rule;

-- Align the original synthetic district assignments with the supplied review catalogue.
UPDATE sai_permission_rule r JOIN sai_access_rule old ON old.id=r.id
SET r.assignments=JSON_ARRAY(JSON_OBJECT('sourceType','designation','sourceId',101,'name','District President'))
WHERE old.review_only=1 AND old.scope_kind='district' AND old.source_type='designation' AND old.source_id=201;

UPDATE sai_permission_rule r JOIN sai_access_rule old ON old.id=r.id
SET r.assignments=JSON_ARRAY(JSON_OBJECT('sourceType','customRole','sourceId',202,'name','District Reporting Coordinator')),
    r.review_seed_key=IF(old.access_type='viewer','district-review-coordinator',NULL)
WHERE old.review_only=1 AND old.scope_kind='district' AND old.source_type='customRole' AND old.source_id=502;
