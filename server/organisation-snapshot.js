import {cycleQuestionRules} from './question-assessment-store.js'
import { supersedeUnitAssessment } from './question-assessment-job.js'
import { sampleOrganisation, reviewConvenors } from './organisation-sample.js'
import { connect, query, transaction, json, inOperation } from './database.js'
import { insertRows, readCatalog } from './catalog-store.js'
import { validateCycleQuestions } from './cycle-questionnaire.js'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { bindingLevel } from '../src/data/admin-levels.js'
import { cycleLevelSql } from './cycle-window.js'
import {
  checkedId,
  levels,
  normaliseOrganisation,
  retrieveOrganisation,
  hierarchyPath,
  problem,
} from './organisation-source.js'

// level is the kind of snapshot row the cycle covers: 'unit', 'district', 'state' or 'national'.
const cycleSql = `SELECT AssessmentCycleID AS id,source_code AS code,name,status,reference_start,reference_end,
  ${cycleLevelSql('assessment_cycle.AssessmentCycleID')} AS level,snapshot_generation AS generation,(SELECT capture_id FROM snapshot_import WHERE id=snapshot_generation) AS captureId,coverage_confirmed_at AS confirmed,lock_version AS revision,
  IF(snapshot_generation IS NULL,NULL,COALESCE((SELECT source_mode FROM snapshot_import WHERE id=snapshot_generation),'live')) AS capturedSource FROM assessment_cycle WHERE source_code=?`
async function cycleRow(q, code, lock = false) {
  if (typeof code !== 'string' || !code)
    throw problem(400, 'Choose an assessment cycle.')
  const [c] = await q(cycleSql + (lock ? ' FOR UPDATE' : ''), [code])
  if (!c) throw problem(404, 'Cycle not found.')
  return c
}
function draft(c) {
  if (c.status !== 'DRAFT')
    throw problem(409, 'The organisational snapshot and coverage are frozen.')
}
function current(c, revision) {
  if (c.revision !== revision)
    throw problem(409, 'The cycle has changed. Reload its snapshot.')
}
async function audit(q, c, actor, operation, detail) {
  await q(
    `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
    SELECT id,'CYCLE',?,?,? FROM app_user WHERE external_subject=?`,
    [c.code, operation, detail, actor],
  )
}
async function receipt(
  q,
  c,
  actor,
  operation,
  count,
  outcome,
  explanation,
  sourceMode = null,
) {
  const res = await q(
    `INSERT INTO snapshot_import(cycle_id,created_by,source_count,operation,outcome,explanation,source_mode,applied_at)
    SELECT ?,id,?,?,?,?,?,IF(?='Applied',UTC_TIMESTAMP(6),NULL) FROM app_user WHERE external_subject=?`,
    [c.id, count, operation, outcome, explanation, sourceMode, outcome, actor],
  )
  if (!res.insertId)
    throw problem(403, 'An authorised administrator is required.')
  await audit(q, c, actor, operation, outcome + ' · ' + explanation)
  return res.insertId
}

// Imports that read the hierarchy from its source or store it. A failure is
// recorded when Sai Connect, its data or the import itself failed. Refusals such
// as a stale revision, a missing permission or invalid input are not recorded.
const importActions = [
  'captureOrganisation',
  'finalizeCapture',
  'generateSnapshot',
  'regenerateSnapshot',
]
const importFailed = (error) =>
  !error.status || [422, 500, 502, 503].includes(error.status)
const unchanged =
  ' Existing snapshots and cycle links are unchanged. Please try again.'

async function failedImportTarget(q, b, actor) {
  if (b.action !== 'finalizeCapture')
    return {
      code: b.action === 'captureOrganisation' ? b.targetCycleId : b.cycleId,
      revision: b.revision,
    }
  if (!Number.isSafeInteger(b.reviewId)) return null
  const [r] = await q(reviewSelect() + ' AND r.id=?', [actor, b.reviewId])
  return r && { code: r.cycleId, revision: r.revision, mode: r.sourceMode }
}

