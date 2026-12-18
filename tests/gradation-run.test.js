// Pillar and overall gradation runs: what they grade from, what they store, failures set
// aside and retried, and grades superseded when their rules or outcomes change.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isolatedDatabase, seedPortal } from './mysql.js'
import { query, transaction } from '../server/database.js'
import { clearDraft, readCatalog, writeCatalog } from '../server/catalog-store.js'
import { workspace } from '../server/workspace.js'
import { entityIds, supersedeGradation } from '../server/gradation-store.js'
import { gradeOutcomes } from '../server/gradation-results.js'
import { supersedeUnitAssessment } from '../server/question-assessment-job.js'
import { cycleProgress } from '../server/cycle-progress.js'
import { listCycles } from '../server/cycles.js'
import { defaultIndicatorSettings } from '../src/data/cycle-questionnaire.js'

await isolatedDatabase()
await seedPortal()

const admin = { role: 'admin', rights: ['assessment', 'publish'], phone: '9000000109' }
const act = (action, body = {}, user = admin) => workspace(user, { action, cycleId: 'initial', ...body })
const run = (stage, body = {}, user) => act('runGradation', { stage, ...body }, user)
const rejects = (promise, status, pattern, check = () => true) =>
  assert.rejects(promise, (e) => e.status === status && (!pattern || pattern.test(e.message)) && check(e))
const count = async (sql, args) => (await query(sql, args))[0].n

const condition = (key, parameter, extra = {}) => ({
  key, parameter, scope: 'pillar', classification: null, critical: false, subject: null,
  members: ['F'], operator: 'ge', value: 60, empty: 'unknown', ...extra,
})
const rule = (grade, priority, conditions) => ({ grade, priority, join: 'all', min: null, conditions })
const finding = (text, extra) => ({
  result: null, condition: null, expected: null, finding: text, recommendation: '', responsibility: '', ...extra,
})
const config = {
  pillars: {},
  sets: [
    {
      level: 'PILLAR', pillar: null, fallback: 'C',
      rules: [rule('A', 1, [condition('a', 'percentMeet')])],
      guidance: [
        finding('Strengthen the pillar', { result: 'C', recommendation: 'Plan activities', responsibility: 'Convenor' }),
        finding('Most indicators fulfilled', { condition: 'a', expected: true }),
      ],
    },
    {
      level: 'OVERALL', pillar: null, fallback: 'NONE',
      rules: [
        rule('B', 1, [
          condition('o1', 'pillarGrade', { scope: null, subject: 'FV', members: [], operator: 'eq', value: 'A' }),
          condition('o2', 'pillarsCount', { scope: null, members: ['C'], operator: 'le', value: 1 }),
        ]),
      ],
      guidance: [finding('Good progress', { result: 'B' })],
    },
  ],
}

