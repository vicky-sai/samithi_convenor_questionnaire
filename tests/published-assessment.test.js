// A published version's assessment settings for one question: what is taken from a
// request, how changes are compared, and (with a test database) what saving does to the
// version, to the cycles that use it and to their results.
import test from 'node:test'
import assert from 'node:assert/strict'
import { comparableSettings, nextIndicator } from '../server/published-assessment.js'
import { defaultIndicatorSettings } from '../src/data/cycle-questionnaire.js'

const stored = {
  ...defaultIndicatorSettings,
  questions: [],
  dataPoints: [],
  inputLinks: {},
  responseInput: { active: true, source: 'confirmed', field: '' },
  legacyNote: 'kept',
}

test('only assessment settings are taken from a request, and unset values compare alike', () => {
  const next = nextIndicator(stored, { ...stored, critical: true, legacyNote: 'changed', section: 'XX', findings: 'Note' })
  assert.equal(next.critical, true)
  assert.equal(next.findings, 'Note')
  // Other keys stay as stored.
  assert.equal(next.legacyNote, 'kept')
  assert.equal(next.section, undefined)
  // A setting left out of the request is removed.
  const { classification, ...withoutClass } = stored
  assert.equal(nextIndicator(stored, withoutClass).classification, undefined)
  // An empty note, an empty evidence list and a link's empty field are the same as unset ones.
  const same = (a, b) => assert.deepEqual(comparableSettings(a), comparableSettings(b))
  same(stored, { ...stored, findings: '', applicability: '' })
  same({ ...stored, questions: undefined, inputLinks: undefined }, stored)
  same(stored, { ...stored, responseInput: { active: true, source: 'confirmed' } })
  same({ ...stored, overallIncluded: undefined, pillarIncluded: false }, { ...stored, overallIncluded: false, pillarIncluded: false })
  assert.notDeepEqual(comparableSettings(stored), comparableSettings({ ...stored, critical: true }))
  assert.equal(comparableSettings(undefined), null)
})

