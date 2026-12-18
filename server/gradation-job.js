// Manual pillar and overall gradation runs. Each level has its own run per submitted
// revision: pillar gradation uses the revision's authoritative question outcomes, and
// overall gradation its authoritative pillar grades. Runs store what they evaluated.
import { createHash } from 'node:crypto'
import { query, transaction } from './database.js'
import { cycleActiveSql } from './cycle-window.js'
import { isolated, setAside } from './job-isolation.js'
import { cycleBindings, cycleCatalog, effectiveGradeConfig } from './gradation-admin.js'
import { entityIds, gradeEngines, pillarTypes } from './gradation-store.js'
import { cycleProgress, prerequisiteIssue } from './cycle-progress.js'
import {
  configIssues,
  criteriaText,
  gradationScope,
  gradeOverall,
  gradePillar,
  levels,
  overallContext,
  pillarContext,
  pillarValue,
} from '../src/data/gradation.js'

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status })
}
const sourceEngines = { PILLAR: 'question-assessment-v1', OVERALL: gradeEngines.PILLAR }
const names = { PILLAR: 'pillar gradation', OVERALL: 'overall gradation' }
const closed = "(c.status IN ('CLOSED','ARCHIVED') OR (c.status='OPEN' AND c.closes_at<=UTC_TIMESTAMP(6)))"
const covered = `(c.snapshot_generation IS NULL OR EXISTS(SELECT 1 FROM organisation_snapshot cov
    WHERE cov.AssessmentCycleID=a.cycle_id AND cov.unit_id=a.unit_id AND cov.selected=1))`
const cycleJobs = `FROM evaluation_job j JOIN evaluation_run e ON e.id=j.run_id JOIN assessment_revision r ON r.id=e.revision_id
  JOIN assessment a ON a.id=r.assessment_id WHERE a.cycle_id=? AND e.engine_version=?`
const hash = (text) => createHash('sha256').update(text).digest('hex')
const slots = (list) => list.map(() => '?').join(',')

