// Both endpoints of a submission window are inclusive in India.
const today = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date"
export const cycleOpenSql =
  "status='open' AND (opens_on IS NULL OR opens_on <= " +
  today +
  ') AND (closes_on IS NULL OR closes_on >= ' +
  today +
  ')'