// Call after the failed request has rolled back, so the record is kept. The
// failure changes no snapshot, capture or cycle link; the user is asked to retry.
export async function recordImportFailure(b, actor, error) {
  if (!importActions.includes(b.action) || !importFailed(error)) return error
  let failure = error
  if (!error.importFailure) {
    if (!error.status)
      console.error('Hierarchy import failed', error.code || error.name)
    const reason = (
      error.status && error.status !== 500
        ? error.message
        : 'The hierarchy import failed unexpectedly.'
    ).slice(0, 480)
    failure = Object.assign(problem(error.status || 500, reason + unchanged), {
      importFailure: reason,
    })
  }
  // Inside a request receipt this write would roll back with the request.
  // The caller records the failure once the receipt has rolled back.
  if (failure.recorded || inOperation()) return failure
  try {
    await transaction(async (q) => {
      const target = await failedImportTarget(q, b, actor)
      const [c] =
        typeof target?.code === 'string' && target.code
          ? await q(cycleSql + ' FOR UPDATE', [target.code])
          : []
      if (!c) {
        await q(
          `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
          SELECT id,'ORGANISATION_CAPTURE','hierarchy-import','Hierarchy import failed',? FROM app_user WHERE external_subject=?`,
          [failure.importFailure, actor],
        )
        return
      }
      const operation =
        b.action === 'captureOrganisation'
          ? 'Capture snapshot'
          : b.action === 'finalizeCapture'
            ? c.generation
              ? 'Regenerate snapshot'
              : 'Generate snapshot'
            : b.action === 'regenerateSnapshot'
              ? 'Regenerate snapshot'
              : 'Generate snapshot'
      const mode =
        target.mode ||
        c.capturedSource ||
        (await organisationService(q).catch(() => null))?.mode ||
        null
      const outcome =
        c.status === 'DRAFT' &&
        (target.revision === undefined || target.revision === c.revision)
          ? 'Failed'
          : 'Superseded'
      await receipt(q, c, actor, operation, 0, outcome, failure.importFailure, mode)
    })
    failure.recorded = true
  } catch (e) {
    console.error('The failed hierarchy import was not recorded', e.code || e.name)
  }
  return failure
}
async function identityMap(q, rows, sample) {
  const prefix = sample ? 'review' : 'sc'
  // Serialize alias assignment across cycles on the same service configuration row.

  const aliases = new Map(
    (
      await q(
        'SELECT source_key,unit_id FROM unit_crosswalk WHERE source_key LIKE ? OR source_key LIKE ?',
        [prefix + ':%', sample ? 'review-account:%' : 'sc-functional:%'],
      )
    ).map((r) => [r.source_key, r.unit_id]),
  )
  const legacyIds = new Map()
  // Positive source IDs in older imports can already have historical assessments.
  for (const legacy of sample
    ? []
    : await q(`SELECT DISTINCT AdminLevelID AS level,CAST(LocaleID AS CHAR) AS locale,unit_id AS id FROM organisation_snapshot
    WHERE level_kind IS NULL AND AdminLevelID>0`)) {
    const key = 'sc:' + legacy.level + ':' + legacy.locale
    if (
      (aliases.has(key) && aliases.get(key) !== legacy.id) ||
      (legacyIds.has(key) && legacyIds.get(key) !== legacy.id)
    )
      throw problem(422, 'Conflicting historical identities for ' + key)
    legacyIds.set(key, legacy.id)
  }
  const seen = new Set(),
    fresh = [],
    accountKeys = new Set()
  for (const row of rows) {
    const id = aliases.get(row.key) || legacyIds.get(row.key)
    row.accountKey = null
    if (row.kind === 'unit') {
      if (!sample) row.accountKey = 'sc-functional:' + row.locale
      else if (reviewConvenors.has(row.locale))
        row.accountKey = 'review-account:' + reviewConvenors.get(row.locale)
    }
    if (row.accountKey && accountKeys.has(row.accountKey))
      throw problem(422, 'Ambiguous functional unit identifier for ' + row.key)
    if (row.accountKey) accountKeys.add(row.accountKey)
    const account = aliases.get(row.accountKey)
    if (account && account !== id)
      throw problem(422, 'Ambiguous functional unit identifier for ' + row.key)
    row.unitId = id
    if (!row.unitId) fresh.push([row.key])
  }
  await insertRows(
    q,
    'stable_unit',
    ['source_key'],
    fresh,
    ' ON DUPLICATE KEY UPDATE id=stable_unit.id',
  )
  const ids = fresh.length
    ? new Map(
        (
          await q(
            'SELECT id,source_key FROM stable_unit WHERE source_key LIKE ? OR source_key LIKE ?',
            [prefix + ':%', sample ? 'review-account:%' : 'sc-functional:%'],
          )
        ).map((r) => [r.source_key, r.id]),
      )
    : null
  const added = []
  for (const row of rows) {
    row.unitId ||= ids.get(row.key)
    if (seen.has(row.unitId))
      throw problem(
        422,
        'Multiple organisations resolve to the same permanent identity.',
      )
    seen.add(row.unitId)
    for (const key of [row.key, row.accountKey])
      if (key && !aliases.has(key)) added.push([key, row.unitId])
  }
  await insertRows(q, 'unit_crosswalk', ['source_key', 'unit_id'], added)
  return added.length
}
const rowsSql = `SELECT s.unit_id AS unitId,s.name,s.level_kind AS kind,s.operational AS active,s.selected,s.established_on AS established,
  CAST(s.LocaleID AS CHAR) AS locale,s.AdminLevelID AS level,s.captured_at AS captured,cat.code AS category,
  p.unit_id AS parentId,p.name AS parentName,
  IF(s.level_kind='unit',p.unit_id,NULL) AS districtId,
  IF(s.level_kind='unit',g.unit_id,IF(s.level_kind='district',p.unit_id,NULL)) AS stateId,
  IF(s.level_kind='unit',g.name,IF(s.level_kind='district',p.name,NULL)) AS stateName,
  b.version_id AS binding
  FROM organisation_snapshot s LEFT JOIN category cat ON cat.id=s.category_id
  LEFT JOIN organisation_snapshot p ON p.AssessmentCycleID=s.AssessmentCycleID AND p.AdminLevelID=s.ParentAdminLevelID AND p.LocaleID=s.ParentLocaleID
  LEFT JOIN organisation_snapshot g ON g.AssessmentCycleID=p.AssessmentCycleID AND g.AdminLevelID=p.ParentAdminLevelID AND g.LocaleID=p.ParentLocaleID
  LEFT JOIN cycle_framework b ON b.cycle_id=s.AssessmentCycleID AND b.category_id=s.category_id
  WHERE s.AssessmentCycleID=? ORDER BY s.name,s.unit_id`
export function differences(before, after) {
  const previous = new Map(before.map((r) => [r.unitId, r])),
    changes = []
  for (const row of after) {
    const old = previous.get(row.unitId)
    const change = (attribute, from, to) =>
      changes.push({
        unitId: row.unitId,
        name: row.name,
        attribute,
        before: from,
        after: to,
      })
    if (!old) {
      change('Added', null, row.name)
      continue
    }
    previous.delete(row.unitId)
    for (const [field, label] of [
      ['name', 'Name'],
      ['category', 'Category'],
      ['active', 'Operational status'],
      ['selected', 'Coverage'],
    ])
      if (old[field] !== row[field]) change(label, old[field], row[field])
    if (old.parentId !== row.parentId)
      change('Parent', old.parentName, row.parentName)
    if (old.stateId !== row.stateId)
      change('State', old.stateName, row.stateName)
  }
  for (const r of previous.values())
    changes.push({
      unitId: r.unitId,
      name: r.name,
      attribute: 'Absent from source',
      before: r.name,
      after: null,
    })
  return changes
}
async function organisationService(q, lock = false) {
  const [r] = await q(
    "SELECT endpoint_path AS path,source_mode AS mode FROM organisation_service WHERE service_code='hierarchy'" +
      (lock ? ' FOR UPDATE' : ''),
  )
  if (!r) throw problem(503, 'The organisation service is not configured.')
  return { ...r, path: hierarchyPath(r.path) }
}
export async function organisationEndpointSettings(b, actor) {
  if (b.action === 'getOrganisationEndpoint') {
    const { path } = await organisationService(query)
    return { path }
  }
  const path = hierarchyPath(b.path)
  return transaction(async (q) => {
    const previous = await organisationService(q, true)
    if (previous.path !== b.previousPath)
      throw problem(
        409,
        'The endpoint has changed. Reload the settings before saving.',
      )
    if (previous.path !== path) {
      await q(
        "UPDATE organisation_service SET endpoint_path=? WHERE service_code='hierarchy'",
        [path],
      )
      await q(
        `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
        SELECT id,'ORGANISATION_SERVICE','hierarchy','Updated organisation service','Updated the Sai Connect hierarchy path.'
        FROM app_user WHERE external_subject=?`,
        [actor],
      )
    }
    return { path }
  })
}
async function fetchCapture(service, mode) {
  const payload = normaliseOrganisation(
    mode === 'sample'
      ? sampleOrganisation()
      : await retrieveOrganisation(service.path, { activeOnly: true }),
  )
  if (mode === 'sample')
    for (const row of payload.rows)
      row.key = 'review:' + row.level + ':' + row.locale
  return payload
}

const captureSelect =
  'SELECT id,name,description,details_revision AS detailsRevision,captured_at AS captured,source_mode AS sourceMode,unit_count AS units FROM organisation_capture'
function captureDetails({ name = '', description = '' }) {
  if (
    typeof name !== 'string' ||
    typeof description !== 'string' ||
    name.trim().length > 120 ||
    description.trim().length > 1000
  )
    throw problem(
      400,
      'Use up to 120 characters for the name and 1,000 for the description.',
    )
  return [name.trim() || null, description.trim() || null]
}

