import { readCatalog } from './catalog-store.js'
import { readForms } from './form-store.js'
import { query, transaction, json } from './database.js'
import { readQuestionRules, cycleQuestionRules } from './question-assessment-store.js'
import { applyCycleQuestions } from './cycle-questionnaire.js'
import { cycleQuestions } from '../src/data/cycle-questionnaire.js'
import { bindSources } from '../src/framework.js'
import { cycleActiveSql } from './cycle-window.js'
import { isolated, setAside } from './job-isolation.js'
import { supersedeGradation } from './gradation-store.js'
import {
  evaluateQuestion,
  evidenceInputs,
  frozenEvidence,
  outcomes,
} from '../src/data/question-assessment.js'

const engine = 'question-assessment-v1'
const closed =
  "(c.status IN ('CLOSED','ARCHIVED') OR (c.status='OPEN' AND c.closes_at<=UTC_TIMESTAMP(6)))"
// Units removed from a cycle's coverage are not assessed. Cycles without a snapshot have no coverage rows.
const covered = `(c.snapshot_generation IS NULL OR EXISTS(SELECT 1 FROM organisation_snapshot cov
    WHERE cov.AssessmentCycleID=a.cycle_id AND cov.unit_id=a.unit_id AND cov.selected=1))`

const eligible = `FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
  JOIN assessment_revision r ON r.assessment_id=a.id AND r.revision_no=(SELECT MAX(n.revision_no) FROM assessment_revision n WHERE n.assessment_id=a.id)
  WHERE ${closed} AND ${covered} AND r.status='FROZEN' AND EXISTS (SELECT 1 FROM question_assessment_rule cfg
    WHERE cfg.version_id=a.version_id AND (cfg.cycle_id IS NULL OR (cfg.cycle_id=a.cycle_id AND cfg.category_id=a.category_id)))`

const cycleRuns = `FROM evaluation_run e JOIN assessment_revision r ON r.id=e.revision_id
  JOIN assessment a ON a.id=r.assessment_id WHERE a.cycle_id=? AND e.engine_version=?`

// A removed unit's runs no longer count. They are kept, relabelled like a superseded
// cycle run, so the unit is assessed again if it is added back.
export async function supersedeUnitAssessment(q, cycleId, unitIds) {
  const units = unitIds.map(() => '?').join(',')
  // Grades made from these outcomes go with them.
  await supersedeGradation(q, cycleId, { units: unitIds })
  await q(
    `UPDATE evaluation_job j JOIN evaluation_run e ON e.id=j.run_id JOIN assessment_revision r ON r.id=e.revision_id
    JOIN assessment a ON a.id=r.assessment_id SET j.status='SUPERSEDED'
    WHERE a.cycle_id=? AND a.unit_id IN (${units}) AND e.engine_version=? AND j.status IN ('QUEUED','ERROR')`,
    [cycleId, ...unitIds, engine],
  )
  await q(
    `UPDATE evaluation_run e JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
    SET e.engine_version=?,e.authoritative=0 WHERE a.cycle_id=? AND a.unit_id IN (${units}) AND e.engine_version=?`,
    [engine + ':superseded', cycleId, ...unitIds, engine],
  )
}

// Question assessment has started once any run was queued for the cycle.
export async function cycleAssessmentStarted(q, cycleId) {
  const [row] = await q('SELECT EXISTS(SELECT 1 ' + cycleRuns + ') AS started', [cycleId, engine])
  return Boolean(row.started)
}

// After the cycle's questions or criteria change, its runs no longer describe the
// current configuration. They are kept for the record, but are relabelled and made
// non-authoritative, so the next run assesses every submitted revision again.
export async function supersedeCycleAssessment(q, cycleId) {
  // Grades made from these outcomes go with them.
  await supersedeGradation(q, cycleId)
  await q(
    `UPDATE evaluation_job j JOIN evaluation_run e ON e.id=j.run_id JOIN assessment_revision r ON r.id=e.revision_id
    JOIN assessment a ON a.id=r.assessment_id SET j.status='SUPERSEDED'
    WHERE a.cycle_id=? AND e.engine_version=? AND j.status IN ('QUEUED','ERROR')`,
    [cycleId, engine],
  )
  const updated = await q(
    `UPDATE evaluation_run e JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
    SET e.engine_version=?,e.authoritative=0 WHERE a.cycle_id=? AND e.engine_version=?`,
    [engine + ':superseded', cycleId, engine],
  )
  return updated.affectedRows
}