// Queue the latest frozen revision of every covered unit whose source run is complete and
// authoritative, for the categories with usable rules for this level.
async function enqueue(cycleCode, level, actor, retry) {
  return transaction(async (q) => {
    const [c] = await q(
      `SELECT c.AssessmentCycleID AS id,JSON_EXTRACT(c.policy,'$.questionnaire') AS questionnaire,
      ${closed} AS ready,${cycleActiveSql('c.')} AS active FROM assessment_cycle c WHERE c.source_code=? FOR UPDATE`,
      [cycleCode],
    )
    if (!c) fail(404, 'Assessment cycle was not found.')
    if (!c.active) fail(409, `This assessment cycle is deactivated. Reactivate it before running ${names[level]}.`)
    if (!c.ready) fail(409, 'Gradation is available after the submission window closes.')
    // Levels run in order: pillar gradation once question assessment is complete, overall
    // gradation once pillar gradation is. Set-aside submissions must be retried first.
    const blocked = prerequisiteIssue((await cycleProgress(q, [c.id])).get(c.id), level)
    if (blocked) fail(409, blocked)
    const ready = [],
      unconfigured = [],
      problems = []
    for (const binding of await cycleBindings(q, c.id)) {
      const { config } = await effectiveGradeConfig(q, c, binding)
      if (!config?.sets.some((s) => s.level === level)) {
        unconfigured.push(binding.name)
        continue
      }
      const [first] = configIssues(config, await cycleCatalog(q, c, binding), false).errors
      if (first) problems.push(`${binding.name} · ${first}`)
      else ready.push(binding.category_id)
    }
    if (problems.length) fail(409, 'Fix the gradation rules before running: ' + problems.join('; '))
    const engine = gradeEngines[level]
    if (retry)
      await q(
        `UPDATE evaluation_job j JOIN evaluation_run e ON e.id=j.run_id JOIN assessment_revision r ON r.id=e.revision_id
        JOIN assessment a ON a.id=r.assessment_id SET j.status='QUEUED',e.status='QUEUED',e.reason='Manual gradation · retry'
        WHERE a.cycle_id=? AND e.engine_version=? AND j.status='ERROR'`,
        [c.id, engine],
      )
    const queued = ready.length
      ? await q(
          `INSERT INTO evaluation_run(revision_id,version_id,engine_version,status,reason,source_run_id)
          SELECT r.id,a.version_id,?,'QUEUED','Manual gradation',s.id
          FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
          JOIN assessment_revision r ON r.assessment_id=a.id AND r.revision_no=(SELECT MAX(n.revision_no) FROM assessment_revision n WHERE n.assessment_id=a.id)
          JOIN evaluation_run s ON s.revision_id=r.id AND s.engine_version=? AND s.authoritative=1 AND s.status='COMPLETE'
          WHERE ${closed} AND ${covered} AND r.status='FROZEN' AND a.cycle_id=? AND a.category_id IN (${slots(ready)})
          AND NOT EXISTS(SELECT 1 FROM evaluation_run e WHERE e.revision_id=r.id AND e.engine_version=?)`,
          [engine, sourceEngines[level], c.id, ...ready, engine],
        )
      : { affectedRows: 0 }
    if (queued.affectedRows) {
      await q(
        `INSERT INTO evaluation_job(run_id,status,available_at)
        SELECT e.id,'QUEUED',UTC_TIMESTAMP(6) FROM evaluation_run e
        JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
        WHERE a.cycle_id=? AND e.engine_version=? AND e.status='QUEUED'
        AND NOT EXISTS(SELECT 1 FROM evaluation_job j WHERE j.run_id=e.id)`,
        [c.id, engine],
      )
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
        SELECT id,?,'CYCLE',?,? FROM app_user WHERE external_subject=?`,
        ['Queued ' + names[level], cycleCode, queued.affectedRows + ' submitted revisions', actor],
      )
    }
    return { cycle: c, unconfigured }
  })
}

// Indicator outcomes of a question assessment run, by question code. Results that could
// not be assessed are unknown.
async function questionOutcomes(q, run, version) {
  const rows = await q(
    `SELECT COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS code,s.outcome,s.processing_status
    FROM question_assessment_result s JOIN master_entity m ON m.id=s.question_id
    LEFT JOIN version_definition d ON d.entity_id=m.id AND d.version_id=? WHERE s.run_id=?`,
    [version, run],
  )
  return new Map(rows.map((r) => [r.code, r.processing_status === 'ASSESSED' ? r.outcome : null]))
}
async function completedSource(q, run, engine) {
  const [source] = await q('SELECT status,engine_version FROM evaluation_run WHERE id=?', [run])
  if (source?.status !== 'COMPLETE' || source.engine_version !== engine)
    throw new Error('The results this run uses are no longer complete and current.')
}

const decimal = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null)
async function storeOutcome(q, run, pillarId, r) {
  for (const t of r.traces) {
    const { insertId } = await q(
      'INSERT INTO grade_trace(run_id,pillar_id,grade,priority_no,truth_value) VALUES (?,?,?,?,?)',
      [run, pillarId, t.grade, t.priority, t.truth],
    )
    for (const c of t.conditions)
      await q(
        `INSERT INTO grade_condition_trace(trace_id,position_no,condition_key,summary,observed,observed_low,observed_high,truth_value)
        VALUES (?,?,?,?,?,?,?,?)`,
        [insertId, c.position, c.key, c.summary.slice(0, 500), c.observed?.slice(0, 120) ?? null, decimal(c.low), decimal(c.high), c.truth],
      )
  }
  for (const f of r.findings)
    await q('INSERT INTO grade_finding(run_id,pillar_id,finding_text,recommendation,responsibility) VALUES (?,?,?,?,?)', [
      run, pillarId, f.finding, f.recommendation, f.responsibility,
    ])
}
async function finish(q, job) {
  await q("UPDATE evaluation_job SET status='COMPLETE',attempts=attempts+1 WHERE id=?", [job.id])
  await q("UPDATE evaluation_run SET status='COMPLETE',authoritative=1 WHERE id=?", [job.run_id])
}

// What a job grades with: the cycle category's rules and its effective questions.
async function jobContext(q, job) {
  const cycle = { id: job.cycle_id, questionnaire: job.questionnaire }
  const binding = { category_id: job.category_id, code: job.category, version_id: job.version_id }
  const { config } = await effectiveGradeConfig(q, cycle, binding)
  if (!config) throw new Error('No gradation rules are configured for this category.')
  const scope = gradationScope(await cycleCatalog(q, cycle, binding), config.pillars)
  const pillars = await entityIds(q, job.version_id, pillarTypes, scope.pillars.map((p) => p.id))
  const questions = await entityIds(q, job.version_id, 'QUESTION', scope.indicators.map((i) => i.id))
  return { config, scope, pillars, questions }
}

async function gradePillars(q, job) {
  await completedSource(q, job.source_run_id, sourceEngines.PILLAR)
  const { config, scope, pillars, questions } = await jobContext(q, job)
  const outcomes = await questionOutcomes(q, job.source_run_id, job.version_id)
  let position = 0
  for (const p of scope.pillars) {
    // A unit profile section that is not graded leaves no result, as before it could be graded.
    if (p.kind === 'profile' && !p.graded) continue
    const r = gradePillar(config, scope, p.id, outcomes)
    const used = r.status !== 'NOT_GRADED'
    const pillarId = pillars.get(p.id)
    await q(
      `INSERT INTO pillar_grade_result(run_id,pillar_id,rule_set_id,grade,status,reason,included_in_overall,criteria_hash)
      VALUES (?,?,?,?,?,?,?,?)`,
      [job.run_id, pillarId, used ? r.set?.id ?? null : null, r.grade, r.status, r.reason,
        p.graded && p.includeInOverall, hash(criteriaText(used ? r.set : null, scope, p.id))],
    )
    if (!used) continue
    for (const i of pillarContext(scope, p.id, outcomes).items)
      await q(
        `INSERT INTO grade_input(run_id,position_no,pillar_id,input_kind,entity_id,value_code,classification_code,critical,direct)
        VALUES (?,?,?,'INDICATOR',?,?,?,?,?)`,
        [job.run_id, position++, pillarId, questions.get(i.id), i.value, i.classification, i.critical, i.direct],
      )
    await storeOutcome(q, job.run_id, pillarId, r)
  }
  await finish(q, job)
}

async function gradeTheOverall(q, job) {
  await completedSource(q, job.source_run_id, sourceEngines.OVERALL)
  const [pillarRun] = await q('SELECT source_run_id FROM evaluation_run WHERE id=?', [job.source_run_id])
  await completedSource(q, pillarRun.source_run_id, sourceEngines.PILLAR)
  const { config, scope, pillars, questions } = await jobContext(q, job)
  const outcomes = await questionOutcomes(q, pillarRun.source_run_id, job.version_id)
  const codes = new Map([...pillars].map(([code, id]) => [id, code]))
  const grades = new Map(
    (await q('SELECT pillar_id,status,grade FROM pillar_grade_result WHERE run_id=?', [job.source_run_id]))
      .filter((r) => codes.has(r.pillar_id))
      .map((r) => [codes.get(r.pillar_id), pillarValue(r.status, r.grade)]),
  )
  const r = gradeOverall(config, scope, grades, outcomes)
  const used = r.status !== 'NOT_GRADED'
  await q(
    'INSERT INTO overall_grade_result(run_id,rule_set_id,grade,status,reason,criteria_hash) VALUES (?,?,?,?,?,?)',
    [job.run_id, used ? r.set?.id ?? null : null, r.grade, r.status, r.reason, hash(criteriaText(used ? r.set : null, scope))],
  )
  if (used) {
    const ctx = overallContext(scope, grades, outcomes)
    let position = 0
    for (const p of ctx.pillars)
      await q(
        `INSERT INTO grade_input(run_id,position_no,pillar_id,input_kind,entity_id,value_code) VALUES (?,?,NULL,'PILLAR',?,?)`,
        [job.run_id, position++, pillars.get(p.id), p.value],
      )
    for (const i of ctx.items)
      await q(
        `INSERT INTO grade_input(run_id,position_no,pillar_id,input_kind,entity_id,value_code,classification_code,critical,direct)
        VALUES (?,?,NULL,'INDICATOR',?,?,?,?,?)`,
        [job.run_id, position++, questions.get(i.id), i.value, i.classification, i.critical, i.direct],
      )
    await storeOutcome(q, job.run_id, null, r)
  }
  await finish(q, job)
}

// Grade the next queued revision. A failure sets that revision aside and leaves the rest of the queue moving.
async function processNext(cycleId, level) {
  return transaction(async (q) => {
    const [job] = await q(
      `SELECT j.id,j.run_id,e.revision_id,e.source_run_id,a.version_id,a.category_id,a.cycle_id,cat.code AS category,
      JSON_EXTRACT(c.policy,'$.questionnaire') AS questionnaire
      FROM evaluation_job j JOIN evaluation_run e ON e.id=j.run_id JOIN assessment_revision r ON r.id=e.revision_id
      JOIN assessment a ON a.id=r.assessment_id JOIN category cat ON cat.id=a.category_id
      JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
      WHERE e.engine_version=? AND a.cycle_id=? AND j.status='QUEUED' AND ${closed} AND ${cycleActiveSql('c.')} AND r.status='FROZEN'
      ORDER BY j.id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [gradeEngines[level], cycleId],
    )
    if (!job) return false
    const { error } = await isolated(q, () => (level === 'PILLAR' ? gradePillars(q, job) : gradeTheOverall(q, job)))
    if (!error) return true
    await setAside(q, job, error)
    return 'failed'
  })
}

// Queue and process up to five revisions; run again to continue.
export async function runGradation(cycleCode, level, actor, retry = false) {
  if (!Object.hasOwn(levels, level)) fail(400, 'Choose pillar or overall gradation.')
  const { cycle, unconfigured } = await enqueue(cycleCode, level, actor, retry === true)
  let processed = 0,
    failed = 0
  while (processed + failed < 5) {
    const next = await processNext(cycle.id, level)
    if (!next) break
    if (next === 'failed') failed++
    else processed++
  }
  const [row] = await query(
    `SELECT COALESCE(SUM(j.status='QUEUED'),0) AS pending,COALESCE(SUM(j.status='ERROR'),0) AS failed ${cycleJobs}`,
    [cycle.id, gradeEngines[level]],
  )
  return { processed, pending: Number(row.pending), failed: Number(row.failed), unconfigured }
}

// The categories of a cycle without rules for a level, which its runs leave out.
export async function unconfiguredCategories(q, cycleId, level) {
  const missing = []
  for (const binding of await cycleBindings(q, cycleId)) {
    const { config } = await effectiveGradeConfig(q, { id: cycleId }, binding)
    if (!config?.sets.some((s) => s.level === level)) missing.push(binding.name)
  }
  return missing
}