test('gradation runs grade submitted revisions level by level and keep what they evaluated', async () => {
  const [sub] = await query(
    `SELECT r.id AS revision,a.id AS assessment,a.version_id AS version,a.unit_id AS unit,cat.code
    FROM assessment_revision r JOIN assessment a ON a.id=r.assessment_id JOIN category cat ON cat.id=a.category_id
    JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id WHERE c.source_code='initial' AND r.status='FROZEN'`,
  )
  const [cycle] = await query("SELECT AssessmentCycleID AS id FROM assessment_cycle WHERE source_code='initial'")

  // The submitted edition assesses three indicators in each of two pillars.
  const picked = { FV: [], MP: [] }
  await transaction(async (q) => {
    const [version] = await q('SELECT * FROM framework_version WHERE id=?', [sub.version])
    const catalog = await readCatalog(q, version)
    for (const pillar of Object.keys(picked))
      catalog.questions
        .filter((x) => x.section === pillar)
        .slice(0, 3)
        .forEach((x, i) => {
          x.indicator = { ...defaultIndicatorSettings, classification: i === 0 ? 'E' : 'C', critical: i === 0, questions: [], dataPoints: [], inputLinks: {} }
          picked[pillar].push(x.id)
        })
    const draft = (
      await q(
        "INSERT INTO framework_version(framework_id,version_no,translation_release_id,status) VALUES(?,NULL,?,'DRAFT')",
        [version.framework_id, version.translation_release_id],
      )
    ).insertId
    await writeCatalog(q, draft, catalog)
    await q(
      `INSERT INTO indicator_setting(version_id,indicator_id,pillar_id,classification_code,critical,assess_indicator,include_in_pillar,include_in_overall,include_in_findings)
      SELECT ?,indicator_id,pillar_id,classification_code,critical,assess_indicator,include_in_pillar,include_in_overall,include_in_findings FROM indicator_setting WHERE version_id=?`,
      [sub.version, draft],
    )
    await clearDraft(q, draft)
  })
  assert.equal(picked.FV.length + picked.MP.length, 6)
  const outcomes = {
    ...Object.fromEntries(picked.FV.map((id, i) => [id, ['F', 'F', 'NF'][i]])),
    ...Object.fromEntries(picked.MP.map((id, i) => [id, ['F', 'PF', 'NF'][i]])),
  }
  // A complete, authoritative question assessment of the submitted revision.
  const questionRun = () =>
    transaction(async (q) => {
      const { insertId } = await q(
        `INSERT INTO evaluation_run(revision_id,version_id,engine_version,status,authoritative,reason)
        VALUES (?,?,'question-assessment-v1','COMPLETE',1,'Test outcomes')`,
        [sub.revision, sub.version],
      )
      const ids = await entityIds(q, sub.version, 'QUESTION', Object.keys(outcomes))
      for (const [code, outcome] of Object.entries(outcomes))
        await q(
          `INSERT INTO question_assessment_result(run_id,question_id,outcome,processing_status,reason,reportable,show_findings)
          VALUES (?,?,?,'ASSESSED','Test',1,1)`,
          [insertId, ids.get(code), outcome],
        )
      return insertId
    })
  const pillarIds = await entityIds(query, sub.version, 'PILLAR', ['FV', 'MP'])
  const names = (await act('cycleGradation')).categories
  const others = names.filter((c) => c.id !== sub.code).map((c) => c.name)

  await rejects(run('PILLAR'), 409, /after the submission window closes/)
  await rejects(run('PILLAR', {}, { role: 'dp', rights: ['responses'] }), 403)
  await rejects(run('district'), 400)
  await query("UPDATE assessment_cycle SET status='CLOSED' WHERE source_code='initial'")

  // Without rules, no category is graded.
  const none = await run('PILLAR')
  assert.equal(none.processed, 0)
  assert.deepEqual([...none.unconfigured].sort(), names.map((c) => c.name).sort())
  const save = (body) => act('saveCycleGradation', { category: sub.code, ...body })
  assert.equal((await save({ revision: null, config })).revision, 1)

  // Each level grades from the authoritative results of the level before it.
  assert.equal((await run('OVERALL')).processed, 0)
  assert.equal((await run('PILLAR')).processed, 0)
  const progress = async () => (await cycleProgress(query, [cycle.id])).get(cycle.id)
  const levels = (p) => ['question', 'pillar', 'overall'].map((k) => [p[k].total, p[k].done, p[k].failed, p[k].unruled])
  // Without question assessment rules or results, the submission has not reached gradation.
  assert.deepEqual(levels(await progress()), [[0, 0, 0, 1], [0, 0, 0, 0], [0, 0, 0, 0]])
  const sourceRun = await questionRun()
  assert.deepEqual(levels(await progress()), [[1, 1, 0, 0], [1, 0, 0, 0], [1, 0, 0, 0]])
  // Overall gradation waits for pillar gradation to be complete.
  await rejects(run('OVERALL'), 409, /^Finish pillar gradation first: 1 of 1 submitted revision still needs it\.$/)
  const first = run('PILLAR', { requestKey: 'pillar-one' })
  assert.deepEqual(await first, { processed: 1, pending: 0, failed: 0, unconfigured: others })
  assert.deepEqual(await run('PILLAR', { requestKey: 'pillar-one' }), await first)
  assert.equal((await run('PILLAR')).processed, 0)

  const pillarRun = async () =>
    (await query("SELECT id,status,authoritative,source_run_id FROM evaluation_run WHERE engine_version='pillar-gradation-v1'"))[0]
  const graded = await pillarRun()
  assert.deepEqual([graded.status, graded.authoritative, graded.source_run_id], ['COMPLETE', 1, sourceRun])
  const pillarGrades = async (runId) =>
    Object.fromEntries(
      (await query('SELECT pillar_id,grade,status,included_in_overall FROM pillar_grade_result WHERE run_id=?', [runId])).map((r) => [
        r.pillar_id,
        [r.grade, r.status, r.included_in_overall],
      ]),
    )
  const grades = await pillarGrades(graded.id)
  assert.deepEqual(grades[pillarIds.get('FV')], ['A', 'GRADED', 1])
  assert.deepEqual(grades[pillarIds.get('MP')], ['C', 'GRADED', 1])
  // Pillars without assessed indicators are not applicable.
  const rest = Object.entries(grades).filter(([id]) => ![...pillarIds.values()].includes(Number(id)))
  assert.ok(rest.length > 0)
  assert.ok(rest.every(([, [grade, status]]) => grade === null && status === 'NOT_APPLICABLE'))
  assert.deepEqual(
    (await query('SELECT value_code FROM grade_input WHERE run_id=? ORDER BY position_no', [graded.id])).map((r) => r.value_code).sort(),
    Object.values(outcomes).sort(),
  )
  assert.deepEqual(
    (
      await query(
        `SELECT t.pillar_id,t.grade,t.truth_value,c.condition_key,c.observed FROM grade_trace t
        JOIN grade_condition_trace c ON c.trace_id=t.id WHERE t.run_id=? ORDER BY t.pillar_id=?`,
        [graded.id, pillarIds.get('MP')],
      )
    ).map((r) => [r.pillar_id, r.grade, r.truth_value, r.condition_key, r.observed]),
    [
      [pillarIds.get('FV'), 'A', 1, 'a', '66.7% (2 of 3)'],
      [pillarIds.get('MP'), 'A', 0, 'a', '33.3% (1 of 3)'],
    ],
  )
  assert.deepEqual(
    (await query('SELECT pillar_id,finding_text,responsibility FROM grade_finding WHERE run_id=? ORDER BY pillar_id=?', [graded.id, pillarIds.get('MP')]))
      .map((r) => [r.pillar_id, r.finding_text, r.responsibility]),
    [
      [pillarIds.get('FV'), 'Most indicators fulfilled', ''],
      [pillarIds.get('MP'), 'Strengthen the pillar', 'Convenor'],
    ],
  )

  // The overall grade uses the stored pillar grades.
  assert.deepEqual(await run('OVERALL'), { processed: 1, pending: 0, failed: 0, unconfigured: others })
  const overallRun = async () =>
    (await query("SELECT id,source_run_id FROM evaluation_run WHERE engine_version='overall-gradation-v1'"))[0]
  const overall = await overallRun()
  assert.equal(overall.source_run_id, graded.id)
  const overallGrade = async (runId) => {
    const [r] = await query('SELECT grade,status,rule_set_id FROM overall_grade_result WHERE run_id=?', [runId])
    return [r.grade, r.status, r.rule_set_id != null]
  }
  assert.deepEqual(await overallGrade(overall.id), ['B', 'GRADED', true])
  assert.deepEqual(
    (await query('SELECT input_kind,COUNT(*) AS n FROM grade_input WHERE run_id=? GROUP BY input_kind ORDER BY input_kind', [overall.id]))
      .map((r) => [r.input_kind, r.n]),
    [['INDICATOR', 6], ['PILLAR', Object.keys(grades).length]],
  )
  assert.deepEqual(
    (
      await query(
        `SELECT t.grade,t.truth_value,c.condition_key,c.observed FROM grade_trace t
        JOIN grade_condition_trace c ON c.trace_id=t.id WHERE t.run_id=? ORDER BY c.position_no`,
        [overall.id],
      )
    ).map((r) => [r.grade, r.truth_value, r.condition_key, r.observed]),
    [['B', 1, 'o1', 'Grade A'], ['B', 1, 'o2', '1 of 2']],
  )
  assert.deepEqual((await query('SELECT finding_text FROM grade_finding WHERE run_id=?', [overall.id])).map((r) => r.finding_text), ['Good progress'])
  assert.equal((await run('OVERALL')).processed, 0)
  assert.deepEqual(levels(await progress()), [[1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0]])
  assert.deepEqual((await listCycles(true)).find((c) => c.id === 'initial').progress, await progress())
  assert.deepEqual(
    (await query("SELECT action_code AS a FROM audit_event WHERE object_id='initial' AND action_code LIKE 'Queued%gradation' ORDER BY id")).map((r) => r.a),
    ['Queued pillar gradation', 'Queued overall gradation'],
  )

  // A change to the overall rules supersedes only the overall grade, once confirmed.
  const overallChange = structuredClone(config)
  overallChange.sets[1].fallback = 'C'
  await rejects(save({ revision: 1, config: overallChange }), 409, null, (e) => e.rerunRequired === true)
  const changed = await save({ revision: 1, config: overallChange, confirmRerun: true })
  assert.deepEqual([changed.revision, changed.superseded], [2, 1])
  assert.equal((await pillarRun()).authoritative, 1)
  assert.equal(await count("SELECT COUNT(*) AS n FROM evaluation_run WHERE engine_version='overall-gradation-v1:superseded' AND authoritative=0"), 1)
  assert.equal((await run('OVERALL')).processed, 1)

  // A change to the pillar rules supersedes both levels.
  const pillarChange = structuredClone(overallChange)
  pillarChange.sets[0].rules[0].conditions[0].value = 70
  await rejects(save({ revision: 2, config: pillarChange }), 409, null, (e) => e.rerunRequired === true)
  assert.equal((await save({ revision: 2, config: pillarChange, confirmRerun: true })).superseded, 2)
  await rejects(run('OVERALL'), 409, /Finish pillar gradation first/)
  assert.equal((await run('PILLAR')).processed, 1)
  assert.deepEqual((await pillarGrades((await pillarRun()).id))[pillarIds.get('FV')], ['C', 'GRADED', 1])
  assert.equal((await run('OVERALL')).processed, 1)
  assert.deepEqual(await overallGrade((await overallRun()).id), ['C', 'GRADED', true])

  // A published version's master defaults can change too, with publishing permission and a
  // confirmation naming the cycles that grade with them, whose grades are then superseded.
  const [{ name: cycleName }] = await query("SELECT name FROM assessment_cycle WHERE source_code='initial'")
  const master = (body, user) =>
    act('saveGradation', { editionId: sub.version, level: 'unit', category: sub.code, revision: null, config, ...body }, user)
  const view = await act('gradation', { editionId: sub.version, level: 'unit' })
  assert.deepEqual([view.published, view.editable], [true, true])
  assert.equal((await act('gradation', { editionId: sub.version, level: 'unit' }, { ...admin, rights: ['assessment'] })).editable, false)
  await rejects(master({}, { ...admin, rights: ['assessment'] }), 403, /publishing permission/)
  // The cycle first returns to the master defaults, which this version does not have yet.
  assert.equal((await save({ revision: 3, config: null, confirmRerun: true })).superseded, 2)
  await rejects(master({}), 409, /^Version \d+ is published\./, (e) => e.confirmRequired === true && e.cycles.includes(cycleName) && !e.superseding.length)
  const broken = structuredClone(config)
  broken.sets[0].rules[0].priority = 4
  await rejects(master({ config: broken, confirmPublished: true }), 400)
  const adopted = await master({ confirmPublished: true })
  assert.deepEqual([adopted.revision, adopted.superseded, adopted.cycles.includes(cycleName)], [1, 0, true])
  assert.equal((await run('PILLAR')).processed, 1)
  assert.equal((await run('OVERALL')).processed, 1)
  assert.deepEqual(await overallGrade((await overallRun()).id), ['B', 'GRADED', true])
  // Changing the overall defaults supersedes the overall grade only.
  await rejects(master({ revision: 1, config: overallChange }), 409, /marked superseded/, (e) => e.superseding.includes(cycleName))
  await rejects(master({ revision: 0, config: overallChange, confirmPublished: true }), 409, /another session/)
  const applied = await master({ revision: 1, config: overallChange, confirmPublished: true })
  assert.deepEqual([applied.revision, applied.superseded], [2, 1])
  assert.equal((await pillarRun()).authoritative, 1)
  assert.equal(
    await count("SELECT COUNT(*) AS n FROM audit_event WHERE object_type='CYCLE' AND object_id='initial' AND action_code='Master gradation rules changed'"),
    1,
  )
  // A cycle with rules of its own is not affected by the defaults.
  assert.equal((await save({ revision: null, config: pillarChange, confirmRerun: true })).superseded, 1)
  await rejects(master({ revision: 2, config }), 409, /is published/, (e) => !e.cycles.includes(cycleName))
  assert.equal((await run('PILLAR')).processed, 1)
  assert.equal((await run('OVERALL')).processed, 1)
  assert.deepEqual(await overallGrade((await overallRun()).id), ['C', 'GRADED', true])

  // Superseding the question outcomes supersedes the grades made from them.
  await transaction((q) => supersedeUnitAssessment(q, cycle.id, [sub.unit]))
  assert.equal(await count('SELECT COUNT(*) AS n FROM evaluation_run WHERE authoritative=1'), 0)
  assert.equal(await count("SELECT COUNT(*) AS n FROM evaluation_run WHERE engine_version IN ('pillar-gradation-v1','overall-gradation-v1')"), 0)

  // A revision whose grading fails is set aside, its partial results undone, and graded on retry.
  const newSource = await questionRun()
  const queued = await transaction(async (q) => {
    const { insertId } = await q(
      `INSERT INTO evaluation_run(revision_id,version_id,engine_version,status,reason,source_run_id)
      VALUES (?,?,'pillar-gradation-v1','QUEUED','Manual gradation',?)`,
      [sub.revision, sub.version, newSource],
    )
    await q("INSERT INTO evaluation_job(run_id,status,available_at) VALUES (?,'QUEUED',UTC_TIMESTAMP(6))", [insertId])
    return insertId
  })
  // A result already stored for one pillar makes the run fail part-way.
  await query(
    `INSERT INTO pillar_grade_result(run_id,pillar_id,grade,status,reason,included_in_overall,criteria_hash)
    VALUES (?,?,NULL,'NOT_GRADED','Blocking row',0,REPEAT('0',64))`,
    [queued, pillarIds.get('MP')],
  )
  assert.deepEqual(await run('PILLAR'), { processed: 0, pending: 0, failed: 1, unconfigured: others })
  const [aside] = await query('SELECT status,authoritative,reason FROM evaluation_run WHERE id=?', [queued])
  assert.deepEqual([aside.status, aside.authoritative], ['ERROR', 0])
  assert.match(aside.reason, /^Processing failed: /)
  assert.deepEqual((await query('SELECT pillar_id FROM pillar_grade_result WHERE run_id=?', [queued])).map((r) => r.pillar_id), [pillarIds.get('MP')])
  for (const table of ['grade_input', 'grade_trace', 'grade_finding'])
    assert.equal(await count(`SELECT COUNT(*) AS n FROM ${table} WHERE run_id=?`, [queued]), 0)
  assert.deepEqual(await run('PILLAR'), { processed: 0, pending: 0, failed: 1, unconfigured: others })
  await query('DELETE FROM pillar_grade_result WHERE run_id=?', [queued])
  assert.deepEqual(await run('PILLAR', { retry: true }), { processed: 1, pending: 0, failed: 0, unconfigured: others })
  const retried = await pillarRun()
  assert.deepEqual([retried.id, retried.status, retried.authoritative], [queued, 'COMPLETE', 1])
  assert.deepEqual((await pillarGrades(queued))[pillarIds.get('FV')], ['C', 'GRADED', 1])
  assert.equal((await run('OVERALL')).processed, 1)

  // Submission detail reports the grades and their findings to accounts that see outcomes.
  const detail = (rights) =>
    workspace({ ...admin, rights }, { action: 'submissionDetail', cycleId: 'initial', assessmentId: sub.assessment })
  const shown = await detail(['responses', 'dashboard'])
  assert.equal(shown.canGrade, true)
  const gradeOf = (stage, target) => shown.outcomes.find((o) => o.stage === stage && o.target === target)?.outcome
  assert.deepEqual([gradeOf('Pillar', 'FV'), gradeOf('Pillar', 'MP'), gradeOf('Overall', 'overall')], ['Grade C', 'Grade C', 'Grade C'])
  assert.deepEqual(
    shown.findings.filter((f) => f.stage).map((f) => [f.stage, f.target, f.text]).sort(),
    [
      ['Pillar', 'FV', 'Strengthen the pillar · Plan activities · Convenor'],
      ['Pillar', 'MP', 'Strengthen the pillar · Plan activities · Convenor'],
    ],
  )
  const withheld = await detail(['responses'])
  assert.equal(withheld.canGrade, false)
  assert.ok(!withheld.outcomes.some((o) => ['Pillar', 'Overall'].includes(o.stage)))
  assert.ok(!withheld.findings.some((f) => f.stage))

  // Grades are drafts until finalised, a level at a time and pillar grades first. Admins see
  // drafts marked as such; Sai viewers see final grades only.
  const isGrade = (o) => ['Pillar', 'Overall'].includes(o.stage)
  assert.ok(shown.outcomes.filter(isGrade).every((o) => o.draft === true))
  const finality = async () => (await listCycles(true)).find((c) => c.id === 'initial').finality
  const released = async () => (await transaction((q) => gradeOutcomes(q, sub.revision, { finalOnly: true }))).outcomes.map((o) => o.stage)
  const drafts = await finality()
  assert.deepEqual([drafts.pillar.finalisedAt, drafts.overall.finalisedAt], [null, null])
  assert.deepEqual(await released(), [])
  const finalise = (stage, token, user) => act('finaliseGrades', { stage, token }, user)
  await rejects(finalise('OVERALL', drafts.overall.token), 409, /^Finalise the pillar grades first\.$/)
  await rejects(finalise('PILLAR', '0.0'), 409, /changed after this page loaded/)
  await rejects(finalise('PILLAR', drafts.pillar.token, { role: 'dp', rights: ['responses'], phone: '9000000109' }), 403)
  await rejects(finalise('district', drafts.pillar.token), 400)
  assert.equal((await finalise('PILLAR', drafts.pillar.token)).count, 1)
  assert.deepEqual([...new Set(await released())], ['Pillar'])
  await finalise('OVERALL', drafts.overall.token)
  const finals = await finality()
  assert.ok(finals.pillar.finalisedAt && finals.overall.finalisedAt)
  assert.deepEqual([...new Set(await released())], ['Pillar', 'Overall'])
  assert.ok((await detail(['responses', 'dashboard'])).outcomes.filter(isGrade).every((o) => o.draft === false))
  // Finalising again is harmless.
  assert.equal((await finalise('OVERALL', finals.overall.token)).finalisedAt, finals.overall.finalisedAt)

  // Reopening needs a reason; reopening pillar grades reopens overall grades too.
  const reopen = (stage, reason) => act('reopenGrades', { stage, reason })
  await rejects(reopen('PILLAR', '  '), 400, /reason/)
  assert.deepEqual((await reopen('PILLAR', 'Rules under review')).reopened, ['PILLAR', 'OVERALL'])
  assert.deepEqual(Object.values(await finality()).map((x) => x.finalisedAt), [null, null])
  await rejects(reopen('OVERALL', 'Again'), 409, /not final/)
  assert.equal(
    await count("SELECT COUNT(*) AS n FROM audit_event WHERE object_type='CYCLE' AND action_code=? AND operation_detail=?", [
      'Reopened pillar grades and overall grades', 'Rules under review',
    ]),
    1,
  )

  // A finalisation holds only while the level's runs are unchanged: superseded grades are drafts again.
  await finalise('PILLAR', drafts.pillar.token)
  assert.ok((await finality()).pillar.finalisedAt)
  await transaction((q) => supersedeGradation(q, cycle.id, { levels: ['PILLAR'] }))
  const lapsed = await finality()
  assert.equal(lapsed.pillar.finalisedAt, null)
  assert.notEqual(lapsed.pillar.token, drafts.pillar.token)

  // A question assessment set aside after failing blocks pillar gradation until it is retried.
  await query("UPDATE evaluation_run SET status='ERROR',authoritative=0 WHERE id=?", [newSource])
  assert.deepEqual(levels(await progress())[0], [1, 0, 1, 0])
  await rejects(
    run('PILLAR'),
    409,
    /^Finish question assessment first: 1 of 1 submitted revision still needs it, including 1 set aside after failing\. Retry it once the cause is fixed\.$/,
  )
})
