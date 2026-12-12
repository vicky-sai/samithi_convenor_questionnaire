// The pillar and overall grades of a submitted revision, with their findings, from its
// authoritative gradation runs, in the form submission detail and the workbook report.
// Grades not yet finalised for the cycle are marked draft; finalOnly leaves them out.
import { gradeEngines } from './gradation-store.js'
import { finalLevels } from './grade-finalisation.js'
import { gradeNames, statuses } from '../src/data/gradation.js'

const shown = (r) => (r.status === 'GRADED' ? gradeNames[r.grade] : statuses[r.status])
const findingText = (f) => [f.finding_text, f.recommendation, f.responsibility].filter(Boolean).join(' · ')

export async function gradeOutcomes(q, revision, { finalOnly = false } = {}) {
  const runs = await q(
    `SELECT id,engine_version AS engine,version_id FROM evaluation_run
    WHERE revision_id=? AND engine_version IN (?,?) AND authoritative=1 AND status='COMPLETE' ORDER BY id DESC`,
    [revision, gradeEngines.PILLAR, gradeEngines.OVERALL],
  )
  const outcomes = [],
    findings = []
  const pillarRun = runs.find((r) => r.engine === gradeEngines.PILLAR)
  if (pillarRun) {
    const rows = await q(
      `SELECT p.pillar_id,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS target,p.grade,p.status,p.reason
      FROM pillar_grade_result p JOIN master_entity m ON m.id=p.pillar_id
      LEFT JOIN version_definition d ON d.entity_id=m.id AND d.version_id=?
      WHERE p.run_id=? ORDER BY d.display_order,p.pillar_id`,
      [pillarRun.version_id, pillarRun.id],
    )
    const codes = new Map(rows.map((r) => [r.pillar_id, r.target]))
    for (const r of rows) outcomes.push({ stage: 'Pillar', target: r.target, outcome: shown(r), reason: r.reason })
    for (const f of await q(
      'SELECT pillar_id,finding_text,recommendation,responsibility FROM grade_finding WHERE run_id=? ORDER BY id',
      [pillarRun.id],
    ))
      findings.push({ stage: 'Pillar', target: codes.get(f.pillar_id), text: findingText(f) })
  }
  const overallRun = runs.find((r) => r.engine === gradeEngines.OVERALL)
  if (overallRun) {
    const [r] = await q('SELECT grade,status,reason FROM overall_grade_result WHERE run_id=?', [overallRun.id])
    if (r) outcomes.push({ stage: 'Overall', target: 'overall', outcome: shown(r), reason: r.reason })
    for (const f of await q(
      'SELECT finding_text,recommendation,responsibility FROM grade_finding WHERE run_id=? ORDER BY id',
      [overallRun.id],
    ))
      findings.push({ stage: 'Overall', target: 'overall', text: findingText(f) })
  }
  if (!outcomes.length && !findings.length) return { outcomes, findings }
  const final = await finalLevels(q, revision)
  const marked = (list) => list.map((x) => ({ ...x, draft: !final[x.stage] })).filter((x) => !finalOnly || !x.draft)
  return { outcomes: marked(outcomes), findings: marked(findings) }
}
