import { json } from './database.js'
import { cycleOpenSql } from './cycle-window.js'
import { formKey } from './cycles.js'
import { entityCode, insertRows } from './catalog-store.js'

const formSql = `SELECT a.id,a.version_id,v.version_no,c.source_code,u.source_key,c.snapshot_generation,a.organisation_capture_id AS captureId,a.unit_id AS unitId
  FROM assessment a JOIN framework_version v ON v.id=a.version_id
  JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id JOIN stable_unit u ON u.id=a.unit_id`

// Monitoring and audit screens only need the latest revision metadata.
export async function formSummaries(q, cycleId) {
  const rows = await q(
    `SELECT a.id AS assessmentId,a.unit_id AS unitId,a.organisation_capture_id AS captureId,v.version_no,r.lock_version,r.status,r.portal_details,r.submitted_at
     FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
     JOIN stable_unit u ON u.id=a.unit_id JOIN framework_version v ON v.id=a.version_id
     JOIN assessment_revision r ON r.id=(SELECT latest.id FROM assessment_revision latest
       WHERE latest.assessment_id=a.id ORDER BY latest.revision_no DESC LIMIT 1)
     WHERE c.source_code=? ORDER BY u.source_key`,
    [cycleId],
  )
  return rows.map((row) => ({
    ...json(row.portal_details),
    captureId: row.captureId,
    unitId: row.unitId,
    assessmentId:row.assessmentId,
    revision: row.lock_version,
    version: row.version_no,
    has_submitted: row.status === 'FROZEN',
    submitted_at:
      row.submitted_at &&
      new Date(row.submitted_at.replace(' ', 'T') + 'Z').toISOString(),
  }))
}

export async function readForms(q, { id, cycleId, assessmentId, frozenOnly = false, revisionNo }) {
  const [phone, cycle = 'initial'] = id?.split(':') || []
  const where = assessmentId != null ? ' WHERE a.id=?' : id
    ? ' WHERE c.source_code=? AND ((c.snapshot_generation IS NULL AND u.source_key=?) OR (c.snapshot_generation IS NOT NULL AND EXISTS(SELECT 1 FROM convenor_organisation o WHERE o.phone=? AND o.unit_id=a.unit_id)))'
    : cycleId
      // A cycle's list leaves out units removed from its coverage.
      ? ` WHERE c.source_code=? AND (c.snapshot_generation IS NULL OR EXISTS(SELECT 1 FROM organisation_snapshot s
        WHERE s.AssessmentCycleID=a.cycle_id AND s.unit_id=a.unit_id AND s.selected=1))`
      : ''
  const forms = await q(
    formSql + where + ' ORDER BY u.source_key',
    assessmentId != null ? [assessmentId] : id ? [cycle, phone, phone] : cycleId ? [cycleId] : [],
  )
  const result = []
  for (const f of forms) {
    const revisions = await q(
      `SELECT r.id,r.lock_version,r.status,r.portal_details,r.submitted_at,s.payload AS source
      FROM assessment_revision r LEFT JOIN source_snapshot s ON s.revision_id=r.id
      WHERE r.assessment_id=? ${frozenOnly ? "AND r.status='FROZEN'" : ''} ${revisionNo != null ? 'AND r.revision_no=?' : ''} ORDER BY r.revision_no`,
      [f.id, ...(revisionNo != null ? [revisionNo] : [])],
    )
    const history = []
    for (const r of revisions) {
      // Only the question's id is needed from its definition; the whole definition would be
      // sent for every answer of every revision on each request.
      const values = await q(
        `SELECT JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')) AS questionId,m.code,r.value_json,r.state,r.provenance FROM response r
        JOIN master_entity m ON m.id=r.field_id JOIN version_definition d ON d.entity_id=m.id
        WHERE r.revision_id=? AND d.version_id=?`,
        [r.id, f.version_id],
      )
      const answers = {},
        edits = {}
      for (const v of values) {
        const key = v.questionId || v.code
        answers[key] = v.state==='UNKNOWN' ? {unknown:true} : v.state==='NOT_APPLICABLE' ? {notApplicable:true} : json(v.value_json)
        if (v.provenance) edits[key] = json(v.provenance)
      }
      const details = json(r.portal_details) || {}
      const record = {
        ...details,
        captureId: f.captureId,
        unitId: f.unitId,
        unit: { ...details.unit, ...(phone && { phone }) },
        id: formKey(phone || details.unit?.phone || f.source_key, f.source_code),
        cycleId: f.source_code,
        version: f.version_no,
        revision: r.lock_version,
        source: json(r.source),
        answers,
        edits,
        has_submitted: r.status === 'FROZEN',
        submitted_at:
          r.submitted_at &&
          new Date(r.submitted_at.replace(' ', 'T') + 'Z').toISOString(),
      }
      if (r === revisions.at(-1)) result.push({ ...record, history })
      else history.push(record)
    }
  }
  return result
}