async function enqueue(cycleCode, actor, retry = false) {
  return transaction(async (q) => {
    const [c] = await q(
      `SELECT c.AssessmentCycleID AS id,${closed} AS ready,${cycleActiveSql('c.')} AS active FROM assessment_cycle c WHERE c.source_code=? FOR UPDATE`,
      [cycleCode],
    )
    if (c && !c.active)
      throw Object.assign(
        Error('This assessment cycle is deactivated. Reactivate it before running question assessment.'),
        { status: 409 },
      )
    if (!c?.ready)
      throw Object.assign(
        Error(
          'Question assessment is available after the submission window closes.',
        ),
        { status: 409 },
      )
    // Revisions set aside after failing are queued again on request.
    if (retry)
      await q(
        `UPDATE evaluation_job j JOIN evaluation_run e ON e.id=j.run_id JOIN assessment_revision r ON r.id=e.revision_id
        JOIN assessment a ON a.id=r.assessment_id SET j.status='QUEUED',e.status='QUEUED',e.reason='Manual assessment · retry'
        WHERE a.cycle_id=? AND e.engine_version=? AND j.status='ERROR'`,
        [c.id, engine],
      )
    const queued = await q(
      `INSERT INTO evaluation_run(revision_id,version_id,engine_version,status,reason)
       SELECT r.id,a.version_id,?,'QUEUED','Manual assessment' ${eligible} AND a.cycle_id=?
       AND NOT EXISTS(SELECT 1 FROM evaluation_run e WHERE e.revision_id=r.id AND e.engine_version=?)`,
      [engine, c.id, engine],
    )
    if (queued.affectedRows)
      await q(
        `INSERT INTO evaluation_job(run_id,status,available_at)
         SELECT e.id,'QUEUED',UTC_TIMESTAMP(6) FROM evaluation_run e
         JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
         WHERE a.cycle_id=? AND e.engine_version=? AND e.status='QUEUED'
         AND NOT EXISTS(SELECT 1 FROM evaluation_job j WHERE j.run_id=e.id)`,
        [c.id, engine],
      )
    if (queued.affectedRows)
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Queued question assessment','CYCLE',?,? FROM app_user WHERE external_subject=?`,
        [
          cycleCode,
          String(queued.affectedRows) + ' submitted revisions',
          actor,
        ],
      )
    return c.id
  })
}