async function capturedSnapshot(q, id) {
  if (!Number.isSafeInteger(id) || id < 1)
    throw problem(400, 'Choose a captured snapshot.')
  const [capture] = await q(captureSelect + ' WHERE id=?', [id])
  if (!capture) throw problem(404, 'Captured snapshot not found.')
  const rows = await q(
    `SELECT n.unit_id AS unitId,n.parent_id AS parentId,n.name,n.kind,n.operational AS active,cat.code AS category,
    IF(n.kind='unit',n.parent_id,NULL) AS districtId,
    IF(n.kind='unit',p.parent_id,IF(n.kind='district',n.parent_id,NULL)) AS stateId,1 AS binding,0 AS selected
    FROM organisation_capture_unit n LEFT JOIN organisation_capture_unit p ON p.capture_id=n.capture_id AND p.unit_id=n.parent_id
    LEFT JOIN category cat ON cat.id=n.category_id WHERE n.capture_id=? ORDER BY n.name,n.unit_id`,
    [id],
  )
  return { capture, rows }
}

async function storeCapture(
  q,
  actor,
  mode,
  { rows, captured, details = [null, null] },
  cycle,
) {
  const mapped = await identityMap(q, rows, mode === 'sample')
  const header = await q(
    `INSERT INTO organisation_capture(captured_at,source_mode,created_by,unit_count,name,description)
    SELECT ?,?,id,?,?,? FROM app_user WHERE external_subject=?`,
    [
      captured,
      mode,
      rows.filter((r) => r.kind === 'unit').length,
      ...details,
      actor,
    ],
  )
  if (!header.insertId)
    throw problem(403, 'An authorised administrator is required.')
  const categories = new Map(
    (await q('SELECT id,code FROM category')).map((r) => [r.code, r.id]),
  )
  const identities = new Map(
    rows.map((r) => [r.level + ':' + r.locale, r.unitId]),
  )
  await insertRows(
    q,
    'organisation_capture_unit',
    [
      'capture_id',
      'unit_id',
      'parent_id',
      'level_id',
      'locale_id',
      'kind',
      'name',
      'category_id',
      'operational',
      'established_on',
    ],
    rows.map((r) => {
      const category = categories.get(r.category) || null
      if (r.kind === 'unit' && !category)
        throw problem(422, 'Missing SDF category mapping for ' + r.key)
      return [
        header.insertId,
        r.unitId,
        r.kind === 'national'
          ? null
          : identities.get(r.parentLevel + ':' + r.parentLocale),
        r.level,
        r.locale,
        r.kind,
        r.name,
        category,
        r.active,
        r.established,
      ]
    }),
  )
  await q(
    `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
    SELECT created_by,'ORGANISATION_CAPTURE',?,'Capture organisation hierarchy',? FROM organisation_capture WHERE id=?`,
    [
      'snapshot-' + header.insertId,
      mode +
        ' · ' +
        rows.length +
        ' records, ' +
        mapped +
        ' new source mappings.',
      header.insertId,
    ],
  )
  if (cycle)
    await audit(
      q,
      cycle,
      actor,
      'Reconcile organisation identities',
      mapped + ' new source mappings.',
    )
  return header.insertId
}

async function useCapture(q, c, actor, id, operation, units) {
  const { capture, rows } = await capturedSnapshot(q, id)
  const before = await q(rowsSql, [c.id])
  if (before.some((r) => !r.kind))
    throw problem(
      409,
      'The draft has legacy snapshot rows. Reconcile them before importing.',
    )
  const bindings = new Set(
    (
      await q(
        'SELECT cat.code FROM cycle_framework b JOIN category cat ON cat.id=b.category_id WHERE b.cycle_id=?',
        [c.id],
      )
    ).map((r) => r.code),
  )
  // A level cycle covers rows of its level. Captures carry a category only for units.
  const eligible = new Set(
    rows
      .filter(
        (r) =>
          r.kind === c.level &&
          r.active !== 0 &&
          bindings.has(c.level === 'unit' ? r.category : c.level),
      )
      .map((r) => r.unitId),
  )
  if (
    units !== undefined &&
    (!Array.isArray(units) || units.some((id) => !eligible.has(id)))
  )
    throw problem(400, 'Coverage includes an ineligible unit.')
  const selected =
    units ??
    before
      .filter((r) => r.selected && eligible.has(r.unitId))
      .map((r) => r.unitId)
  for (const kind of [...levels].reverse())
    await q(
      'DELETE FROM organisation_snapshot WHERE AssessmentCycleID=? AND level_kind=?',
      [c.id, kind],
    )
  for (const kind of levels)
    await q(
      `INSERT INTO organisation_snapshot(AssessmentCycleID,AdminLevelID,LocaleID,ParentAdminLevelID,ParentLocaleID,unit_id,name,category_id,selected,captured_at,level_kind,operational,established_on)
      SELECT ?,n.level_id,n.locale_id,p.level_id,p.locale_id,n.unit_id,n.name,n.category_id,0,h.captured_at,n.kind,n.operational,n.established_on
      FROM organisation_capture_unit n JOIN organisation_capture h ON h.id=n.capture_id
      LEFT JOIN organisation_capture_unit p ON p.capture_id=n.capture_id AND p.unit_id=n.parent_id WHERE n.capture_id=? AND n.kind=?`,
      [c.id, id, kind],
    )
  if (c.level !== 'unit')
    await q(
      `UPDATE organisation_snapshot s JOIN category cat ON cat.code=? SET s.category_id=cat.id
      WHERE s.AssessmentCycleID=? AND s.level_kind=?`,
      [c.level, c.id, c.level],
    )
  for (let i = 0; i < selected.length; i += 500) {
    const part = selected.slice(i, i + 500)
    await q(
      'UPDATE organisation_snapshot SET selected=1 WHERE AssessmentCycleID=? AND unit_id IN (' +
        part.map(() => '?').join(',') +
        ')',
      [c.id, ...part],
    )
  }
  const changes = differences(before, await q(rowsSql, [c.id]))
  const gen = await receipt(
    q,
    c,
    actor,
    operation,
    rows.length,
    'Applied',
    (capture.sourceMode === 'sample' ? 'Sample hierarchy · ' : '') +
      rows.length +
      ' records, ' +
      changes.length +
      ' changes.',
    capture.sourceMode,
  )
  await q('UPDATE snapshot_import SET capture_id=? WHERE id=?', [id, gen])
  await insertRows(
    q,
    'snapshot_change',
    ['import_id', 'unit_id', 'attribute', 'before_value', 'after_value'],
    changes.map((r) => [gen, r.unitId, r.attribute, r.before, r.after]),
  )
  await q(
    'UPDATE assessment_cycle SET snapshot_generation=?,coverage_confirmed_at=NULL,lock_version=lock_version+1 WHERE AssessmentCycleID=?',
    [gen, c.id],
  )
  return gen
}

async function commitCycleCapture(
  q,
  lockedCycle,
  actor,
  mode,
  payload,
  operation,
) {
  const { rows } = payload
  const pending = await q(
    `SELECT r.source_key FROM snapshot_identity_review r JOIN snapshot_import i ON i.id=r.import_id
          WHERE i.cycle_id=? AND r.verified_in IS NULL`,
    [lockedCycle.id],
  )
  const supplied = new Set(rows.map((r) => r.key))
  if (pending.some((r) => !supplied.has(r.source_key)))
    throw problem(
      422,
      'Sai Connect has not supplied a reconciled source identifier. Verify the new identifier and retry.',
    )
  const captureId = await storeCapture(q, actor, mode, payload, lockedCycle)
  const idsByKey = new Map(rows.map((row) => [row.key, row.unitId]))
  const selected = payload.unitKeys?.map((key) => idsByKey.get(key))
  const gen = await useCapture(
    q,
    lockedCycle,
    actor,
    captureId,
    operation,
    selected,
  )
  if (pending.length)
    await q(
      `UPDATE snapshot_identity_review r JOIN snapshot_import i ON i.id=r.import_id SET r.verified_in=?
          WHERE i.cycle_id=? AND r.verified_in IS NULL`,
      [gen, lockedCycle.id],
    )
  return captureId
}

