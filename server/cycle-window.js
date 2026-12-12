import { adminLevels } from '../src/data/admin-levels.js'

// The categories of the district, state and national frameworks, as an SQL list.
export const levelCodesSql = adminLevels
  .filter((l) => l.id !== 'unit')
  .map((l) => `'${l.id}'`)
  .join(',')
// Whether snapshot row s belongs to the level of its category c: a unit with a unit
// category, or a district, state or national row with that level's category.
// Both columns are compared with literals only, so their collations never meet.
export const participantSql = (s, c) =>
  `(CASE ${s}.level_kind WHEN 'unit' THEN ${c}.code NOT IN (${levelCodesSql})` +
  adminLevels
    .filter((l) => l.id !== 'unit')
    .map((l) => ` WHEN '${l.id}' THEN ${c}.code='${l.id}'`)
    .join('') +
  ' ELSE FALSE END)'
// A cycle assesses one admin level, named by the category it binds: 'district',
// 'state' or 'national', otherwise 'unit' for Samithis and Bhajan Mandalis.
// Pass the cycle's ID column, such as 'c.AssessmentCycleID'.
export const cycleLevelSql = (cycleColumn) => `COALESCE((SELECT lc.code FROM cycle_framework lb
  JOIN category lc ON lc.id=lb.category_id WHERE lb.cycle_id=${cycleColumn} AND lc.code IN (${levelCodesSql}) LIMIT 1),'unit')`

// A deactivated cycle keeps its status, coverage and submissions, so it can be
// reactivated unchanged. Pass the table alias with its dot, such as 'c.'.
export const cycleActiveSql = (alias = '') =>
  `(JSON_EXTRACT(${alias}policy,'$.deactivatedAt') IS NULL)`
// The imported opening instant is inclusive and the closing instant is exclusive.
export const cycleOpenSql = `status='OPEN' AND ${cycleActiveSql()}
  AND (opens_at IS NULL OR opens_at <= UTC_TIMESTAMP(6))
  AND (closes_at IS NULL OR closes_at > UTC_TIMESTAMP(6))`
