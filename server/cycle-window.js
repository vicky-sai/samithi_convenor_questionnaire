// The imported opening instant is inclusive and the closing instant is exclusive.
export const cycleOpenSql = `status='OPEN'
  AND (opens_at IS NULL OR opens_at <= UTC_TIMESTAMP(6))
  AND (closes_at IS NULL OR closes_at > UTC_TIMESTAMP(6))`
