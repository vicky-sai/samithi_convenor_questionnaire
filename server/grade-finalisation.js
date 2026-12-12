// Pillar and overall grades are Draft until finalised, a whole level of a cycle at a time,
// pillar grades first. Finalising releases them: Sai viewers see final grades only, where
// Settings show grades at all, while admins also see drafts. Runs and rule changes stay
// allowed: a finalisation holds only while the level's runs are the ones it finalised, so a
// rerun or a superseded run puts the level back to Draft. Reopening needs a reason, and
// reopening pillar grades reopens overall grades too.
import { transaction } from './database.js'
import { cycleActiveSql } from './cycle-window.js'
import { cycleProgress } from './cycle-progress.js'
import { gradeEngines } from './gradation-store.js'

const fail = (status, message, extra = {}) => {
  throw Object.assign(new Error(message), { status, ...extra })
}
const keys = { PILLAR: 'pillar', OVERALL: 'overall' }
const names = { PILLAR: 'pillar grades', OVERALL: 'overall grades' }
const slots = (list) => list.map(() => '?').join(',')
const token = (stamp) => stamp.count + '.' + stamp.last
// Stored as UTC, read back as 'YYYY-MM-DD HH:MM:SS.ffffff'.
const instant = (value) => value.replace(' ', 'T').slice(0, 19) + 'Z'

// The runs of each gradation level of the cycles: how many, and the newest.
async function runStamps(q, cycleIds) {
  const rows = await q(
    `SELECT a.cycle_id,e.engine_version AS engine,COUNT(*) AS n,MAX(e.id) AS last FROM evaluation_run e
    JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
    WHERE a.cycle_id IN (${slots(cycleIds)}) AND e.engine_version IN (?,?) GROUP BY a.cycle_id,e.engine_version`,
    [...cycleIds, gradeEngines.PILLAR, gradeEngines.OVERALL],
  )
  const stamp = (id, level) => {
    const row = rows.find((r) => r.cycle_id === id && r.engine === gradeEngines[level])
    return { count: Number(row?.n ?? 0), last: Number(row?.last ?? 0) }
  }
  return new Map(cycleIds.map((id) => [id, { PILLAR: stamp(id, 'PILLAR'), OVERALL: stamp(id, 'OVERALL') }]))
}

async function finalisations(q, cycleIds) {
  try {
    return await q(
      `SELECT cycle_id,level,run_count,last_run_id,finalised_at FROM grade_finalisation WHERE cycle_id IN (${slots(cycleIds)})`,
      cycleIds,
    )
  } catch (error) {
    // Until migration 028 is applied, every grade is a draft.
    if (error?.code === 'ER_NO_SUCH_TABLE') return []
    throw error
  }
}

// Each cycle's pillar and overall grades: a token for their current runs, and when they were
// finalised while that finalisation still holds. Overall grades are final only while pillar
// grades are.
export async function gradeFinality(q, cycleIds) {
  const result = new Map()
  if (!cycleIds.length) return result
  const stamps = await runStamps(q, cycleIds)
  const rows = await finalisations(q, cycleIds)
  for (const id of cycleIds) {
    const stamp = stamps.get(id)
    const holds = (level) => {
      const row = rows.find((r) => r.cycle_id === id && r.level === level)
      const s = stamp[level]
      return row && s.count > 0 && Number(row.run_count) === s.count && Number(row.last_run_id) === s.last ? row : null
    }
    const pillar = holds('PILLAR')
    const overall = pillar && holds('OVERALL')
    result.set(id, {
      pillar: { token: token(stamp.PILLAR), finalisedAt: pillar ? instant(pillar.finalised_at) : null },
      overall: { token: token(stamp.OVERALL), finalisedAt: overall ? instant(overall.finalised_at) : null },
    })
  }
  return result
}

// Which levels' grades are final for a submitted revision's cycle.
export async function finalLevels(q, revision) {
  const [row] = await q('SELECT a.cycle_id FROM assessment_revision r JOIN assessment a ON a.id=r.assessment_id WHERE r.id=?', [revision])
  const state = row && (await gradeFinality(q, [row.cycle_id])).get(row.cycle_id)
  return { Pillar: Boolean(state?.pillar.finalisedAt), Overall: Boolean(state?.overall.finalisedAt) }
}