export async function generateOrganisationSnapshot(
  code,
  actor,
  { regenerate = false, revision } = {},
) {
  const connection = await connect()
  try {
    const [[{ locked }]] = await connection.execute(
      "SELECT GET_LOCK(SHA2(CONCAT(DATABASE(),'/snapshot/',?),256),0) AS locked",
      [code],
    )
    if (!locked)
      throw problem(409, 'Snapshot generation is already in progress.')
    const c = await cycleRow(query, code)
    draft(c)
    if (c.generation && !regenerate) return
    if (regenerate) current(c, revision)
    const operation = regenerate ? 'Regenerate snapshot' : 'Generate snapshot'
    let mode
    try {
      const service = await organisationService(query)
      mode = c.capturedSource || service.mode
      const payload = await fetchCapture(service, mode)
      await transaction(async (q) => {
        const lockedCycle = await cycleRow(q, code, true)
        draft(lockedCycle)
        current(lockedCycle, c.revision)
        const latestService = await organisationService(q, true)
        if (
          (lockedCycle.capturedSource || latestService.mode) !== mode ||
          (mode === 'live' && latestService.path !== service.path)
        )
          throw problem(
            409,
            'Endpoint changed during retrieval. Generate again.',
          )
        await commitCycleCapture(
          q,
          lockedCycle,
          actor,
          mode,
          payload,
          operation,
        )
      })
    } catch (error) {
      throw await recordImportFailure(
        {
          action: regenerate ? 'regenerateSnapshot' : 'generateSnapshot',
          cycleId: code,
          revision: c.revision,
        },
        actor,
        error,
      )
    }
  } finally {
    await connection.end()
  }
}

async function ready(q, c, rows) {
  const errors = [],
    warnings = [],
    overlaps = [],
    selected = rows.filter((r) => r.selected)
  if (!c.generation) errors.push('Generate an organisational snapshot.')
  if (!selected.length) errors.push('Select at least one participating unit.')
  if (selected.some((r) => r.kind !== c.level || r.active === 0 || !r.binding))
    errors.push(
      'Every selected unit needs an eligible category and published framework binding.',
    )
  // A failed import changed nothing, so the linked snapshot remains usable.
  const [last] = await q(
    "SELECT outcome FROM snapshot_import WHERE cycle_id=? AND operation IN ('Generate snapshot','Regenerate snapshot','Apply captured snapshot','Reconcile source identifier') AND outcome NOT IN ('Superseded','Failed') ORDER BY id DESC LIMIT 1",
    [c.id],
  )
  if (last?.outcome === 'Pending')
    errors.push('Regenerate the snapshot to verify the reconciled identifier.')
  const unknown = rows.filter((r) => r.active === null).length
  if (unknown)
    warnings.push(
      unknown + ' organisations have no reported operational status.',
    )
  if (c.status === 'DRAFT' && c.generation) {
    // An overlapping reporting period of the same level is allowed; Open cycle warns about it.
    const clashes = await q(
      `SELECT name FROM assessment_cycle WHERE AssessmentCycleID<>? AND status IN ('OPEN','CLOSED','ARCHIVED') AND reference_start<=? AND reference_end>=?
      AND ${cycleLevelSql('assessment_cycle.AssessmentCycleID')}=? ORDER BY reference_start,name`,
      [c.id, c.reference_end, c.reference_start, c.level],
    )
    overlaps.push(...clashes.map((r) => r.name))
    const [expired] = await q(
      'SELECT 1 FROM assessment_cycle WHERE AssessmentCycleID=? AND closes_at<=UTC_TIMESTAMP(6)',
      [c.id],
    )
    if (expired) errors.push('The submission period has ended.')
    // The reporting period is a prior period: it ends before submissions open, on the
    // opening date or, without one, today (India time). Drafts saved earlier may not.
    const [unfinished] = await q(
      `SELECT DATE_FORMAT(reference_end,'%Y-%m-%d') AS dateTo,opens_at IS NOT NULL AS dated FROM assessment_cycle
      WHERE AssessmentCycleID=? AND reference_end>=COALESCE(DATE(opens_at+INTERVAL 330 MINUTE),DATE(UTC_TIMESTAMP(6)+INTERVAL 330 MINUTE))`,
      [c.id],
    )
    if (unfinished)
      errors.push('The reporting period ends on ' + unfinished.dateTo + ', so submissions cannot open ' +
        (unfinished.dated ? 'on the opening date' : 'today') + '. Change the reporting period or set Opens on to a later day.')
    const [policy] = await q(
      'SELECT policy FROM assessment_cycle WHERE AssessmentCycleID=?',
      [c.id],
    )
    const rules = await cycleQuestionRules(q,c.id,json(policy.policy)?.questionnaire || {})
    for (const v of await q(
      'SELECT v.*,cat.code FROM cycle_framework b JOIN category cat ON cat.id=b.category_id JOIN framework_version v ON v.id=b.version_id WHERE b.cycle_id=?',
      [c.id],
    )) {
      if (!['PUBLISHED', 'ARCHIVED'].includes(v.status))
        errors.push('Select a published framework version.')
      {
        const catalog = await readCatalog(q, v)
        try {
          validateCycleQuestions(catalog, rules[v.code] || {}, true)
        } catch (e) {
          if (e.status !== 400) throw e
          errors.push(e.message)
        }
      }
    }
  }
  return { errors, warnings, overlaps, confirmed: Boolean(c.confirmed) }
}

async function review(q, c, compareCode) {
  const rows = await q(rowsSql, [c.id])
  const [previous] = compareCode
    ? [await cycleRow(q, compareCode)]
    : await q(
        `SELECT AssessmentCycleID AS id,name FROM assessment_cycle
    WHERE reference_start<? AND snapshot_generation IS NOT NULL AND ${cycleLevelSql('assessment_cycle.AssessmentCycleID')}=?
    ORDER BY reference_start DESC,AssessmentCycleID DESC LIMIT 1`,
        [c.reference_start, c.level],
      )
  const history = await q(
    `SELECT i.id,i.created_at AS at,i.operation,i.outcome,i.explanation,u.external_subject AS actor FROM snapshot_import i
    JOIN app_user u ON u.id=i.created_by WHERE i.cycle_id=? AND i.operation IS NOT NULL ORDER BY i.id DESC`,
    [c.id],
  )
  const changes =
    c.generation &&
    history.some(
      (h) =>
        h.id === c.generation &&
        ['Regenerate snapshot', 'Apply captured snapshot'].includes(
          h.operation,
        ),
    )
      ? await q(
          `SELECT h.unit_id AS unitId,COALESCE(s.name,h.before_value) AS name,h.attribute,h.before_value AS beforeValue,h.after_value AS afterValue FROM snapshot_change h
    LEFT JOIN organisation_snapshot s ON s.AssessmentCycleID=? AND s.unit_id=h.unit_id WHERE h.import_id=?`,
          [c.id, c.generation],
        )
      : []
  const service = await organisationService(q)
  return {
    cycle: c,
    rows,
    readiness: await ready(q, c, rows),
    history,
    changes,
    sourceMode: c.capturedSource || service.mode,
    comparison:
      previous && c.generation
        ? {
            name: previous.name,
            changes: differences(await q(rowsSql, [previous.id]), rows),
          }
        : null,
  }
}
const reviewSelect = (
  includePath = false,
) => `SELECT r.id,r.captured_at AS captured,r.source_mode AS sourceMode,r.unit_count AS units,c.source_code AS cycleId,
  c.name AS cycleName,r.cycle_revision AS revision,r.capture_id AS captureId${includePath ? ',r.source_path AS sourcePath' : ''}
  FROM organisation_capture_review r JOIN app_user u ON u.id=r.created_by LEFT JOIN assessment_cycle c ON c.AssessmentCycleID=r.cycle_id WHERE u.external_subject=?`