test('saving a published version’s question settings changes the cycles using them and keeps archived ones', async () => {
  const { isolatedDatabase, seedPortal, selectUnit } = await import('./mysql.js')
  await isolatedDatabase()
  await seedPortal()
  const { query, transaction } = await import('../server/database.js')
  const { readCatalog } = await import('../server/catalog-store.js')
  const { writeQuestionRule, readQuestionRules, cycleQuestionRules } = await import('../server/question-assessment-store.js')
  const { applyCycleQuestions } = await import('../server/cycle-questionnaire.js')
  const { workspace } = await import('../server/workspace.js')

  const user = (rights) => ({ role: 'admin', rights, phone: '9000000109' })
  const admin = user(['frameworks', 'assessment', 'publish'])
  const save = (body, p = admin) =>
    workspace(p, { action: 'savePublishedAssessment', cycleId: 'initial', ...body })
  const rejects = (promise, status, pattern) =>
    assert.rejects(promise, (e) => e.status === status && (!pattern || pattern.test(e.message)))
  const [v] = await query(
    "SELECT v.* FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE f.code='samithi' AND v.version_no=1",
  )
  const [{ id: category }] = await query("SELECT id FROM category WHERE code='samithi'")
  const [entity] = await query(
    `SELECT d.entity_id AS id,d.parent_entity_id AS pillar FROM version_definition d JOIN master_entity m ON m.id=d.entity_id
    WHERE d.version_id=? AND m.entity_type='QUESTION' AND m.code='FV-01a'`,
    [v.id],
  )
  const catalogNow = () => transaction((q) => readCatalog(q, v))
  const question = (await catalogNow()).questions.find((x) => x.id === 'FV-01a')
  // Stored mappings read back in option code order.
  const rule = (outcome, text = 'Hold the activity weekly') => ({
    primary: 'self', method: 'direct', gateFailure: 'NF', groups: {},
    mapping: question.options
      .map((o) => ({ option: o.id, outcome: ['daily', 'every-week'].includes(o.id) ? 'F' : outcome }))
      .sort((a, b) => (a.option < b.option ? -1 : 1)),
    findings: [{ outcome: 'NF', text, action: 'Plan', owner: 'Convenor' }],
  })
  // The published version assesses FV-01a with a rule of its own.
  await query(
    `INSERT INTO indicator_setting(version_id,indicator_id,pillar_id,classification_code,critical,assess_indicator,include_in_pillar,include_in_overall,include_in_findings)
    VALUES (?,?,?,'C',0,1,1,1,1)`,
    [v.id, entity.id, entity.pillar],
  )
  await query(
    "INSERT INTO indicator_input(version_id,indicator_id,input_entity_id,active,source_selection,display_order,field_code) VALUES (?,?,?,1,'CONFIRMED',0,NULL)",
    [v.id, entity.id, entity.id],
  )
  await transaction((q) => writeQuestionRule(q, v.id, entity.id, rule('NF')))
  const [master] = await query('SELECT id FROM question_assessment_rule WHERE version_id=? AND question_id=? AND cycle_id IS NULL', [v.id, entity.id])

  // Three more cycles use the version: one with settings of its own, one archived, one draft.
  const cycle = async (code, status, questionnaire = {}, year) => {
    const { insertId } = await query(
      `INSERT INTO assessment_cycle(name,source_code,reference_start,reference_end,timezone,status,policy)
      VALUES (?,?,?,?,'Asia/Kolkata',?,?)`,
      ['Cycle ' + code, code, year + '-04-01', year + 1 + '-03-31', status, JSON.stringify({ questionnaire })],
    )
    await query('INSERT INTO cycle_framework(cycle_id,category_id,framework_id,version_id) VALUES (?,?,?,?)', [insertId, category, v.framework_id, v.id])
    return insertId
  }
  const own = await cycle('own', 'CLOSED', { samithi: { 'FV-01a': { settings: { critical: false, findings: 'Own note' } } } }, 1991)
  await transaction((q) => writeQuestionRule(q, v.id, entity.id, rule('NF', 'Own finding'), own, category))
  const old = await cycle('old', 'ARCHIVED', {}, 1993)
  const later = await cycle('later', 'DRAFT', { samithi: { 'FV-02a': { excluded: true } } }, 1995)
  const [{ id: initial }] = await query("SELECT AssessmentCycleID AS id FROM assessment_cycle WHERE source_code='initial'")
  // One submitted revision is assessed in the initial cycle, the other in the archived one.
  await transaction(async (q) => {
    await selectUnit(q, '9000000103', 'old')
    await q(
      "UPDATE assessment a JOIN stable_unit u ON u.id=a.unit_id SET a.cycle_id=? WHERE u.source_key='9000000103' AND a.cycle_id=?",
      [old, initial],
    )
  })
  const runs = {}
  for (const [name, id] of [['initial', initial], ['old', old]]) {
    const [revision] = await query(
      "SELECT r.id FROM assessment_revision r JOIN assessment a ON a.id=r.assessment_id WHERE a.cycle_id=? AND r.status='FROZEN' LIMIT 1",
      [id],
    )
    assert.ok(revision, name)
    const { insertId } = await query(
      "INSERT INTO evaluation_run(revision_id,version_id,engine_version,status,authoritative,reason) VALUES (?,?,'question-assessment-v1','COMPLETE',1,'Test run')",
      [revision.id, v.id],
    )
    await query(
      "INSERT INTO question_assessment_result(run_id,question_id,rule_id,outcome,processing_status,reason,reportable,show_findings) VALUES (?,?,?,'NF','ASSESSED','',1,1)",
      [insertId, entity.id, master.id],
    )
    runs[name] = insertId
  }
  const policies = async () =>
    Object.fromEntries((await query('SELECT AssessmentCycleID AS id,policy,lock_version FROM assessment_cycle')).map((r) => [r.id, r]))
  const effective = async (id, catalog) => {
    const [row] = await query('SELECT policy FROM assessment_cycle WHERE AssessmentCycleID=?', [id])
    const policy = typeof row.policy === 'string' ? JSON.parse(row.policy) : row.policy
    const rules = await transaction((q) => cycleQuestionRules(q, id, policy?.questionnaire || {}))
    return comparableSettings(applyCycleQuestions(catalog, rules.samithi || {}).questions.find((x) => x.id === 'FV-01a')?.indicator)
  }
  const before = await catalogNow()
  const prior = before.questions.find((x) => x.id === 'FV-01a').indicator
  const was = {
    own: await effective(own, before),
    old: await effective(old, before),
    later: await effective(later, before),
  }
  const storedBefore = await policies()
  const revision = Number(v.lock_version)
  const indicator = { ...prior, critical: true, findings: 'Weekly study circle', assessmentRule: rule('PF', 'Hold it every week') }
  const body = { editionId: v.id, revision, question: 'FV-01a', indicator }

  // Refused: without publishing permission or the permission for each changed part; stale,
  // draft, missing, unchanged, unusable and rule-removing changes.
  await rejects(save(body, user(['frameworks', 'assessment'])), 403)
  await rejects(save(body, user(['assessment', 'publish'])), 403)
  await rejects(save(body, user(['frameworks', 'publish'])), 403)
  await rejects(save({ ...body, revision: revision - 1 }), 409)
  await rejects(save({ ...body, question: 'missing' }), 404)
  await rejects(save({ ...body, indicator: prior }), 400, /unchanged/)
  await rejects(save({ ...body, indicator: { ...indicator, classification: 'Z' } }), 400)
  await rejects(save({ ...body, indicator: { ...indicator, critical: 'yes' } }), 400)
  await rejects(save({ ...body, indicator: { ...indicator, assessmentRule: { ...rule('PF'), primary: 'missing' } } }), 400)
  const withoutRule = { ...indicator, assessmentRule: undefined }
  await rejects(save({ ...body, indicator: withoutRule }), 400, /keeps its fulfilment rule/)
  const { insertId: draft } = await query(
    "INSERT INTO framework_version(framework_id,version_no,translation_release_id,status) VALUES (?,NULL,?,'DRAFT')",
    [v.framework_id, v.translation_release_id],
  )
  await rejects(save({ ...body, editionId: draft }), 400)
  await query('DELETE FROM framework_version WHERE id=?', [draft])

  // Saving first names the cycles it changes, supersedes and keeps.
  await assert.rejects(save(body), (e) => {
    assert.equal(e.status, 409)
    assert.equal(e.confirmRequired, true)
    assert.deepEqual(e.cycles, ['Initial assessment cycle', 'Cycle later'])
    assert.deepEqual(e.superseding, ['Initial assessment cycle'])
    assert.deepEqual(e.kept, ['Cycle old'])
    assert.match(e.message, /^Version 1 is published\. Initial assessment cycle and Cycle later use these settings for FV-01a/)
    return true
  })
  assert.deepEqual(await policies(), storedBefore)
  const saved = await save({ ...body, confirmPublished: true })
  assert.deepEqual(saved.cycles, ['Initial assessment cycle', 'Cycle later'])
  assert.deepEqual(saved.kept, ['Cycle old'])
  assert.equal(saved.superseded, 1)
  assert.equal(saved.revision, revision + 1)

  // The version has the new settings; its rule keeps its id.
  const after = await catalogNow()
  const changed = after.questions.find((x) => x.id === 'FV-01a').indicator
  assert.equal(changed.critical, true)
  assert.equal(changed.findings, 'Weekly study circle')
  assert.deepEqual(changed.assessmentRule, rule('PF', 'Hold it every week'))
  const [rules] = await query('SELECT COUNT(*) AS n FROM question_assessment_rule WHERE version_id=? AND question_id=? AND cycle_id IS NULL', [v.id, entity.id])
  assert.equal(Number(rules.n), 1)
  assert.equal((await transaction((q) => readQuestionRules(q, v.id))).find((r) => r.entity === entity.id).id, master.id)
  for (const x of before.questions)
    if (x.id !== 'FV-01a') assert.deepEqual(after.questions.find((y) => y.id === x.id), x, x.id)
  const withoutSettings = ({ indicator, ...rest }) => rest
  assert.deepEqual(
    withoutSettings(after.questions.find((x) => x.id === 'FV-01a')),
    withoutSettings(before.questions.find((x) => x.id === 'FV-01a')),
  )

  // The initial cycle's run is superseded; the draft cycle takes the new settings.
  const [initialRun] = await query('SELECT engine_version,authoritative FROM evaluation_run WHERE id=?', [runs.initial])
  assert.deepEqual({ ...initialRun }, { engine_version: 'question-assessment-v1:superseded', authoritative: 0 })
  assert.deepEqual(await effective(later, after), comparableSettings(changed))
  // The cycle with settings of its own is untouched.
  assert.deepEqual(await effective(own, after), was.own)
  const storedAfter = await policies()
  assert.deepEqual(storedAfter[own], storedBefore[own])
  assert.deepEqual(storedAfter[later], storedBefore[later])
  // The archived cycle keeps its settings and results, which keep the rule they used.
  assert.deepEqual(await effective(old, after), was.old)
  assert.equal(storedAfter[old].lock_version, storedBefore[old].lock_version + 1)
  const [oldRun] = await query('SELECT engine_version,authoritative FROM evaluation_run WHERE id=?', [runs.old])
  assert.deepEqual({ ...oldRun }, { engine_version: 'question-assessment-v1', authoritative: 1 })
  const [copy] = await query('SELECT id FROM question_assessment_rule WHERE version_id=? AND question_id=? AND cycle_id=?', [v.id, entity.id, old])
  const [result] = await query('SELECT rule_id FROM question_assessment_result WHERE run_id=?', [runs.old])
  assert.equal(result.rule_id, copy.id)
  const [guidance] = await query('SELECT finding_text FROM question_assessment_guidance WHERE rule_id=?', [copy.id])
  assert.equal(guidance.finding_text, 'Hold the activity weekly')

  // The change is recorded for the framework and each affected cycle.
  const [event] = await query("SELECT details FROM audit_event WHERE action_code='savePublishedAssessment' ORDER BY id DESC LIMIT 1")
  const details = typeof event.details === 'string' ? JSON.parse(event.details) : event.details
  assert.deepEqual(details.detail.changed, ['assessmentRule', 'findings', 'critical'])
  const cycleEvents = await query(
    "SELECT action_code,object_id FROM audit_event WHERE object_type='CYCLE' AND action_code LIKE 'Master assessment settings%' ORDER BY id",
  )
  assert.deepEqual(cycleEvents.map((e) => [e.action_code, e.object_id]), [
    ['Master assessment settings changed', 'initial'],
    ['Master assessment settings changed', 'later'],
    ['Master assessment settings kept', 'old'],
  ])

  // Changing it back leaves the archived cycle as it is, now that its own settings match.
  const back = await save({
    editionId: v.id, revision: revision + 1, question: 'FV-01a',
    indicator: { ...changed, critical: false, findings: '', assessmentRule: rule('NF') }, confirmPublished: true,
  })
  assert.deepEqual(back.kept, [])
  assert.deepEqual(await effective(old, await catalogNow()), was.old)
})
