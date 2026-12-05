import { randomUUID } from 'node:crypto'
import { connection } from './store.js'
import { cycleOpenSql } from './cycle-window.js'

export const formKey = (phone, cycleId) =>
  cycleId === 'initial' ? phone : phone + ':' + cycleId
export function covers(cycle, category) {
  return cycle.id === 'initial' || Object.hasOwn(cycle.bindings, category)
}
export async function listCycles() {
  const db = await connection()
  return (
    await db.query(`SELECT id,name,date_from::text AS "dateFrom",date_to::text AS "dateTo",
    opens_on::text AS "opensOn",closes_on::text AS "closesOn",status,revision,(${cycleOpenSql}) AS writable,
    COALESCE((SELECT jsonb_object_agg(b.framework_id,b.version) FROM sdf_cycle_frameworks b WHERE b.cycle_id=c.id),'{}') AS bindings
    FROM sdf_cycles c ORDER BY created_at DESC,id`)
  ).rows
}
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
  const db = await connection()
  return db.transaction(async (q) => {
    const old =
      value.id &&
      (
        await q(
          'SELECT status,revision,date_from::text AS start,date_to::text AS finish FROM sdf_cycles WHERE id=$1 FOR UPDATE',
          [id],
        )
      ).rows[0]
    if (value.id && !old) fail(404, 'Cycle was not found.')
    if (old && value.revision !== old.revision)
      fail(
        409,
        'The cycle was edited in another session. Refresh and try again.',
      )
    if (
      old &&
      old.status !== 'draft' &&
      (status === 'draft' || dateFrom !== old.start || dateTo !== old.finish)
    )
      fail(400, 'The reference period is fixed once a cycle has opened.')
    if (old && old.status !== 'draft' && !initial) {
      const existing = (
        await q(
          'SELECT framework_id,version FROM sdf_cycle_frameworks WHERE cycle_id=$1',
          [id],
        )
      ).rows
      if (
        existing.length !== Object.keys(bindings).length ||
        existing.some((r) => bindings[r.framework_id] !== r.version)
      )
        fail(400, 'The published versions are fixed once a cycle has opened.')
    }
    const params = [
      id,
      value.name.trim(),
      dateFrom,
      dateTo,
      opensOn || null,
      closesOn || null,
      status,
      actor,
    ]
    if (old)
      await q(
        'UPDATE sdf_cycles SET name=$2,date_from=$3,date_to=$4,opens_on=$5,closes_on=$6,status=$7,updated_by=$8,revision=revision+1 WHERE id=$1',
        params,
      )
    else
      await q(
        'INSERT INTO sdf_cycles(id,name,date_from,date_to,opens_on,closes_on,status,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        params,
      )
    if (!initial && (!old || old.status === 'draft')) {
      await q('DELETE FROM sdf_cycle_frameworks WHERE cycle_id=$1', [id])
      for (const [framework, version] of Object.entries(bindings)) {
        const inserted = await q(
          'INSERT INTO sdf_cycle_frameworks(cycle_id,framework_id,version) SELECT $1,framework_id,version FROM sdf_versions WHERE framework_id=$2 AND version=$3',
          [id, framework, version],
        )
        if (!inserted.changed)
          fail(400, 'Select an existing published framework version.')
      }
    }
    await q(
      'INSERT INTO sdf_cycle_audit(cycle_id,actor,action,detail) VALUES($1,$2,$3,$4)',
      [
        id,
        actor,
        old ? 'Updated assessment cycle' : 'Created assessment cycle',
        value.name.trim() + ' · ' + status + ' · ' + dateFrom + ' – ' + dateTo,
      ],
    )
    return { id }
  })
}

export async function cycleAudit(id) {
  const db = await connection()
  return (
    await db.query(
      'SELECT actor,action,detail,created_at FROM sdf_cycle_audit WHERE cycle_id=$1 ORDER BY id DESC',
      [id],
    )
  ).rows.map((e) => ({
    ...e,
    created_at: new Date(e.created_at).toISOString(),
  }))
}