async function lockCycle(q, cycleCode, doing) {
  const [c] = await q(
    `SELECT c.AssessmentCycleID AS id,${cycleActiveSql('c.')} AS active FROM assessment_cycle c WHERE c.source_code=? FOR UPDATE`,
    [cycleCode],
  )
  if (!c) fail(404, 'Assessment cycle was not found.')
  if (!c.active) fail(409, `This assessment cycle is deactivated. Reactivate it before ${doing}.`)
  return c
}
const audit = (q, action, cycleCode, detail, actor) =>
  q(
    `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
    SELECT id,?,'CYCLE',?,? FROM app_user WHERE external_subject=?`,
    [action, cycleCode, detail.slice(0, 512), actor],
  )

// Finalise a level's grades once every submitted revision it applies to is graded. seen is
// the token the admin reviewed, so grades that changed since are not finalised unseen.
export function finaliseGrades(cycleCode, level, seen, actor) {
  if (!Object.hasOwn(keys, level)) fail(400, 'Choose pillar or overall grades.')
  if (typeof seen !== 'string') fail(400, 'Reload the cycle and try again.')
  return transaction(async (q) => {
    const c = await lockCycle(q, cycleCode, 'finalising grades')
    const p = (await cycleProgress(q, [c.id])).get(c.id)?.[keys[level]]
    if (!p?.total) fail(409, `There are no ${names[level]} to finalise.`)
    if (p.done < p.total)
      fail(409, `Finish ${keys[level]} gradation first: ${p.total - p.done} of ${p.total} submitted ${p.total === 1 ? 'revision' : 'revisions'} still ${p.total - p.done === 1 ? 'needs' : 'need'} grading.`)
    const state = (await gradeFinality(q, [c.id])).get(c.id)
    if (level === 'OVERALL' && !state.pillar.finalisedAt) fail(409, 'Finalise the pillar grades first.')
    const now = state[keys[level]]
    if (now.token !== seen) fail(409, 'The grades changed after this page loaded. Review them, then finalise again.', { stale: true })
    if (now.finalisedAt) return { level, finalisedAt: now.finalisedAt, count: p.done }
    const [count, last] = seen.split('.').map(Number)
    await q(
      `INSERT INTO grade_finalisation(cycle_id,level,run_count,last_run_id,finalised_by,finalised_at)
      VALUES (?,?,?,?,(SELECT id FROM app_user WHERE external_subject=?),UTC_TIMESTAMP(6))
      ON DUPLICATE KEY UPDATE run_count=VALUES(run_count),last_run_id=VALUES(last_run_id),
      finalised_by=VALUES(finalised_by),finalised_at=VALUES(finalised_at)`,
      [c.id, level, count, last, actor],
    )
    await audit(q, 'Finalised ' + names[level], cycleCode, p.done + ' submitted revisions', actor)
    const [{ at }] = await q('SELECT finalised_at AS at FROM grade_finalisation WHERE cycle_id=? AND level=?', [c.id, level])
    return { level, finalisedAt: instant(at), count: p.done }
  })
}

// Put final grades back to Draft, with the reason recorded in the cycle's history.
export function reopenGrades(cycleCode, level, reason, actor) {
  if (!Object.hasOwn(keys, level)) fail(400, 'Choose pillar or overall grades.')
  const why = typeof reason === 'string' ? reason.trim() : ''
  if (!why || why.length > 500) fail(400, 'Give a reason of up to 500 characters.')
  return transaction(async (q) => {
    const c = await lockCycle(q, cycleCode, 'reopening grades')
    const state = (await gradeFinality(q, [c.id])).get(c.id)
    if (!state[keys[level]].finalisedAt) fail(409, `The ${names[level]} are not final.`, { stale: true })
    const reopened = level === 'PILLAR' ? ['PILLAR', 'OVERALL'] : ['OVERALL']
    await q(`DELETE FROM grade_finalisation WHERE cycle_id=? AND level IN (${slots(reopened)})`, [c.id, ...reopened])
    const withOverall = level === 'PILLAR' && state.overall.finalisedAt
    await audit(q, 'Reopened ' + names[level] + (withOverall ? ' and overall grades' : ''), cycleCode, why, actor)
    return { reopened: withOverall ? reopened : [level] }
  })
}
