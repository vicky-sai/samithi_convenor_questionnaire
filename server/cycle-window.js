// A deactivated cycle keeps its status, coverage and submissions, so it can be
// reactivated unchanged. Pass the table alias with its dot, such as 'c.'.
export const cycleActiveSql = (alias = '') =>
  `(JSON_EXTRACT(${alias}policy,'$.deactivatedAt') IS NULL)`
// The imported opening instant is inclusive and the closing instant is exclusive.
export const cycleOpenSql = `status='OPEN' AND ${cycleActiveSql()}
  AND (opens_at IS NULL OR opens_at <= UTC_TIMESTAMP(6))
  AND (closes_at IS NULL OR closes_at > UTC_TIMESTAMP(6))`
