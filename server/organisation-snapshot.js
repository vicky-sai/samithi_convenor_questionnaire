import { sampleOrganisation, reviewConvenors } from './organisation-sample.js'
import { connect, query, transaction, json } from './database.js'
import { insertRows, readCatalog } from './catalog-store.js'
import { validateCycleQuestions } from './cycle-questionnaire.js'
import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import {
  checkedId,
  levels,
  normaliseOrganisation,
  retrieveOrganisation,
  servicePath,
  problem,
} from './organisation-source.js'

const cycleSql = `SELECT AssessmentCycleID AS id,source_code AS code,name,status,reference_start,reference_end,
  snapshot_generation AS generation,coverage_confirmed_at AS confirmed,lock_version AS revision,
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
  return r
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
      const sample = mode === 'sample'
      const { rows, captured } = normaliseOrganisation(
        sample
          ? sampleOrganisation()
          : await retrieveOrganisation(service.path),
      )
      if (sample)
        for (const row of rows)
          row.key = 'review:' + row.level + ':' + row.locale
      await transaction(async (q) => {
        const lockedCycle = await cycleRow(q, code, true)
        draft(lockedCycle)
        current(lockedCycle, c.revision)
        const latestService = await organisationService(q, true)
        if (
          (lockedCycle.capturedSource || latestService.mode) !== mode ||
          (!sample && latestService.path !== service.path)
        )
          throw problem(
            409,
            'Endpoint changed during retrieval. Generate again.',
          )
        const pending = await q(
          `SELECT r.source_key FROM snapshot_identity_review r JOIN snapshot_import i ON i.id=r.import_id
          WHERE i.cycle_id=? AND r.verified_in IS NULL`,
          [c.id],
        )
        const supplied = new Set(rows.map((r) => r.key))
        if (pending.some((r) => !supplied.has(r.source_key)))
          throw problem(
            422,
            'Sai Connect has not supplied a reconciled source identifier. Verify the new identifier and retry.',
          )
        const reconciled = await identityMap(q, rows, sample)
        const before = await q(rowsSql, [c.id])
        const selected = new Set(
          before.filter((r) => r.selected).map((r) => r.unitId),
        )
        const categories = new Map(
          (await q('SELECT id,code FROM category')).map((r) => [r.code, r.id]),
        )
        const bindings = new Set(
          (
            await q(
              'SELECT category_id FROM cycle_framework WHERE cycle_id=?',
              [c.id],
            )
          ).map((r) => r.category_id),
        )
        if (before.some((r) => !r.kind))
          throw problem(
            409,
            'The draft has legacy snapshot rows. Reconcile them before importing.',
          )
        for (const kind of [...levels].reverse())
          await q(
            'DELETE FROM organisation_snapshot WHERE AssessmentCycleID=? AND level_kind=?',
            [c.id, kind],
          )
        for (const kind of levels) {
          const values = rows
            .filter((r) => r.kind === kind)
            .map((r) => {
              const category = categories.get(r.category) || null
              if (kind === 'unit' && !category)
                throw problem(422, 'Missing SDF category mapping for ' + r.key)
              return [
                c.id,
                r.level,
                r.locale,
                r.parentLevel,
                r.parentLocale,
                r.unitId,
                r.name,
                category,
                selected.has(r.unitId) &&
                  bindings.has(category) &&
                  r.active !== false,
                captured,
                kind,
                r.active,
                r.established,
              ]
            })
          await insertRows(
            q,
            'organisation_snapshot',
            [
              'AssessmentCycleID',
              'AdminLevelID',
              'LocaleID',
              'ParentAdminLevelID',
              'ParentLocaleID',
              'unit_id',
              'name',
              'category_id',
              'selected',
              'captured_at',
              'level_kind',
              'operational',
              'established_on',
            ],
            values,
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
          (sample ? 'Sample hierarchy · ' : '') +
            rows.length +
            ' records, ' +
            changes.length +
            ' changes.',
          mode,
        )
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
        if (pending.length)
          await q(
            `UPDATE snapshot_identity_review r JOIN snapshot_import i ON i.id=r.import_id SET r.verified_in=?
          WHERE i.cycle_id=? AND r.verified_in IS NULL`,
            [gen, c.id],
          )
        await audit(
          q,
          c,
          actor,
          'Reconcile organisation identities',
          reconciled + ' new source mappings.',
        )
      })
    } catch (error) {
      const message = error.status
        ? error.message
        : 'Snapshot import failed. The database transaction was rolled back.'
      await transaction(async (q) => {
        const latest = await cycleRow(q, code, true)
        await receipt(
          q,
          c,
          actor,
          operation,
          0,
          latest.revision === c.revision && latest.status === 'DRAFT'
            ? 'Failed'
            : 'Superseded',
          message,
          mode,
        )
      })
      throw problem(error.status || 500, message)
    }
  } finally {
    await connection.end()
  }
}

async function ready(q, c, rows) {
  const errors = [],
    warnings = [],
    selected = rows.filter((r) => r.selected)
  if (!c.generation) errors.push('Generate an organisational snapshot.')
  if (!selected.length) errors.push('Select at least one participating unit.')
  if (selected.some((r) => r.kind !== 'unit' || r.active === 0 || !r.binding))
    errors.push(
      'Every selected unit needs an eligible category and published framework binding.',
    )
  const [last] = await q(
    "SELECT outcome,explanation FROM snapshot_import WHERE cycle_id=? AND operation IN ('Generate snapshot','Regenerate snapshot','Reconcile source identifier') AND outcome<>'Superseded' ORDER BY id DESC LIMIT 1",
    [c.id],
  )
  if (last?.outcome === 'Pending')
    errors.push('Regenerate the snapshot to verify the reconciled identifier.')
  if (last?.outcome === 'Failed') errors.push(last.explanation)
  const unknown = rows.filter((r) => r.active === null).length
  if (unknown)
    warnings.push(
      unknown + ' organisations have no reported operational status.',
    )
  if (c.status === 'DRAFT' && c.generation) {
    const [clash] = await q(
      "SELECT name FROM assessment_cycle WHERE AssessmentCycleID<>? AND status IN ('OPEN','CLOSED','ARCHIVED') AND reference_start<=? AND reference_end>=? LIMIT 1",
      [c.id, c.reference_end, c.reference_start],
    )
    if (clash) errors.push('The reporting period overlaps ' + clash.name + '.')
    const [expired] = await q(
      'SELECT 1 FROM assessment_cycle WHERE AssessmentCycleID=? AND closes_at<=UTC_TIMESTAMP(6)',
      [c.id],
    )
    if (expired) errors.push('The submission period has ended.')
    const [policy] = await q(
      'SELECT policy FROM assessment_cycle WHERE AssessmentCycleID=?',
      [c.id],
    )
    const rules = json(policy.policy)?.questionnaire || {}
    for (const v of await q(
      'SELECT v.*,cat.code FROM cycle_framework b JOIN category cat ON cat.id=b.category_id JOIN framework_version v ON v.id=b.version_id WHERE b.cycle_id=?',
      [c.id],
    )) {
      if (!['PUBLISHED', 'ARCHIVED'].includes(v.status))
        errors.push('Select a published framework version.')
      if (rules[v.code]) {
        const catalog = await readCatalog(q, v)
        try {
          validateCycleQuestions(catalog, rules[v.code], true)
        } catch (e) {
          if (e.status !== 400) throw e
          errors.push(e.message)
        }
      }
    }
  }
  return { errors, warnings, confirmed: Boolean(c.confirmed) }
}

async function review(q, c, compareCode) {
  const rows = await q(rowsSql, [c.id])
  const [previous] = compareCode
    ? [await cycleRow(q, compareCode)]
    : await q(
        `SELECT AssessmentCycleID AS id,name FROM assessment_cycle
    WHERE reference_start<? AND snapshot_generation IS NOT NULL ORDER BY reference_start DESC,AssessmentCycleID DESC LIMIT 1`,
        [c.reference_start],
      )
  const history = await q(
    `SELECT i.id,i.created_at AS at,i.operation,i.outcome,i.explanation,u.external_subject AS actor FROM snapshot_import i
    JOIN app_user u ON u.id=i.created_by WHERE i.cycle_id=? AND i.operation IS NOT NULL ORDER BY i.id DESC`,
    [c.id],
  )
  const changes =
    c.generation &&
    history.some(
      (h) => h.id === c.generation && h.operation === 'Regenerate snapshot',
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
    endpoint: service.path,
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
export const snapshotActions = [
  'organisationSnapshot',
  'generateSnapshot',
  'regenerateSnapshot',
  'saveOrganisationEndpoint',
  'saveCoverage',
  'confirmCoverage',
  'validateSnapshot',
  'openCycle',
  'reconcileSourceIdentifier',
]
export async function snapshotAction(b, actor) {
  const { action, cycleId: code } = b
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
      draft(c)
      current(c, b.revision)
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
      if (action === 'saveOrganisationEndpoint') {
        await q(
          "INSERT INTO organisation_service(service_code,endpoint_path) VALUES ('hierarchy',?) ON DUPLICATE KEY UPDATE endpoint_path=VALUES(endpoint_path)",
          [servicePath(b.path)],
        )
        await audit(
          q,
          c,
          actor,
          'Updated organisation service',
          'Updated the Sai Connect hierarchy path.',
        )
        return
      }
      const rows = await q(rowsSql, [c.id])
      if (action === 'saveCoverage') {
        if (!c.generation || !Array.isArray(b.units))
          throw problem(400, 'Generate a snapshot and select eligible units.')
        const eligible = new Set(
          rows
            .filter((r) => r.kind === 'unit' && r.active !== 0 && r.binding)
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
        WHERE s.AssessmentCycleID=? AND s.selected=1 AND s.level_kind='unit'`,
        [c.id],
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
