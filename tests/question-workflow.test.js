import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { requestIntent } from '../src/request-key.js'
import { strFromU8, unzipSync } from 'fflate'
import { isolatedDatabase } from './mysql.js'
import { query, transaction } from '../server/database.js'
import { once, expireReceipts } from '../server/idempotency.js'
import { issue, applyCardEdit, clearedValue, fieldPage, matches } from '../src/framework.js'
import { applyCycleQuestions } from '../src/data/cycle-questionnaire.js'
import {
  appendSubmission,
  submissionSheets,
  workbookBytes,
} from '../src/submission-workbook.js'
import { questionnaireUI } from '../src/data/questionnaire-ui.js'
import { languages } from '../src/data/catalog.js'

test('failed work rolls back and concurrent retries return one committed reference', async () => {
  await isolatedDatabase()
  execFileSync(process.execPath, ['scripts/install-question-assessment.js'])
  const refs = await query(
    "SELECT DISTINCT referenced_table_name AS name FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND table_name='idempotency_record' AND referenced_table_name IS NOT NULL",
  )
  for (const table of [
    'assessment_revision',
    'framework_version',
    'question_assessment_batch',
    'snapshot_import',
    'organisation_capture',
    'organisation_capture_review',
  ])
    assert.ok(
      refs.some((r) => r.name === table),
      table + ' needs a foreign key',
    )

  await query("INSERT INTO app_user(external_subject) VALUES ('tester')")
  const request = {
    action: 'captureOrganisation',
    requestKey: 'intent',
    targetCycleId: 'cycle',
  }
  let attempts = 0
  async function execute(fail) {
    attempts++
    return transaction(async (q) => {
      const row = await q(
        "INSERT INTO organisation_capture_review(created_by,captured_at,source_mode,source_path,unit_count) SELECT id,UTC_TIMESTAMP(),'sample','test',0 FROM app_user WHERE external_subject='tester'",
      )
      if (fail) throw Error('Interrupted before commit')
      return { id: row.insertId, value: row.insertId }
    })
  }
  const run = (body, fail = false) =>
    once(
      'tester',
      body,
      () => execute(fail),
      (_, id) => id,
    )
  await assert.rejects(run(request, true), /Interrupted/)
  assert.deepEqual(await query('SELECT actor_id FROM idempotency_record'), [])
  assert.deepEqual(
    await query('SELECT id FROM organisation_capture_review'),
    [],
  )
  const ids = await Promise.all(Array.from({ length: 5 }, () => run(request)))
  assert.equal(new Set(ids).size, 1)
  assert.equal(
    await run({
      targetCycleId: 'cycle',
      action: request.action,
      requestKey: request.requestKey,
    }),
    ids[0],
  )
  await assert.rejects(run({ ...request, targetCycleId: 'different' }), {
    status: 409,
  })
  assert.equal(attempts, 2)
  const [row] = await query(
    'SELECT capture_review_id,response_json FROM idempotency_record',
  )
  assert.equal(row.capture_review_id, ids[0])
  assert.equal(row.response_json, null)
  await expireReceipts(query)
  assert.equal(
    (await query('SELECT actor_id FROM idempotency_record')).length,
    1,
  )
  await query(
    'UPDATE idempotency_record SET completed_at=UTC_TIMESTAMP()-INTERVAL 91 DAY',
  )
  await expireReceipts(query)
  assert.deepEqual(await query('SELECT actor_id FROM idempotency_record'), [])
  assert.equal(
    (await query('SELECT id FROM organisation_capture_review')).length,
    1,
  )
})

const question = {
  id: 'when',
  section: 'p',
  label: { en: 'Activity date' },
  type: 'date',
  required: true,
  maxField: 'end',
}
const catalog = {
  sections: [{ id: 'p', kind: 'pillar', label: { en: 'Activities' } }],
  questions: [question],
  indicators: [],
}
test('cycle answer overrides, linked limits and clearing share one validation path', () => {
  const source = { data: {} }
  const [q] = applyCycleQuestions(catalog, {
    when: { answerOptions: { unknown: true, applicable: true } },
  }).questions
  assert.equal(
    issue(q, '2026-08-02', source, { end: '2026-08-01' }),
    'This date exceeds its corresponding limit.',
  )
  assert.equal(issue(q, '2026-08-01', source, { end: '2026-08-01' }), '')
  assert.equal(issue(q, { unknown: true }, source), '')
  assert.equal(
    issue(question, { unknown: true }, source),
    'Choose an available response.',
  )
  assert.equal(issue(q, { notApplicable: true }, source), '')
  const form = {
    answers: { when: '2026-08-01' },
    edits: { when: true },
    skipped: ['when'],
    source,
  }
  applyCardEdit(form, catalog, q, { action: 'clear' }, true)
  assert.equal(form.answers.when, null)
  assert.deepEqual(form.edits, {})
  assert.deepEqual(form.skipped, [])
  assert.equal(issue(q, null, source, {}, false), '')
  assert.equal(issue(q, null, source), 'Please enter a response.')
  for (const { id } of languages)
    assert.deepEqual(
      Object.keys(questionnaireUI[id]),
      Object.keys(questionnaireUI.en),
    )
})