export async function prepareCapture(actor, code, revision) {
  const cycle = code ? await cycleRow(query, code) : null
  if (cycle) {
    draft(cycle)
    current(cycle, revision)
  }
  const service = await organisationService(query)
  const mode = cycle?.capturedSource || service.mode
  const { rows, captured } = await fetchCapture(service, mode)
  return transaction(async (q) => {
    const header = await q(
      `INSERT INTO organisation_capture_review(created_by,captured_at,source_mode,source_path,unit_count,cycle_id,cycle_revision)
      SELECT id,?,?,?,?,?,? FROM app_user WHERE external_subject=?`,
      [
        captured,
        mode,
        service.path,
        rows.filter((r) => r.kind === 'unit').length,
        cycle?.id ?? null,
        cycle?.revision ?? null,
        actor,
      ],
    )
    if (!header.insertId)
      throw problem(403, 'An authorised administrator is required.')
    await insertRows(
      q,
      'organisation_capture_review_unit',
      [
        'review_id',
        'level_id',
        'locale_id',
        'parent_level',
        'parent_locale',
        'kind',
        'name',
        'category_code',
        'operational',
        'established_on',
      ],
      rows.map((r) => [
        header.insertId,
        r.level,
        r.locale,
        r.parentLevel,
        r.parentLocale,
        r.kind,
        r.name,
        r.category ?? null,
        r.active,
        r.established,
      ]),
    )
    return { reviewId: header.insertId }
  })
}

// An in-progress cycle may add units from its linked snapshot. Units already
// covered and their questionnaires are never changed.
async function extendCoverage(q, c, b, actor) {
  if (c.status !== 'OPEN' || !c.generation)
    throw problem(409, 'Only an in-progress cycle can add units this way.')
  current(c, b.revision)
  if (!Array.isArray(b.units) || !b.units.length)
    throw problem(400, 'Choose at least one unit to add.')
  const rows = await q(rowsSql, [c.id])
  const addable = new Set(rows.filter((r) => r.kind === c.level && r.active !== 0 && r.binding && !r.selected).map((r) => r.unitId))
  const ids = [...new Set(b.units)]
  if (ids.some((id) => !addable.has(id)))
    throw problem(400, 'Choose units from the linked snapshot that are not yet covered.')
  let created = 0
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500)
    const slots = part.map(() => '?').join(',')
    try {
      await q(
        'UPDATE organisation_snapshot SET selected=1 WHERE AssessmentCycleID=? AND selected=0 AND unit_id IN (' + slots + ')',
        [c.id, ...part],
      )
    } catch (error) {
      if (error.sqlState === '45000')
        throw problem(409, 'Apply database migration 021 before adding units to an in-progress cycle.')
      throw error
    }
    created += (
      await q(
        `INSERT INTO assessment(cycle_id,unit_id,version_id,category_id,status)
        SELECT s.AssessmentCycleID,s.unit_id,b.version_id,s.category_id,'NOT_STARTED' FROM organisation_snapshot s
        JOIN cycle_framework b ON b.cycle_id=s.AssessmentCycleID AND b.category_id=s.category_id
        WHERE s.AssessmentCycleID=? AND s.selected=1 AND s.level_kind=? AND s.unit_id IN (${slots})
        AND NOT EXISTS (SELECT 1 FROM assessment a WHERE a.cycle_id=s.AssessmentCycleID AND a.unit_id=s.unit_id)`,
        [c.id, c.level, ...part],
      )
    ).affectedRows
  }
  const log = await receipt(q, c, actor, 'Extend coverage', ids.length, 'Applied',
    ids.length + ' units added to the in-progress cycle, ' + created + ' assessments created.')
  await insertRows(q, 'snapshot_change', ['import_id', 'unit_id', 'attribute', 'before_value', 'after_value'],
    ids.map((id) => [log, id, 'Coverage', 0, 1]))
  await q('UPDATE assessment_cycle SET lock_version=lock_version+1 WHERE AssessmentCycleID=?', [c.id])
}

// A unit can leave an in-progress cycle, for example at its own request. Its
// questionnaire and answers are kept, so adding it back restores them.
async function removeCoverage(q, c, b, actor) {
  if (c.status !== 'OPEN' || !c.generation)
    throw problem(409, 'Only an in-progress cycle can remove units this way.')
  current(c, b.revision)
  if (!Array.isArray(b.units) || !b.units.length)
    throw problem(400, 'Choose at least one unit to remove.')
  const reason = typeof b.reason === 'string' ? b.reason.trim() : ''
  if (!reason || reason.length > 300)
    throw problem(400, 'Enter a reason of up to 300 characters for removing these units.')
  const rows = await q(rowsSql, [c.id])
  const covered = new Set(rows.filter((r) => r.kind === c.level && r.selected).map((r) => r.unitId))
  const ids = [...new Set(b.units)]
  if (ids.some((id) => !covered.has(id)))
    throw problem(400, 'Choose units that are covered by this cycle.')
  if (ids.length === covered.size)
    throw problem(400, 'At least one unit must stay in the cycle. To stop the whole cycle, deactivate it.')
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500)
    try {
      await q(
        'UPDATE organisation_snapshot SET selected=0 WHERE AssessmentCycleID=? AND selected=1 AND unit_id IN (' + part.map(() => '?').join(',') + ')',
        [c.id, ...part],
      )
    } catch (error) {
      if (error.sqlState === '45000')
        throw problem(409, 'Apply database migration 023 before removing units from an in-progress cycle.')
      throw error
    }
    await supersedeUnitAssessment(q, c.id, part)
  }
  const log = await receipt(q, c, actor, 'Remove units', ids.length, 'Applied',
    ids.length + ' units removed from the in-progress cycle. Their answers are kept. Reason: ' + reason)
  await insertRows(q, 'snapshot_change', ['import_id', 'unit_id', 'attribute', 'before_value', 'after_value'],
    ids.map((id) => [log, id, 'Coverage', 1, 0]))
  await q('UPDATE assessment_cycle SET lock_version=lock_version+1 WHERE AssessmentCycleID=?', [c.id])
}