async function processNext(cycleId) {
  return transaction(async (q) => {
    const [job] = await q(
      `SELECT j.id,j.run_id,e.revision_id,a.id AS assessment_id,a.version_id,a.category_id,a.cycle_id,
      r.revision_no,cat.code AS category,c.policy,c.reference_end AS referenceEnd FROM evaluation_job j
      JOIN evaluation_run e ON e.id=j.run_id JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
      JOIN category cat ON cat.id=a.category_id JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
      WHERE e.engine_version=? AND a.cycle_id=? AND j.status='QUEUED' AND ${closed} AND ${cycleActiveSql('c.')} AND r.status='FROZEN'
      ORDER BY j.id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [engine, cycleId],
    )
    if (!job) return false
    // A failure sets this revision aside, so it no longer blocks the rest of the queue.
    const { error } = await isolated(q, () => assessRevision(q, job, cycleId))
    if (!error) return true
    await setAside(q, job, error)
    return 'failed'
  })
}

async function assessRevision(q, job, cycleId) {
    const [version] = await q('SELECT * FROM framework_version WHERE id=?', [
      job.version_id,
    ])
    const master = await readCatalog(q, version)
    const overrides = await readQuestionRules(
      q,
      version.id,
      cycleId,
      job.category_id,
    )
    const lookup = new Map(
      (await readQuestionRules(q, version.id)).map((r) => [r.entity, r.id]),
    )
    const questionnaire = await cycleQuestionRules(q, cycleId, json(job.policy)?.questionnaire || {})
    const settings = questionnaire[job.category] || {}
    for (const r of overrides) {
      lookup.set(r.entity, r.id)
      const entry = (settings[r.code] ??= {})
      ;(entry.settings ??= {}).assessmentRule = r.rule
    }
    const [record] = await readForms(q, {
      assessmentId: job.assessment_id,
      revisionNo: job.revision_no,
      frozenOnly: true,
    })
    const catalog = bindSources(
      applyCycleQuestions(master, settings),
      record.source,
    )
    const ids = await q(
      `SELECT d.entity_id,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS code
      FROM version_definition d JOIN master_entity m ON m.id=d.entity_id AND m.entity_type='QUESTION' WHERE d.version_id=?`,
      [version.id],
    )
    const entities = new Map(ids.map((r) => [r.code, r.entity_id]))
    for (const question of cycleQuestions(catalog)) {
      const config = question.indicator
      const entity = entities.get(question.id)
      let result = {
        outcome: 'NOT_ASSESSED',
        reason: 'Assessment is disabled for this question.',
        trace: [],
      }
      if (config?.evaluationEnabled) {
        const inputs = evidenceInputs(question, config, catalog)
        result = evaluateQuestion(
          config.assessmentRule,
          inputs,
          frozenEvidence(inputs, record, job.referenceEnd),
        )
      }
      const assessed = Object.hasOwn(outcomes, result.outcome)
      await q(
        `INSERT INTO question_assessment_result(run_id,question_id,rule_id,outcome,processing_status,reason,reportable,show_findings)
        VALUES(?,?,?,?,?,?,?,?)`,
        [
          job.run_id,
          entity,
          lookup.get(entity) ?? null,
          assessed ? result.outcome : null,
          assessed ? 'ASSESSED' : result.outcome,
          result.reason,
          config?.inclusionEnabled !== false,
          Boolean(config?.findingsIncluded),
        ],
      )
      for (const t of result.trace) {
        const trace = await q(
          'INSERT INTO question_assessment_trace(run_id,question_id,purpose,position_no,condition_key,input_key,truth_value) VALUES(?,?,?,?,?,?,?)',
          [
            job.run_id,
            entity,
            t.group,
            t.index,
            t.key ?? null,
            t.input,
            t.truth,
          ],
        )
        const observed = Array.isArray(t.value) ? t.value : [t.value]
        for (const [i, v] of observed.entries()) {
          if (['string', 'boolean', 'number'].includes(typeof v))
            await q(
              'INSERT INTO question_assessment_trace_value VALUES(?,?,?)',
              [trace.insertId, i, String(v)],
            )
        }
      }
    }
    await q(
      "UPDATE evaluation_job SET status='COMPLETE',attempts=attempts+1 WHERE id=?",
      [job.id],
    )
    await q(
      "UPDATE evaluation_run SET status='COMPLETE',authoritative=1 WHERE id=?",
      [job.run_id],
    )
}

export async function runQuestionAssessments(cycleCode, actor, retry = false) {
  const cycleId = await enqueue(cycleCode, actor, retry === true)
  let processed = 0,
    failed = 0
  while (processed + failed < 5) {
    const next = await processNext(cycleId)
    if (!next) break
    if (next === 'failed') failed++
    else processed++
  }
  const [row] = await query(
    `SELECT COALESCE(SUM(j.status='QUEUED'),0) AS pending,COALESCE(SUM(j.status='ERROR'),0) AS failed
    FROM evaluation_job j JOIN evaluation_run e ON e.id=j.run_id
    JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
    WHERE a.cycle_id=? AND e.engine_version=?`,
    [cycleId, engine],
  )
  return { processed, pending: Number(row.pending), failed: Number(row.failed) }
}

export async function questionOutcomes(q, revision) {
  const rows = await q(
    `SELECT COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS target,s.processing_status,s.outcome,s.reason,s.reportable,
    g.finding_text,g.recommendation,g.responsibility FROM evaluation_run e JOIN question_assessment_result s ON s.run_id=e.id
    JOIN master_entity m ON m.id=s.question_id JOIN version_definition d ON d.entity_id=m.id AND d.version_id=e.version_id LEFT JOIN question_assessment_guidance g ON g.rule_id=s.rule_id AND s.show_findings=1 AND
    (g.outcome=s.outcome OR EXISTS(SELECT 1 FROM question_assessment_trace t WHERE t.run_id=s.run_id AND t.question_id=s.question_id AND t.condition_key=g.condition_key AND t.truth_value=g.expected_truth))
    WHERE e.revision_id=? AND e.engine_version=? AND e.authoritative=1 AND e.status='COMPLETE'
    ORDER BY m.id,g.position_no`,
    [revision, engine],
  )
  const results = new Map(),
    findings = []
  for (const r of rows) {
    if (r.reportable)
      results.set(r.target, {
        stage: 'Question',
        target: r.target,
        outcome:
          outcomes[r.outcome] ||
          (r.processing_status === 'NOT_ASSESSED'
            ? 'Not assessed'
            : 'Configuration error'),
        reason: r.reason,
      })
    if (r.finding_text)
      findings.push({
        target: r.target,
        text: [r.finding_text, r.recommendation, r.responsibility]
          .filter(Boolean)
          .join(' · '),
      })
  }
  return { outcomes: [...results.values()], findings }
}

// Revisions set aside after failing, until a retry queues them again.
export async function failedAssessments(q, cycleId) {
  const [row] = await q(
    `SELECT COUNT(*) AS failed FROM evaluation_job j JOIN evaluation_run e ON e.id=j.run_id
    JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
    WHERE a.cycle_id=? AND e.engine_version=? AND j.status='ERROR'`,
    [cycleId, engine],
  )
  return Number(row.failed)
}