test('clear keeps applicable field identities and blank editor rows without saving extra records', () => {
  const source = { data: {} }
  const fields = [
    { id: 'conducted', type: 'text' },
    { id: 'frequency', type: 'number', when: { id: 'conducted', values: ['yes'] } },
    { id: 'notes', type: 'text' },
  ]
  const entered = { conducted: 'yes', frequency: 4, notes: 'Weekly meeting' }
  const grouped = { id: 'activities', section: 'p', type: 'group', fields }
  const cleared = clearedValue(grouped, source, entered)
  const shown = fields.filter(field => matches(field.when, cleared, source))
  assert.equal(shown[fieldPage(fields, shown, 'notes')].id, 'notes')
  assert.equal(shown[fieldPage(fields, shown, 'frequency')].id, 'notes')
  for (const question of [{ ...grouped, allowAddRecords: true }, { ...grouped, type: 'records' }]) {
    const rows = [entered, entered]
    assert.deepEqual(clearedValue(question, source, rows), [cleared, cleared])
    const form = { answers: { activities: rows }, edits: { activities: true }, source }
    applyCardEdit(form, { ...catalog, questions: [question] }, question, { action: 'clear' })
    assert.deepEqual(form.answers.activities, question.type === 'records' ? [] : cleared)
  }
})

test('Excel includes recorded responses and grade explanations for each revision as text', () => {
  const sheets = submissionSheets()
  const submission = {
    catalog,
    header: { cycleName: 'Annual', unitName: '=literal & text', revisionNo: 2 },
    record: { answers: { when: '2026-08-01' }, source: { data: {} } },
    outcomes: [
      {
        target: 'when',
        stage: 'Question',
        outcome: 'Fulfilled',
        reason: 'Within period',
      },
      {
        target: 'p',
        stage: 'PILLAR',
        outcome: 'A',
        reason: 'All configured indicators fulfilled',
      },
      {
        target: 'unit',
        stage: 'OVERALL',
        outcome: 'B',
        reason: 'Recorded overall explanation',
      },
    ],
  }
  appendSubmission(sheets, submission)
  appendSubmission(sheets, {
    ...submission,
    header: { ...submission.header, unitName: 'Second unit' },
    outcomes: [],
  })
  const files = unzipSync(workbookBytes(sheets))
  for (const [i, expected] of [
    '2026-08-01',
    'All configured indicators fulfilled',
    'Recorded overall explanation',
  ].entries()) {
    const xml = strFromU8(files['xl/worksheets/sheet' + (i + 1) + '.xml'])
    assert.ok(xml.includes(expected))
    assert.ok(xml.includes('=literal &amp; text'))
    assert.ok(xml.includes('No recorded outcome'))
    assert.ok(!xml.includes('<f>'))
  }
  // Grades can be withheld while question outcomes are shown.
  const graded = submissionSheets()
  appendSubmission(graded, { ...submission, outcomes: submission.outcomes.slice(0, 1), canEvaluate: true, canGrade: false })
  assert.ok(graded[0].rows.slice(1).some((r) => r.at(-2) === 'Fulfilled'))
  assert.ok(graded[1].rows.slice(1).every((r) => r.at(-2) === 'Outcome access restricted'))
  assert.equal(graded[2].rows[1].at(-2), 'Outcome access restricted')
  // Grades not yet finalised are marked as drafts.
  const drafts = submissionSheets()
  appendSubmission(drafts, { ...submission, outcomes: submission.outcomes.map((o) => (o.stage === 'Question' ? o : { ...o, draft: true })) })
  assert.ok(drafts[0].rows.slice(1).some((r) => r.at(-2) === 'Fulfilled'))
  assert.ok(drafts[1].rows.slice(1).some((r) => r.at(-2) === 'A (draft)'))
  assert.equal(drafts[2].rows[1].at(-2), 'B (draft)')
})

test('the pillar sheet lists a unit profile section only where it was graded, in the form order', () => {
  const sectioned = {
    sections: [
      { id: 'pr', kind: 'profile', label: { en: 'Unit profile' } },
      { id: 'p1', kind: 'pillar', label: { en: 'Pillar one' } },
      { id: 'p2', kind: 'pillar', label: { en: 'Pillar two' } },
    ],
    questions: [],
  }
  const base = { catalog: sectioned, header: { cycleName: 'Annual', unitName: 'Unit' }, record: { answers: {}, source: { data: {} } } }
  const rows = (outcomes) => {
    const sheets = submissionSheets()
    appendSubmission(sheets, { ...base, outcomes, canEvaluate: true })
    return sheets[1].rows.slice(1).map((r) => [r.at(-3), r.at(-2)])
  }
  assert.deepEqual(rows([{ target: 'p1', stage: 'PILLAR', outcome: 'A' }]), [['Pillar one', 'A'], ['Pillar two', 'No recorded outcome']])
  assert.deepEqual(rows([{ target: 'p2', stage: 'PILLAR', outcome: 'B' }, { target: 'pr', stage: 'PILLAR', outcome: 'A' }]), [
    ['Unit profile', 'A'], ['Pillar one', 'No recorded outcome'], ['Pillar two', 'B'],
  ])
})

test('browser retries retain one key while a new intentional manual run gets its own key', async () => {
  const request = { action: 'runQuestionAssessment', cycleId: 'demo' }
  const [a, b] = await Promise.all([
    requestIntent(request),
    requestIntent({ cycleId: 'demo', action: request.action }),
  ])
  assert.equal(a.key, b.key)
  b.finish()
  assert.notEqual((await requestIntent(request)).key, a.key)
  const frozen = {
    action: 'submit',
    cycleId: 'demo',
    unit: 'unit',
    revision: 4,
  }
  const initial = await requestIntent(frozen)
  initial.finish()
  assert.equal((await requestIntent(frozen)).key, initial.key)
  assert.notEqual(
    (await requestIntent({ ...frozen, revision: 5 })).key,
    initial.key,
  )
})
