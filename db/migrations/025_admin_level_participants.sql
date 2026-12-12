-- A cycle for districts, states or the national body covers the snapshot rows of that level, bound to the level's category.
-- district and state name the bodies above a participant, so a state has neither. Samithi and Bhajan Mandali rows
-- keep the same columns, and still need their district and state.
CREATE OR REPLACE VIEW cycle_participant AS
SELECT c.source_code AS cycle_code,s.unit_id AS unitId,s.name AS samithi,cat.code AS category,
  CASE s.level_kind WHEN 'unit' THEN p.name END AS district,
  CASE s.level_kind WHEN 'unit' THEN g.name WHEN 'district' THEN p.name END AS state
FROM organisation_snapshot s JOIN assessment_cycle c ON c.AssessmentCycleID=s.AssessmentCycleID
JOIN category cat ON cat.id=s.category_id
LEFT JOIN organisation_snapshot p ON p.AssessmentCycleID=s.AssessmentCycleID AND p.AdminLevelID=s.ParentAdminLevelID AND p.LocaleID=s.ParentLocaleID
LEFT JOIN organisation_snapshot g ON g.AssessmentCycleID=p.AssessmentCycleID AND g.AdminLevelID=p.ParentAdminLevelID AND g.LocaleID=p.ParentLocaleID
WHERE s.selected=1 AND c.snapshot_generation IS NOT NULL
  AND (CASE s.level_kind WHEN 'unit' THEN cat.code NOT IN ('district','state','national') WHEN 'district' THEN cat.code='district' WHEN 'state' THEN cat.code='state' WHEN 'national' THEN cat.code='national' ELSE FALSE END)
  AND (s.level_kind<>'unit' OR g.AssessmentCycleID IS NOT NULL);
