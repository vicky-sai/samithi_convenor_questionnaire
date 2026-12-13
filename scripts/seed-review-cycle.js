// Explicit setup command for the shared review database. Normal installations use the live service.
import { connect, close, query } from '../server/database.js'
import { saveCycle } from '../server/cycles.js'
import { generateOrganisationSnapshot } from '../server/organisation-snapshot.js'
import { reviewAdminPhone } from '../server/fixtures.js'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { dayBefore, indiaToday } from '../src/data/cycle-dates.js'

const code = 'organisation-snapshot-review'
const db = await connect()
try {
  const [[{ locked }]] = await db.execute(
    "SELECT GET_LOCK(SHA2(CONCAT(DATABASE(),'/seed-review'),256),0) AS locked",
  )
  if (!locked) throw Error('Another review seed is running.')
  const [actor] = await query(
    "SELECT id FROM app_user WHERE external_subject=? AND active=1 AND JSON_UNQUOTE(JSON_EXTRACT(portal_profile,'$.role'))='admin'",
    [reviewAdminPhone],
  )
  if (!actor)
    throw Error('The review system administrator has not been provisioned.')
  const [version] = await query(
    "SELECT v.version_no AS version FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE f.code=? AND v.status='PUBLISHED'",
    [masterFrameworkId],
  )
  if (!version)
    throw Error(
      'A published master framework is required for the review cycle.',
    )
  await query(
    "UPDATE organisation_service SET source_mode='sample' WHERE service_code='hierarchy'",
  )
  const [cycle] = await query(
    'SELECT status,snapshot_generation FROM assessment_cycle WHERE source_code=?',
    [code],
  )
  if (!cycle) {
    // A prior period of 30 days, before every booked cycle's period, so it overlaps none.
    const [first] = await query(
      "SELECT MIN(reference_start) AS firstStart FROM assessment_cycle WHERE status IN ('OPEN','CLOSED','ARCHIVED')",
    )
    const yesterday = dayBefore(indiaToday())
    const dateTo =
      first.firstStart && first.firstStart <= yesterday
        ? dayBefore(first.firstStart)
        : yesterday
    const dateFrom = new Date(Date.parse(dateTo) - 29 * 86400000)
      .toISOString()
      .slice(0, 10)
    const result = await saveCycle(
      {
        name: 'Organisation snapshot review',
        status: 'draft',
        dateFrom,
        dateTo,
        bindings: {
          samithi: version.version,
          'bhajan-mandali': version.version,
        },
      },
      reviewAdminPhone,
      code,
    )
    if (result.snapshotIssue) throw Error(result.snapshotIssue)
  } else if (!cycle.snapshot_generation && cycle.status === 'DRAFT') {
    await generateOrganisationSnapshot(code, reviewAdminPhone)
  }
  const [summary] = await query(
    `SELECT c.name,c.status,i.source_mode AS source,COUNT(s.unit_id) AS organisations,
    SUM(s.level_kind='unit') AS functionalUnits,SUM(s.selected) AS selected
    FROM assessment_cycle c JOIN snapshot_import i ON i.id=c.snapshot_generation
    JOIN organisation_snapshot s ON s.AssessmentCycleID=c.AssessmentCycleID WHERE c.source_code=?
    GROUP BY c.AssessmentCycleID,i.id`,
    [code],
  )
  if (summary?.source !== 'sample')
    throw Error('The review cycle does not have a sample snapshot.')
  console.log(summary)
} finally {
  await db.end()
  await close()
}
