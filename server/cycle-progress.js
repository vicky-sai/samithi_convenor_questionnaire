// How far a closed cycle's assessment has gone, level by level: question assessment, then
// pillar gradation, then overall gradation. Cycle cards show it, and a level runs only once
// the level before it is complete. Counts cover each unit's latest submitted revision, as the
// runs do, and only the submissions whose category has rules for the level.
import { gradeEngines } from './gradation-store.js'

const engines = { question: 'question-assessment-v1', pillar: gradeEngines.PILLAR, overall: gradeEngines.OVERALL }
const closed = "(c.status IN ('CLOSED','ARCHIVED') OR (c.status='OPEN' AND c.closes_at<=UTC_TIMESTAMP(6)))"
const covered = `(c.snapshot_generation IS NULL OR EXISTS(SELECT 1 FROM organisation_snapshot cov
    WHERE cov.AssessmentCycleID=a.cycle_id AND cov.unit_id=a.unit_id AND cov.selected=1))`
// The current run of an engine for the revision: complete and authoritative, set aside, or waiting.
const run = (engine, condition) =>
  `EXISTS(SELECT 1 FROM evaluation_run e WHERE e.revision_id=r.id AND e.engine_version='${engine}' AND ${condition})`
const states = (prefix, engine) => `
    ${run(engine, "e.status='COMPLETE' AND e.authoritative=1")} AS ${prefix}_done,
    ${run(engine, "e.status='ERROR'")} AS ${prefix}_failed,
    ${run(engine, "e.status IN ('QUEUED','PENDING')")} AS ${prefix}_queued`
// A category grades a level with the cycle's own rules, or else its version's master defaults.
const gradeRules = (level) => `EXISTS(SELECT 1 FROM grade_config g JOIN grade_rule_set s ON s.config_id=g.id AND s.level='${level}'
    WHERE g.category_id=a.category_id AND (g.cycle_id=a.cycle_id OR (g.version_id=b.version_id AND NOT EXISTS(
      SELECT 1 FROM grade_config o WHERE o.cycle_id=a.cycle_id AND o.category_id=a.category_id))))`

const levelCounts = (prefix, eligible) => `
  COALESCE(SUM(${eligible}),0) AS ${prefix}_total,
  COALESCE(SUM(${eligible} AND x.${prefix}_done),0) AS ${prefix}_done,
  COALESCE(SUM(${eligible} AND x.${prefix}_failed),0) AS ${prefix}_failed,
  COALESCE(SUM(${eligible} AND x.${prefix}_queued),0) AS ${prefix}_queued`

// Progress of the given cycles (database ids) that are past their close, by cycle id.
// Question assessment applies where the category has rules, or the revision was assessed.
// Each level: total (submissions it applies to), done, failed (set aside), queued, and
// unruled (submissions that reached the level but whose category has no rules for it).
export async function cycleProgress(q, cycleIds) {
  const result = new Map()
  if (!cycleIds.length) return result
  const rows = await q(
    `SELECT x.cycle_id,COUNT(*) AS submitted,
    ${levelCounts('q', 'x.q_rules')},
    ${levelCounts('p', '(x.q_rules AND x.p_rules)')},
    ${levelCounts('o', '(x.q_rules AND x.p_rules AND x.o_rules)')},
    COALESCE(SUM(NOT x.q_rules),0) AS q_unruled,
    COALESCE(SUM(x.q_rules AND NOT x.p_rules),0) AS p_unruled,
    COALESCE(SUM(x.q_rules AND x.p_rules AND NOT x.o_rules),0) AS o_unruled
    FROM (
      SELECT a.cycle_id,
      (EXISTS(SELECT 1 FROM question_assessment_rule cfg WHERE cfg.version_id=a.version_id
        AND (cfg.cycle_id IS NULL OR (cfg.cycle_id=a.cycle_id AND cfg.category_id=a.category_id)))
        OR ${run(engines.question, 'TRUE')}) AS q_rules,
      ${gradeRules('PILLAR')} AS p_rules,
      ${gradeRules('OVERALL')} AS o_rules,
      ${states('q', engines.question)},
      ${states('p', engines.pillar)},
      ${states('o', engines.overall)}
      FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
      JOIN assessment_revision r ON r.assessment_id=a.id
        AND r.revision_no=(SELECT MAX(n.revision_no) FROM assessment_revision n WHERE n.assessment_id=a.id)
      LEFT JOIN cycle_framework b ON b.cycle_id=a.cycle_id AND b.category_id=a.category_id
      WHERE a.cycle_id IN (${cycleIds.map(() => '?').join(',')}) AND ${closed} AND ${covered} AND r.status='FROZEN'
    ) x GROUP BY x.cycle_id`,
    cycleIds,
  )
  const level = (row, prefix) => ({
    total: Number(row[prefix + '_total']),
    done: Number(row[prefix + '_done']),
    failed: Number(row[prefix + '_failed']),
    queued: Number(row[prefix + '_queued']),
    unruled: Number(row[prefix + '_unruled']),
  })
  for (const row of rows)
    result.set(row.cycle_id, {
      submitted: Number(row.submitted),
      question: level(row, 'q'),
      pillar: level(row, 'p'),
      overall: level(row, 'o'),
    })
  return result
}

const levelNames = { question: 'question assessment', pillar: 'pillar gradation' }
// Why a level cannot run yet: the level before it still has submissions to process. Empty
// when it can. Set-aside submissions count until a retry processes them.
export function prerequisiteIssue(progress, level) {
  const before = level === 'OVERALL' ? 'pillar' : 'question'
  const p = progress?.[before]
  if (!p || p.done >= p.total) return ''
  const left = p.total - p.done
  return (
    `Finish ${levelNames[before]} first: ${left} of ${p.total} submitted ${p.total === 1 ? 'revision' : 'revisions'} still ` +
    (left === 1 ? 'needs' : 'need') + ' it' +
    (p.failed ? `, including ${p.failed} set aside after failing. Retry ${p.failed === 1 ? 'it' : 'them'} once the cause is fixed.` : '.')
  )
}
