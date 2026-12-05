import { masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { validateCycleQuestions, object } from './cycle-questionnaire.js'
import { readCatalog } from './catalog-store.js'
import { query, transaction, json } from './database.js'
import { cycleOpenSql } from './cycle-window.js'

export const formKey = (phone, cycleId) =>
  cycleId === 'initial' ? phone : phone + ':' + cycleId
export const covers = (cycle, category) =>
  Object.hasOwn(cycle.bindings, category)
const questionnaireColumn =
  ",JSON_EXTRACT(policy,'$.questionnaire') AS questionnaire"
const cycleSelect = (
  extra = '',
) => `SELECT AssessmentCycleID, source_code AS id,name,reference_start AS dateFrom,reference_end AS dateTo,
  DATE(opens_at + INTERVAL 330 MINUTE) AS opensOn,
  DATE(closes_at + INTERVAL 330 MINUTE - INTERVAL 1 MICROSECOND) AS closesOn,
  LOWER(status) AS status,lock_version AS revision,(${cycleOpenSql}) AS writable${extra} FROM assessment_cycle`
async function readCycles(q, withQuestions = false) {
  const cycles = await q(
    (withQuestions ? cycleSelect(questionnaireColumn) : cycleSelect()) +
      ' ORDER BY AssessmentCycleID DESC',
  )
  const bindings =
    await q(`SELECT b.cycle_id,c.code,f.code AS source,v.version_no FROM cycle_framework b JOIN category c ON c.id=b.category_id
      JOIN framework f ON f.id=b.framework_id JOIN framework_version v ON v.id=b.version_id`)
  return cycles.map(({ AssessmentCycleID, ...c }) => ({
    ...c,
    ...(withQuestions && { questionnaire: json(c.questionnaire) || {} }),
    writable: Boolean(c.writable),
    bindingSources: Object.fromEntries(
      bindings
        .filter((b) => b.cycle_id === AssessmentCycleID)
        .map((b) => [b.code, b.source]),
    ),
    bindings: Object.fromEntries(
      bindings
        .filter((b) => b.cycle_id === AssessmentCycleID)
        .map((b) => [b.code, b.version_no]),
    ),
  }))
}
export const listCycles = (withQuestions = false) =>
  transaction((q) => readCycles(q, withQuestions), true)
function fail(status, msg) {
  throw Object.assign(Error(msg), { status })
}
function validDate(s) {
  if (typeof s !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s
}
export async function saveCycle(value, actor) {
  if (
    !value ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.trim().length > 160
  )
    fail(400, 'Enter a cycle name of up to 160 characters.')
  const { dateFrom, dateTo, opensOn, closesOn, status, bindings } = value
  if (!validDate(dateFrom) || !validDate(dateTo) || dateFrom > dateTo)
    fail(400, 'Check the reference period dates.')
  if (
    (opensOn && !validDate(opensOn)) ||
    (closesOn && !validDate(closesOn)) ||
    (opensOn && closesOn && opensOn > closesOn)
  )
    fail(400, 'Check the opening and closing dates.')
  if (!['draft', 'open', 'closed'].includes(status))
    fail(400, 'Choose a cycle status.')
  const initial = value.id === 'initial'
  if (
    !initial &&
    (!bindings ||
      typeof bindings !== 'object' ||
      Array.isArray(bindings) ||
      !Object.keys(bindings).length ||
      Object.values(bindings).some((v) => !Number.isSafeInteger(v) || v < 1))
  )
    fail(400, 'Choose at least one category and a published version.')
  const id = value.id || randomUUID()
  return transaction(async (q) => {
    const [old] = value.id
      ? await q(
          cycleSelect(questionnaireColumn) + ' WHERE source_code=? FOR UPDATE',
          [id],
        )
      : []
    if (value.id && !old) fail(404, 'Cycle was not found.')
    if (old && value.revision !== old.revision)
      fail(
        409,
        'The cycle was edited in another session. Refresh and try again.',
      )
    if (
      old &&
      old.status !== 'draft' &&
      (status === 'draft' || dateFrom !== old.dateFrom || dateTo !== old.dateTo)
    )
      fail(400, 'The reference period is fixed once a cycle has opened.')
    if (old && old.status !== 'draft' && !initial) {
      const existing = await q(
        `SELECT c.code,v.version_no FROM cycle_framework b JOIN category c ON c.id=b.category_id
        JOIN framework_version v ON v.id=b.version_id WHERE b.cycle_id=?`,
        [old.AssessmentCycleID],
      )
      if (
        existing.length !== Object.keys(bindings).length ||
        existing.some((r) => bindings[r.code] !== r.version_no)
      )
        fail(400, 'The published versions are fixed once a cycle has opened.')
    }
    const previous = json(old?.questionnaire) || {}
    const rules =
      value.questionnaire === undefined ? previous : value.questionnaire
    if (
      !object(rules) ||
      Object.keys(rules).some((code) => !Object.hasOwn(bindings || {}, code))
    )
      fail(400, 'Cycle questions must belong to an included category.')
    if (
      (initial || (old && old.status !== 'draft')) &&
      !isDeepStrictEqual(rules, previous)
    )
      fail(
        400,
        'Cycle questions and settings are fixed once the cycle has opened.',
      )
    const dates = [
      value.name.trim(),
      dateFrom,
      dateTo,
      opensOn || null,
      closesOn || null,
      status.toUpperCase(),
    ]
    const fields = `name=?,reference_start=?,reference_end=?,opens_at=DATE_SUB(CAST(? AS DATE),INTERVAL 330 MINUTE),
      closes_at=DATE_ADD(CAST(? AS DATE),INTERVAL 1110 MINUTE),status=?`
    let cycle = old?.AssessmentCycleID
    if (old)
      await q(
        'UPDATE assessment_cycle SET ' +
          fields +
          ",policy=JSON_SET(policy,'$.questionnaire',JSON_EXTRACT(?,'$')),lock_version=lock_version+1 WHERE AssessmentCycleID=?",
        [...dates, JSON.stringify(rules), cycle],
      )
    else
      cycle = (
        await q(
          'INSERT INTO assessment_cycle SET ' +
            fields +
            ",policy=?,source_code=?,timezone='Asia/Kolkata'",
          [...dates, JSON.stringify({ questionnaire: rules }), id],
        )
      ).insertId
    if (!initial && (!old || old.status === 'draft')) {
      const existing = old
        ? await q(
            'SELECT c.code,f.code AS source FROM cycle_framework b JOIN category c ON c.id=b.category_id JOIN framework f ON f.id=b.framework_id WHERE b.cycle_id=?',
            [cycle],
          )
        : []
      await q('DELETE FROM cycle_framework WHERE cycle_id=?', [cycle])
      for (const [code, v] of Object.entries(bindings)) {
        // Existing drafts can retain a legacy binding or switch to the master.
        const source = value.bindingSources?.[code] || masterFrameworkId
        if (
          source !== masterFrameworkId &&
          !existing.some((b) => b.code === code && b.source === source)
        )
          fail(400, 'Choose a published master version.')
        const [version] = await q(
          `SELECT v.*,c.id AS category_id FROM framework f JOIN framework_version v ON v.framework_id=f.id JOIN category c ON c.code=?
          WHERE f.code=? AND v.version_no=? AND v.status IN ('PUBLISHED','ARCHIVED')`,
          [code, source, v],
        )
        if (!version)
          fail(400, 'Select an existing published framework version.')
        if (Object.hasOwn(rules, code))
          validateCycleQuestions(
            await readCatalog(q, version),
            rules[code],
            status !== 'draft',
          )
        await q(
          'INSERT INTO cycle_framework (cycle_id,framework_id,category_id,version_id) VALUES (?,?,?,?)',
          [cycle, version.framework_id, version.category_id, version.id],
        )
      }
    }
    const action = old ? 'Updated assessment cycle' : 'Created assessment cycle'
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
      SELECT id,?,'CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        action,
        id,
        JSON.stringify({
          detail:
            value.name.trim() +
            ' · ' +
            status +
            ' · ' +
            dateFrom +
            ' – ' +
            dateTo,
        }),
        actor,
      ],
    )
    const cycles = await readCycles(q, true)
    const [auditEvent] = await q(
      cycleAuditSelect + ' ORDER BY e.id DESC LIMIT 1',
      [id],
    )
    return { id, cycles, auditEvent }
  })
}

const cycleAuditSelect = `SELECT u.external_subject AS actor,e.action_code AS action,
    JSON_UNQUOTE(JSON_EXTRACT(details,'$.detail')) AS detail,DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS created_at
    FROM audit_event e JOIN app_user u ON u.id=e.actor_id WHERE object_type='CYCLE' AND object_id=?`
export async function cycleAudit(id) {
  return query(cycleAuditSelect + ' ORDER BY e.id DESC', [id])
}