// The field of each answered question in a version, by the question's id. A question's
// stored code is built from its id, so only the questions being saved are read, through the
// code index. A question found that way whose definition has another id, or a question not
// found, makes the whole version's questions be read, as before.
export async function questionFields(q, versionId, keys) {
  const ids = new Map()
  if (!keys.length) return ids
  const codes = keys.map((key) => entityCode(key, []))
  const rows = await q(
    `SELECT d.entity_id,m.code,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS id
    FROM master_entity m JOIN version_definition d ON d.entity_id=m.id AND d.version_id=?
    WHERE m.entity_type='QUESTION' AND m.code IN (${codes.map(() => '?').join(',')})`,
    [versionId, ...codes],
  )
  for (const row of rows) if (keys.includes(row.id)) ids.set(row.id, row.entity_id)
  if (keys.every((key) => ids.has(key))) return ids
  const fields = await q(
    `SELECT d.entity_id,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS code
    FROM version_definition d JOIN master_entity m ON m.id=d.entity_id WHERE d.version_id=? AND m.entity_type='QUESTION'`,
    [versionId],
  )
  return new Map(fields.map((f) => [f.code, f.entity_id]))
}

export async function saveForm(q, data, revision, replaceSource = false, assignedUnitId = null) {
  const {
    unit,
    cycleId = 'initial',
    version,
    source,
    answers,
    edits,
    has_submitted,
    submitted_at,
    id,
    revision: ignored,
    unitId: ignoredUnitId,
    captureId: ignoredCaptureId,
    history,
    ...details
  } = data
  const [cycle] = await q(
    'SELECT AssessmentCycleID AS id,snapshot_generation FROM assessment_cycle WHERE source_code=? AND ' +
      cycleOpenSql +
      ' LOCK IN SHARE MODE',
    [cycleId],
  )
  if (!cycle)
    throw Object.assign(
      Error('This assessment cycle is closed for submissions.'),
      { status: 409 },
    )
  const [identity] = await q(
    `SELECT u.id AS unitId, a.id AS userId,b.category_id AS categoryId,b.version_id AS versionId
    FROM stable_unit u JOIN app_user a ON a.external_subject=?
    JOIN category c ON c.code=? JOIN cycle_framework b ON b.category_id=c.id AND b.cycle_id=?
    JOIN framework_version v ON v.id=b.version_id AND v.version_no=?
    WHERE ${assignedUnitId != null ? 'u.id=? AND EXISTS(SELECT 1 FROM organisation_snapshot s WHERE s.unit_id=u.id AND s.AssessmentCycleID=b.cycle_id AND s.selected=1)' : cycle.snapshot_generation ? 'EXISTS(SELECT 1 FROM convenor_organisation o JOIN organisation_snapshot s ON s.unit_id=o.unit_id AND s.AssessmentCycleID=b.cycle_id AND s.selected=1 WHERE o.phone=a.external_subject AND o.unit_id=u.id)' : 'u.source_key=a.external_subject'}`,
    [unit.phone, unit.category, cycle.id, version, ...(assignedUnitId != null ? [assignedUnitId] : [])],
  )
  if (!identity)
    throw Object.assign(
      Error('The unit needs a framework version bound to this cycle.'),
      { status: 409 },
    )
  const { unitId, userId, categoryId, versionId } = identity
  let assessment, current
  if (revision == null) {
    const [snapshot] = await q(
      'SELECT selected,category_id FROM organisation_snapshot WHERE AssessmentCycleID=? AND unit_id=? LOCK IN SHARE MODE',
      [cycle.id, unitId],
    )
    if (!snapshot?.selected || snapshot.category_id !== categoryId)
      throw Object.assign(
        Error(
          'This unit needs a selected snapshot entry for the assessment cycle.',
        ),
        { status: 409 },
      )
    if (cycle.snapshot_generation) {
      const [reserved] = await q(
        'SELECT id,status FROM assessment WHERE cycle_id=? AND unit_id=? FOR UPDATE',
        [cycle.id, unitId],
      )
      if (reserved?.status !== 'NOT_STARTED') return false
      assessment = reserved.id
    } else
      assessment = (
        await q(
          `INSERT INTO assessment(cycle_id,unit_id,version_id,category_id,status) VALUES (?,?,?,?,'IN_PROGRESS')`,
          [cycle.id, unitId, versionId, categoryId],
        )
      ).insertId
  } else {
    const [row] = await q(
      'SELECT id FROM assessment WHERE cycle_id=? AND unit_id=? FOR UPDATE',
      [cycle.id, unitId],
    )
    if (!row) return false
    assessment = row.id
    ;[current] = await q(
      'SELECT * FROM assessment_revision WHERE assessment_id=? ORDER BY revision_no DESC LIMIT 1 FOR UPDATE',
      [assessment],
    )
    if (current?.lock_version !== revision) return false
  }
  const reopened = current?.status === 'FROZEN' && !has_submitted
  if (current?.status === 'FROZEN' && !reopened) return false
  const nextRevision = revision == null ? 0 : revision + 1
  const stamp = submitted_at
    ? new Date(submitted_at).toISOString().slice(0, 23).replace('T', ' ')
    : null
  const status = has_submitted ? 'FROZEN' : 'DRAFT'
  const meta = JSON.stringify({ ...details, unit })
  let revisionId = current?.id
  if (!current || reopened) {
    const actor = reopened ? details.audit.at(-1)?.actor : unit.phone
    const res = await q(
      `INSERT INTO assessment_revision(assessment_id,revision_no,lock_version,status,created_by,submitted_at,reason,portal_details)
      SELECT ?,?,?,?,id,?,?,? FROM app_user WHERE external_subject=?`,
      [
        assessment,
        (current?.revision_no || 0) + 1,
        nextRevision,
        status,
        stamp,
        reopened ? details.audit.at(-1)?.detail : null,
        meta,
        actor,
      ],
    )
    if (!res.affectedRows) throw Error('Missing assessment actor')
    revisionId = res.insertId
    await q(
      `INSERT INTO source_snapshot(revision_id,contract_version,retrieved_at,status,payload,reference_start,reference_end)
      VALUES (?,?,?,?,?,?,?)`,
      [
        revisionId,
        source.schema,
        new Date(source.retrievedAt),
        source.status,
        JSON.stringify(source),
        source.period?.from || null,
        source.period?.to || null,
      ],
    )
  } else {
    await q(
      'UPDATE assessment_revision SET lock_version=?,status=?,submitted_at=?,portal_details=? WHERE id=?',
      [nextRevision, status, stamp, meta, revisionId],
    )
    if (replaceSource)
      await q(
        'UPDATE source_snapshot SET contract_version=?,retrieved_at=?,status=?,payload=?,reference_start=?,reference_end=? WHERE revision_id=?',
        [
          source.schema,
          new Date(source.retrievedAt),
          source.status,
          JSON.stringify(source),
          source.period.from,
          source.period.to,
          revisionId,
        ],
      )
    await q('DELETE FROM response WHERE revision_id=?', [revisionId])
  }
  const ids = await questionFields(q, versionId, Object.keys(answers))
  await insertRows(
    q,
    'response',
    ['revision_id', 'field_id', 'state', 'value_json', 'provenance'],
    Object.entries(answers).map(([key, value]) => {
      if (!ids.has(key)) throw Error('Missing versioned response field')
      const state =
        value == null
          ? 'UNANSWERED'
          : value?.unknown
            ? 'UNKNOWN'
            : value?.notApplicable
              ? 'NOT_APPLICABLE'
              : 'KNOWN'
      return [
        revisionId,
        ids.get(key),
        state,
        JSON.stringify(value),
        edits[key] ? JSON.stringify(edits[key]) : null,
      ]
    }),
  )
  await q('UPDATE assessment SET status=? WHERE id=?', [
    has_submitted ? 'SUBMITTED' : reopened ? 'REOPENED' : 'IN_PROGRESS',
    assessment,
  ])
  return true
}