export const snapshotActions = [
  'captureLibrary',
  'viewCaptureReview',
  'finalizeCapture',
  'discardCapture',
  'updateCaptureDetails',
  'deleteCapture',
  'archiveCapture',
  'restoreCapture',
  'viewCapture',
  'captureOrganisation',
  'applyCapture',
  'organisationSnapshot',
  'generateSnapshot',
  'regenerateSnapshot',
  'saveCoverage',
  'extendCoverage',
  'removeCoverage',
  'confirmCoverage',
  'validateSnapshot',
  'openCycle',
  'reconcileSourceIdentifier',
]
export async function snapshotAction(b, actor) {
  try {
    return await snapshotStep(b, actor)
  } catch (error) {
    throw await recordImportFailure(b, actor, error)
  }
}
// Migration 022 adds the archive column. Until it is applied, nothing is archived.
let archiveReady = false
async function archiveColumn(q) {
  if (!archiveReady)
    archiveReady = (
      await q(
        "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='organisation_capture' AND COLUMN_NAME='archived_at'",
      )
    ).length > 0
  return archiveReady
}
async function snapshotStep(b, actor) {
  const { action, cycleId: code } = b
  if (action === 'captureLibrary')
    return transaction(async (q) => {
      const archived = (await archiveColumn(q)) ? 'h.archived_at' : 'NULL'
      const captures =
        await q(`SELECT h.id,h.name,h.description,h.details_revision AS detailsRevision,h.captured_at AS captured,h.source_mode AS sourceMode,h.unit_count AS units,
        ${archived} AS archivedAt,
        COUNT(CASE WHEN n.kind='state' THEN 1 END) AS states,
        COUNT(CASE WHEN n.kind='district' THEN 1 END) AS districts,
        COUNT(CASE WHEN cat.code='samithi' THEN 1 END) AS samithis,
        COUNT(CASE WHEN cat.code='bhajan-mandali' THEN 1 END) AS mandalis
        FROM organisation_capture h LEFT JOIN organisation_capture_unit n ON n.capture_id=h.id LEFT JOIN category cat ON cat.id=n.category_id
        GROUP BY h.id,h.name,h.description,h.details_revision,h.captured_at,h.source_mode,h.unit_count,${archived} ORDER BY h.id DESC`)
      const links =
        await q(`SELECT i.capture_id AS captureId,c.source_code AS id,c.name,LOWER(c.status) AS status,
      MAX(i.id=c.snapshot_generation) AS currentLink FROM snapshot_import i JOIN assessment_cycle c ON c.AssessmentCycleID=i.cycle_id
      WHERE i.capture_id IS NOT NULL GROUP BY i.capture_id,c.source_code,c.name,c.status ORDER BY c.name`)
      const grouped = new Map(captures.map((c) => [c.id, []]))
      for (const { captureId, ...cycle } of links)
        grouped.get(captureId).push(cycle)
      const drafts = await q(
        `SELECT d.*,COUNT(CASE WHEN n.kind='state' THEN 1 END) AS states,
        COUNT(CASE WHEN n.kind='district' THEN 1 END) AS districts,
        COUNT(CASE WHEN n.category_code='samithi' THEN 1 END) AS samithis,
        COUNT(CASE WHEN n.category_code='bhajan-mandali' THEN 1 END) AS mandalis
        FROM (SELECT r.id,r.captured_at AS captured,r.source_mode AS sourceMode,r.unit_count AS units,c.source_code AS cycleId,c.name AS cycleName
          FROM organisation_capture_review r JOIN app_user u ON u.id=r.created_by LEFT JOIN assessment_cycle c ON c.AssessmentCycleID=r.cycle_id
          WHERE u.external_subject=? AND r.capture_id IS NULL) d
        LEFT JOIN organisation_capture_review_unit n ON n.review_id=d.id
        GROUP BY d.id,d.captured,d.sourceMode,d.units,d.cycleId,d.cycleName ORDER BY d.id DESC`,
        [actor],
      )
      const failures = await q(
        `SELECT * FROM (
          SELECT CONCAT('capture-',e.id) AS id,e.created_at AS at,e.operation_detail AS explanation,u.external_subject AS actor,NULL AS cycleName
          FROM audit_event e JOIN app_user u ON u.id=e.actor_id
          WHERE e.object_type='ORGANISATION_CAPTURE' AND e.object_id='hierarchy-import'
          UNION ALL
          SELECT CONCAT('cycle-',i.id),i.created_at,i.explanation,u.external_subject,c.name
          FROM snapshot_import i JOIN app_user u ON u.id=i.created_by JOIN assessment_cycle c ON c.AssessmentCycleID=i.cycle_id
          WHERE i.outcome='Failed' AND i.operation IN ('Capture snapshot','Generate snapshot','Regenerate snapshot')
        ) f ORDER BY at DESC,id DESC LIMIT 5`,
      )
      return {
        captures: captures.map((c) => ({ ...c, cycles: grouped.get(c.id) })),
        drafts,
        failures,
      }
    }, true)
  if (action === 'deleteCapture' || action === 'updateCaptureDetails')
    return transaction(async (q) => {
      if (!Number.isSafeInteger(b.captureId) || b.captureId < 1)
        throw problem(400, 'Choose a captured snapshot.')
      const [capture] = await q(captureSelect + ' WHERE id=? FOR UPDATE', [
        b.captureId,
      ])
      if (!capture) throw problem(404, 'Captured snapshot not found.')
      if (action === 'updateCaptureDetails') {
        if (capture.detailsRevision !== b.detailsRevision)
          throw problem(
            409,
            'The snapshot details changed. Reload before editing.',
          )
        const [name, description] = captureDetails(b)
        await q(
          'UPDATE organisation_capture SET name=?,description=?,details_revision=details_revision+1 WHERE id=?',
          [name, description, capture.id],
        )
        return {
          ...capture,
          name,
          description,
          detailsRevision: capture.detailsRevision + 1,
        }
      }
      const [references] = await q(
        'SELECT EXISTS(SELECT 1 FROM snapshot_import WHERE capture_id=?) OR EXISTS(SELECT 1 FROM assessment WHERE organisation_capture_id=?) AS linked',
        [capture.id, capture.id],
      )
      if (references.linked)
        throw problem(
          409,
          'A cycle has used this snapshot. Its history must be retained.',
        )
      await q('DELETE FROM organisation_capture_review WHERE capture_id=?', [
        capture.id,
      ])
      await q('DELETE FROM organisation_capture_unit WHERE capture_id=?', [
        capture.id,
      ])
      await q('DELETE FROM organisation_capture WHERE id=?', [capture.id])
      await q(
        `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
        SELECT id,'ORGANISATION_CAPTURE',?,'Delete unlinked snapshot',? FROM app_user WHERE external_subject=?`,
        [
          'snapshot-' + capture.id,
          capture.name || 'Snapshot ' + capture.id,
          actor,
        ],
      )
      return { deleted: true }
    })
  // Archiving only moves a snapshot to the Archive list. Links, units and history are unchanged.
  if (action === 'archiveCapture' || action === 'restoreCapture')
    return transaction(async (q) => {
      if (!Number.isSafeInteger(b.captureId) || b.captureId < 1)
        throw problem(400, 'Choose a captured snapshot.')
      if (!(await archiveColumn(q)))
        throw problem(409, 'Apply database migration 022 before archiving snapshots.')
      const [capture] = await q(
        'SELECT id,name,archived_at AS archivedAt FROM organisation_capture WHERE id=? FOR UPDATE',
        [b.captureId],
      )
      if (!capture) throw problem(404, 'Captured snapshot not found.')
      const archive = action === 'archiveCapture'
      if (Boolean(capture.archivedAt) === archive)
        throw problem(409, archive ? 'This snapshot is already archived.' : 'This snapshot is not archived.')
      await q(
        'UPDATE organisation_capture SET archived_at=' + (archive ? 'UTC_TIMESTAMP(6)' : 'NULL') + ' WHERE id=?',
        [capture.id],
      )
      await q(
        `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
        SELECT id,'ORGANISATION_CAPTURE',?,?,? FROM app_user WHERE external_subject=?`,
        ['snapshot-' + capture.id, archive ? 'Archive snapshot' : 'Restore snapshot', capture.name || 'Snapshot ' + capture.id, actor],
      )
      const [{ archivedAt }] = await q('SELECT archived_at AS archivedAt FROM organisation_capture WHERE id=?', [capture.id])
      return { id: capture.id, archivedAt }
    })
  if (action === 'viewCapture')
    return transaction((q) => capturedSnapshot(q, b.captureId), true)
  if (action === 'captureOrganisation')
    return prepareCapture(actor, b.targetCycleId, b.revision)
  if (
    action === 'viewCaptureReview' ||
    action === 'finalizeCapture' ||
    action === 'discardCapture'
  ) {
    return transaction(async (q) => {
      if (!Number.isSafeInteger(b.reviewId))
        throw problem(400, 'Choose a capture to review.')
      const [r] = await q(
        reviewSelect(action === 'finalizeCapture') +
          ' AND r.id=?' +
          (action === 'viewCaptureReview' ? '' : ' FOR UPDATE'),
        [actor, b.reviewId],
      )
      if (!r) {
        if (action === 'discardCapture') return { discarded: true }
        throw problem(404, 'This capture review is unavailable.')
      }
      if (r.captureId) {
        if (action === 'finalizeCapture')
          return { captureId: r.captureId, cycleId: r.cycleId }
        throw problem(409, 'This snapshot has already been saved.')
      }
      if (action === 'discardCapture') {
        await q('DELETE FROM organisation_capture_review WHERE id=?', [r.id])
        return { discarded: true }
      }
      const rows = await q(
        `SELECT level_id AS level,CAST(locale_id AS CHAR) AS locale,parent_level AS parentLevel,
        CAST(parent_locale AS CHAR) AS parentLocale,kind,name,category_code AS category,operational AS active,established_on AS established
        FROM organisation_capture_review_unit WHERE review_id=? ORDER BY name,level_id,locale_id`,
        [r.id],
      )
      const prefix = r.sourceMode === 'sample' ? 'review:' : 'sc:'
      for (const row of rows) row.key = prefix + row.level + ':' + row.locale
      if (action === 'viewCaptureReview') {
        const parents = new Map(
          rows.map((row) => [
            row.key,
            row.parentLevel === null
              ? null
              : prefix + row.parentLevel + ':' + row.parentLocale,
          ]),
        )
        // For a replacement, carry forward the eligible coverage by stable identity.
        const bindings = r.cycleId
          ? await q(
              `SELECT cat.code FROM cycle_framework b JOIN category cat ON cat.id=b.category_id
          JOIN assessment_cycle c ON c.AssessmentCycleID=b.cycle_id WHERE c.source_code=?`,
              [r.cycleId],
            )
          : []
        const previouslySelected = r.cycleId
          ? await q(
              `SELECT x.source_key AS sourceKey FROM organisation_snapshot s
          JOIN assessment_cycle c ON c.AssessmentCycleID=s.AssessmentCycleID JOIN unit_crosswalk x ON x.unit_id=s.unit_id
          WHERE c.source_code=? AND s.selected=1`,
              [r.cycleId],
            )
          : []
        const allowed = new Set(bindings.map((row) => row.code))
        // A level cycle covers rows of its level. Captures carry a category only for units.
        const level = bindingLevel([...allowed])
        const participant = (row) =>
          level === 'unit' ? allowed.has(row.category) : row.kind === level
        const selectedKeys = new Set(
          previouslySelected.map((row) => row.sourceKey),
        )
        return {
          draft: { ...r, level },
          rows: rows.map((row) => {
            const parentId = parents.get(row.key)
            return {
              unitId: row.key,
              parentId,
              kind: row.kind,
              name: row.name,
              category: row.category,
              active: row.active,
              binding: !r.cycleId || participant(row),
              selected:
                selectedKeys.has(row.key) &&
                participant(row) &&
                row.active !== 0,
              districtId: row.kind === 'unit' ? parentId : null,
              stateId:
                row.kind === 'unit'
                  ? parents.get(parentId)
                  : row.kind === 'district'
                    ? parentId
                    : null,
            }
          }),
        }
      }
      const cycle = r.cycleId ? await cycleRow(q, r.cycleId, true) : null
      if (cycle) {
        draft(cycle)
        current(cycle, r.revision)
      }
      const service = await organisationService(q, true)
      if (
        (cycle?.capturedSource || service.mode) !== r.sourceMode ||
        (r.sourceMode === 'live' && service.path !== r.sourcePath)
      )
        throw problem(
          409,
          'The organisation source changed. Discard this review and capture again.',
        )
      if (cycle && (!Array.isArray(b.unitKeys) || !b.unitKeys.length))
        throw problem(
          400,
          'Select at least one participating unit before linking.',
        )
      const payload = {
        rows,
        captured: r.captured,
        details: captureDetails(b),
        unitKeys: cycle ? b.unitKeys : undefined,
      }
      const captureId = cycle
        ? await commitCycleCapture(
            q,
            cycle,
            actor,
            r.sourceMode,
            payload,
            cycle.generation ? 'Regenerate snapshot' : 'Generate snapshot',
          )
        : await storeCapture(q, actor, r.sourceMode, payload)
      await q(
        'UPDATE organisation_capture_review SET capture_id=? WHERE id=?',
        [captureId, r.id],
      )
      await q(
        'DELETE FROM organisation_capture_review_unit WHERE review_id=?',
        [r.id],
      )
      return { captureId, cycleId: r.cycleId }
    }, action === 'viewCaptureReview')
  }
  if (action === 'generateSnapshot' || action === 'regenerateSnapshot')
    await generateOrganisationSnapshot(code, actor, {
      regenerate: action === 'regenerateSnapshot',
      revision: b.revision,
    })
  else if (action !== 'organisationSnapshot') {
    await transaction(async (q) => {
      // Match the cycle editor's calendar lock order.
      if (action === 'openCycle')
        await q('SELECT id FROM framework WHERE code=? FOR UPDATE', [
          masterFrameworkId,
        ])
      const c = await cycleRow(q, code, true)
      if (action === 'openCycle' && c.status === 'OPEN' && c.generation) return
      if (action === 'validateSnapshot') {
        const r = await ready(q, c, await q(rowsSql, [c.id]))
        await audit(
          q,
          c,
          actor,
          'Validate organisational snapshot',
          (
            r.errors.join(' ') ||
            (r.confirmed ? 'Passed' : 'Coverage confirmation pending')
          ).slice(0, 512),
        )
        return
      }
      if (action === 'extendCoverage') return extendCoverage(q, c, b, actor)
      if (action === 'removeCoverage') return removeCoverage(q, c, b, actor)
      draft(c)
      current(c, b.revision)
      if (action === 'applyCapture') {
        const service = await organisationService(q, true)
        const [capture] = await q(captureSelect + ' WHERE id=? FOR UPDATE', [
          b.captureId ?? null,
        ])
        if (
          !capture ||
          capture.sourceMode !== (c.capturedSource || service.mode)
        )
          throw problem(
            400,
            'Choose a snapshot from the same organisation source as the cycle.',
          )
        const pending = await q(
          'SELECT r.import_id FROM snapshot_identity_review r JOIN snapshot_import i ON i.id=r.import_id WHERE i.cycle_id=? AND r.verified_in IS NULL LIMIT 1',
          [c.id],
        )
        if (pending.length)
          throw problem(
            409,
            'Regenerate the snapshot to verify the reconciled identifier.',
          )
        if (!Array.isArray(b.units) || !b.units.length)
          throw problem(
            400,
            'Select at least one participating unit before linking.',
          )
        await useCapture(
          q,
          c,
          actor,
          b.captureId,
          'Apply captured snapshot',
          b.units,
        )
        return
      }
      if (action === 'reconcileSourceIdentifier') {
        const { oldLevel, oldLocale, newLevel, newLocale, reason } = b
        if (
          ![oldLevel, newLevel].every((v) => checkedId(v, 2147483647n)) ||
          ![oldLocale, newLocale].every((v) =>
            checkedId(v, 9223372036854775807n),
          ) ||
          typeof reason !== 'string' ||
          !reason.trim() ||
          reason.length > 300
        )
          throw problem(
            400,
            'Enter the verified previous and new identifiers and the reason for reconciliation.',
          )
        await q(
          "SELECT service_code FROM organisation_service WHERE service_code='hierarchy' FOR UPDATE",
        )
        const source = c.capturedSource || (await organisationService(q)).mode
        const prefix = source === 'sample' ? 'review:' : 'sc:'
        const oldKey = prefix + oldLevel + ':' + oldLocale,
          newKey = prefix + newLevel + ':' + newLocale
        const [old] = await q(
          'SELECT unit_id FROM unit_crosswalk WHERE source_key=?',
          [oldKey],
        )
        if (!old)
          throw problem(400, 'The previous source identity was not found.')
        const [known] = await q(
          'SELECT unit_id FROM unit_crosswalk WHERE source_key=?',
          [newKey],
        )
        if (known)
          throw problem(
            409,
            'The new identifier already has an identity. Review its history before proceeding.',
          )
        await q('INSERT INTO unit_crosswalk(source_key,unit_id) VALUES (?,?)', [
          newKey,
          old.unit_id,
        ])
        const receiptId = await receipt(
          q,
          c,
          actor,
          'Reconcile source identifier',
          1,
          'Pending',
          oldKey + ' → ' + newKey + ' · ' + reason.trim(),
        )
        await q(
          'INSERT INTO snapshot_identity_review(import_id,source_key) VALUES (?,?)',
          [receiptId, newKey],
        )
        await q(
          'UPDATE assessment_cycle SET coverage_confirmed_at=NULL,lock_version=lock_version+1 WHERE AssessmentCycleID=?',
          [c.id],
        )
        return
      }
      const rows = await q(rowsSql, [c.id])
      if (action === 'saveCoverage') {
        if (!c.generation || !Array.isArray(b.units))
          throw problem(400, 'Generate a snapshot and select eligible units.')
        const eligible = new Set(
          rows
            .filter((r) => r.kind === c.level && r.active !== 0 && r.binding)
            .map((r) => r.unitId),
        )
        const ids = new Set(b.units)
        if ([...ids].some((id) => !eligible.has(id)))
          throw problem(400, 'Coverage includes an ineligible unit.')
        const changed = rows.filter(
          (r) => Boolean(r.selected) !== ids.has(r.unitId),
        )
        for (const include of [true, false]) {
          const values = changed
            .filter((r) => ids.has(r.unitId) === include)
            .map((r) => r.unitId)
          for (let i = 0; i < values.length; i += 500) {
            const part = values.slice(i, i + 500)
            await q(
              'UPDATE organisation_snapshot SET selected=? WHERE AssessmentCycleID=? AND unit_id IN (' +
                part.map(() => '?').join(',') +
                ')',
              [include, c.id, ...part],
            )
          }
        }
        const log = await receipt(
          q,
          c,
          actor,
          'Update coverage',
          ids.size,
          'Applied',
          ids.size + ' selected, ' + changed.length + ' changed.',
        )
        await insertRows(
          q,
          'snapshot_change',
          ['import_id', 'unit_id', 'attribute', 'before_value', 'after_value'],
          changed.map((r) => [
            log,
            r.unitId,
            'Coverage',
            r.selected,
            Number(ids.has(r.unitId)),
          ]),
        )
        await q(
          'UPDATE assessment_cycle SET coverage_confirmed_at=NULL,lock_version=lock_version+1 WHERE AssessmentCycleID=?',
          [c.id],
        )
        return
      }
      const r = await ready(q, c, rows)
      if (r.errors.length) throw problem(409, r.errors.join(' '))
      if (action === 'confirmCoverage') {
        await q(
          'UPDATE assessment_cycle SET coverage_confirmed_at=UTC_TIMESTAMP(6),lock_version=lock_version+1 WHERE AssessmentCycleID=?',
          [c.id],
        )
        await audit(
          q,
          c,
          actor,
          'Confirm assessment coverage',
          rows.filter((r) => r.selected).length + ' participating units.',
        )
        return
      }
      if (action !== 'openCycle')
        throw problem(400, 'Unknown snapshot operation.')
      if (!c.confirmed)
        throw problem(409, 'Confirm assessment coverage before opening.')
      const created = await q(
        `INSERT INTO assessment(cycle_id,unit_id,version_id,category_id,status)
        SELECT s.AssessmentCycleID,s.unit_id,b.version_id,s.category_id,'NOT_STARTED' FROM organisation_snapshot s
        JOIN cycle_framework b ON b.cycle_id=s.AssessmentCycleID AND b.category_id=s.category_id
        WHERE s.AssessmentCycleID=? AND s.selected=1 AND s.level_kind=?`,
        [c.id, c.level],
      )
      await q(
        "UPDATE assessment_cycle SET status='OPEN',lock_version=lock_version+1 WHERE AssessmentCycleID=?",
        [c.id],
      )
      await audit(
        q,
        c,
        actor,
        'Open assessment cycle',
        'Snapshot and coverage frozen.',
      )
      await audit(
        q,
        c,
        actor,
        'Generate assessments',
        created.affectedRows + ' assessments created.',
      )
    })
  }
  return transaction(
    async (q) => review(q, await cycleRow(q, code), b.compareCycleId),
    true,
  )
}
