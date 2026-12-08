import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evidenceInputs,
  configuredEvidenceInputs,
  evaluateQuestion,
  frozenEvidence,
  ruleError,
} from '../src/data/question-assessment.js'
import { responseSources } from '../src/data/evidence-source.js'
import { validateCycleQuestions } from '../server/cycle-questionnaire.js'
import { validateCatalog } from '../server/definitions.js'
import { baseline } from '../server/fixtures.js'
import { isolatedDatabase, seedPortal } from './mysql.js'
import { query, transaction } from '../server/database.js'
import {
  writeCatalog,
  readCatalog,
  clearDraft,
} from '../server/catalog-store.js'
import { questionOutcomes } from '../server/question-assessment-job.js'
import {
  applyCycleQuestions,
  defaultIndicatorSettings,
} from '../src/data/cycle-questionnaire.js'
import { workspace } from '../server/workspace.js'
import { calculateRecords } from '../src/data/record-calculation.js'

const rule = {
  primary: 'self',
  method: 'value',
  gateFailure: 'NF',
  mapping: [],
  findings: [],
  groups: {},
}
const row = (op, value, input = 'self') => ({
  input,
  op,
  values: [value],
  count: 1,
})
const group = (...rows) => ({ rows, join: 'all', min: 1 })
const inputs = [
  { key: 'self', type: 'number' },
  { key: 'active', type: 'text' },
]
const numeric = {
  ...rule,
  groups: {
    applies: group(row('eq', 'Yes', 'active')),
    full: group(row('ge', '8')),
    partial: group(row('ge', '3')),
  },
}
test('one evaluator distinguishes all five outcomes, zero, unknown applicability and missing evidence', () => {
  for (const [self, active, expected] of [
    [8, 'Yes', 'F'],
    [3, 'Yes', 'PF'],
    [0, 'Yes', 'NF'],
    [undefined, 'No', 'NA'],
    [8, '', 'UA'],
    [{ conflict: true }, 'Yes', 'UA'],
    [null, 'Yes', 'UA'],
  ])
    assert.equal(
      evaluateQuestion(numeric, inputs, { self, active }).outcome,
      expected,
    )
  assert.equal(
    evaluateQuestion(undefined, inputs, {}).outcome,
    'CONFIGURATION_ERROR',
  )
})
test('selection and date methods enforce mappings, reachable counts, inclusive ranges and unknown values', () => {
  const options = ['a', 'b', 'c'].map((id) => ({ id }))
  const direct = {
    ...rule,
    method: 'direct',
    mapping: options.map((o, i) => ({
      option: o.id,
      outcome: ['F', 'PF', 'NF'][i],
    })),
  }
  const choice = [{ key: 'self', type: 'choice', options }]
  assert.equal(
    evaluateQuestion(direct, choice, { self: { selection: 'c' } }).outcome,
    'NF',
  )
  assert.equal(
    evaluateQuestion(direct, choice, { self: 'retired' }).outcome,
    'UA',
  )
  assert.ok(ruleError({ ...direct, mapping: direct.mapping.slice(1) }, choice))
  const multi = [{ key: 'self', type: 'multi', options, max: 2 }]
  const matches = { input: 'self', op: 'count', values: ['a', 'b'], count: 2 }
  const multiRule = {
    ...rule,
    method: 'multi',
    groups: { full: group(matches) },
  }
  assert.equal(
    evaluateQuestion(multiRule, multi, { self: ['b', 'a'] }).outcome,
    'F',
  )
  assert.equal(evaluateQuestion(multiRule, multi, { self: [] }).outcome, 'UA')
  assert.ok(
    ruleError(
      { ...multiRule, groups: { full: group({ ...matches, count: 3 }) } },
      multi,
    ),
  )
  const dates = [{ key: 'self', type: 'date' }]
  const dateRule = {
    ...rule,
    groups: {
      full: group({
        input: 'self',
        op: 'between',
        values: ['2025-01-01', '2025-01-31'],
      }),
    },
  }
  assert.equal(
    evaluateQuestion(dateRule, dates, { self: '2025-01-31' }).outcome,
    'F',
  )
  assert.equal(
    evaluateQuestion(dateRule, dates, { self: '2025-02-31' }).outcome,
    'UA',
  )
})
test('multi-selection rules distinguish qualifying counts, exact sets, explicit absence and missing or invalid selections', () => {
  const options = ['a', 'b', 'c', 'd', 'none'].map((id) => ({
    id,
    exclusive: id === 'none',
  }))
  const inputs = [{ key: 'self', type: 'multi', options, min: 2, max: 3 }]
  const make = (op, values, extra = {}) => ({
    input: 'self',
    op,
    values,
    ...extra,
  })
  const rules = {
    ...rule,
    method: 'multi',
    resolution: 'unique',
    groups: {
      full: group(make('all', ['a', 'b'])),
      partial: group(make('exact', ['a', 'b'], { count: 1 })),
      fail: group(make('none', ['a', 'b'])),
    },
  }
  const check = (r, response) =>
    evaluateQuestion(r, inputs, { self: response }).outcome
  assert.equal(ruleError(rules, inputs), '')
  for (const [response, outcome] of [
    [['a', 'b', 'c'], 'F'],
    [['b', 'd'], 'PF'],
    [['c', 'd'], 'NF'],
    [['none'], 'NF'],
    [[], 'UA'],
    [['a'], 'UA'],
    [['none', 'a'], 'UA'],
    [['a', 'a'], 'UA'],
    [['retired', 'd'], 'UA'],
  ])
    assert.equal(check(rules, response), outcome)
  for (const [op, extra, response, expected] of [
    ['sameSet', {}, ['a', 'b'], 'F'],
    ['sameSet', {}, ['a', 'b', 'c'], 'NF'],
    ['atMost', { count: 1 }, ['b', 'd'], 'F'],
    ['countRange', { count: 1, upper: 2 }, ['a', 'b', 'c'], 'F'],
    ['countRange', { count: 1, upper: 2 }, ['c', 'd'], 'NF'],
  ]) {
    const r = { ...rules, groups: { full: group(make(op, ['a', 'b'], extra)) } }
    assert.equal(ruleError(r, inputs), '')
    assert.equal(check(r, response), expected)
  }
  const clash = {
    ...rules,
    groups: { ...rules.groups, fail: group(make('any', ['a'])) },
  }
  assert.match(ruleError(clash, inputs), /overlap|covers/)
  assert.equal(check(clash, ['a', 'b']), 'CONFIGURATION_ERROR')
  assert.equal(check({ ...clash, resolution: 'first' }, ['a', 'b']), 'F')
  assert.equal(check(clash, ['c', 'd']), 'CONFIGURATION_ERROR')
})
test('calculated inputs use configured denominators, numeric mappings and frozen reference dates', () => {
  const numericInputs = [
    { key: 'self', type: 'number' },
    { key: 'total', type: 'number' },
  ]
  const make = (measure, threshold) => ({
    ...rule,
    resolution: 'unique',
    measure,
    groups: {
      full: group(row('ge', threshold, 'measure')),
      fail: group(row('lt', threshold, 'measure')),
    },
  })
  const ratio = make({ kind: 'percentage', denominator: 'total' }, '50')
  assert.equal(ruleError(ratio, numericInputs), '')
  const result = (r, inputs, values) =>
    evaluateQuestion(r, inputs, values).outcome
  for (const [self, total, expected] of [
    [3, 6, 'F'],
    [0, 6, 'NF'],
    [1, 0, 'UA'],
    [4, 3, 'UA'],
    [null, 2, 'UA'],
    [-1, 2, 'UA'],
  ])
    assert.equal(result(ratio, numericInputs, { self, total }), expected)
  const date = make({ kind: 'elapsed' }, '46')
  const dates = [{ key: 'self', type: 'date' }]
  assert.equal(
    result(date, dates, { self: '2026-10-15', referenceEnd: '2026-11-30' }),
    'F',
  )
  assert.equal(
    result(date, dates, { self: '2026-10-16', referenceEnd: '2026-11-30' }),
    'NF',
  )
  assert.equal(result(date, dates, { self: '2026-10-15' }), 'UA')
  const mapped = make(
    {
      kind: 'optionValue',
      values: [
        { option: 'w', value: '4' },
        { option: 'm', value: '1' },
      ],
    },
    '2',
  )
  const choices = [
    { key: 'self', type: 'choice', options: [{ id: 'w' }, { id: 'm' }] },
  ]
  assert.equal(ruleError(mapped, choices), '')
  assert.equal(result(mapped, choices, { self: 'w' }), 'F')
  assert.equal(result(mapped, choices, { self: 'm' }), 'NF')
  const num = [{ key: 'self', type: 'number', min: 0 }]
  const gap = {
    ...rule,
    resolution: 'unique',
    groups: { full: group(row('ge', '4')), fail: group(row('le', '2')) },
  }
  assert.match(ruleError(gap, num), /No outcome covers.*3/)
  assert.equal(result(gap, num, { self: 3 }), 'CONFIGURATION_ERROR')
})
test('typed source options use stable IDs and frozen availability; explicit exclusion takes precedence', () => {
  const points = [
    {
      id: 'kind',
      dataType: 'multi',
      path: 'kind',
      options: [{ id: 'a' }, { id: 'b' }],
    },
    { id: 'enabled', dataType: 'boolean', path: 'enabled' },
  ]
  const inputs = evidenceInputs(
    null,
    { dataPoints: ['kind', 'enabled'] },
    { dataPoints: points, questions: [] },
  )
  assert.deepEqual(
    inputs.map((i) => i.type),
    ['multi', 'choice'],
  )
  const source = {
    data: { kind: ['b'], enabled: false },
    period: { to: '2026-11-30' },
  }
  assert.deepEqual(frozenEvidence(inputs, { source }), {
    'p/kind': ['b'],
    'p/enabled': 'false',
    referenceEnd: '2026-11-30',
  })
  assert.equal(
    frozenEvidence(inputs, { source: { ...source, status: 'failed' } })[
      'p/kind'
    ],
    undefined,
  )
  const r = {
    ...numeric,
    groups: {
      ...numeric.groups,
      applies: group({ input: 'active', op: 'applicable', values: [] }),
    },
  }
  assert.equal(
    evaluateQuestion(
      r,
      [
        { key: 'self', type: 'number' },
        { key: 'active', type: 'text' },
      ],
      { active: { notApplicable: true } },
    ).outcome,
    'NA',
  )
})

test('a grouped numeric response can use its sibling as the denominator and respect the fixed cycle end', () => {
  const owner = {
    id: 'profile',
    type: 'group',
    fields: [
      { id: 'active', type: 'number' },
      { id: 'total', type: 'number' },
    ],
  }
  const definitions = evidenceInputs(
    owner,
    { responseInput: { field: 'active' } },
    { questions: [owner] },
  )
  const values = frozenEvidence(
    definitions,
    {
      answers: { profile: { active: 3, total: 12 } },
      source: { period: { to: '2025-12-31' } },
    },
    '2026-03-31',
  )
  assert.deepEqual(values, {
    self: 3,
    'f/profile/total': 12,
    referenceEnd: '2026-03-31',
  })
  const calculated = {
    ...rule,
    resolution: 'unique',
    measure: { kind: 'percentage', denominator: 'f/profile/total' },
    groups: {
      full: group(row('ge', '25', 'measure')),
      fail: group(row('lt', '25', 'measure')),
    },
  }
  assert.equal(evaluateQuestion(calculated, definitions, values).outcome, 'F')
})

test('category-specific rules use the options available in that cycle editor and worker', () => {
  const owner = {
    id: 'q',
    section: 'p',
    type: 'choice',
    options: [{ id: 'a' }, { id: 'b' }],
    indicator: defaultIndicatorSettings,
  }
  const master = { sections: [{ id: 'p' }], questions: [owner], indicators: [] }
  const mapping = {
    ...rule,
    method: 'direct',
    mapping: [{ option: 'a', outcome: 'F' }],
  }
  const cycle = applyCycleQuestions(master, {
    q: {
      choices: [{ path: [], disabled: ['b'] }],
      settings: { assessmentRule: mapping },
    },
  })
  const q = cycle.questions[0]
  const inputs = evidenceInputs(q, q.indicator, cycle)
  assert.deepEqual(
    inputs[0].options.map((o) => o.id),
    ['a'],
  )
  assert.equal(
    evaluateQuestion(q.indicator.assessmentRule, inputs, { self: 'a' }).outcome,
    'F',
  )
  assert.ok(ruleError(mapping, evidenceInputs(owner, owner.indicator, master)))
})
test('evidence source choices respect the selected field, source mapping and edit provenance', () => {
  const catalog = { dataPoints: [{ id: 'members', path: 'membership.count' }] }
  const question = { id: 'activity', type: 'group', fields: [
    { id: 'held', type: 'choice' },
    { id: 'members', type: 'number', dataPoint: 'members' },
    { id: 'total', type: 'number', totalOf: ['members'] },
  ] }
  assert.deepEqual(responseSources(question, 'held', catalog), ['confirmed', 'manual'])
  assert.deepEqual(responseSources(question, 'members', catalog), ['confirmed', 'original'])
  assert.deepEqual(responseSources(question, 'total', catalog), ['confirmed', 'derived'])
  assert.deepEqual(responseSources(question, '', catalog), ['confirmed'])
  assert.deepEqual(responseSources({ ...question, type: 'records' }, 'total', catalog), ['confirmed'])
  assert.deepEqual(responseSources({ ...question, source: 'activity' }, 'held', catalog),
    ['confirmed', 'original'])
  const editable = { type: 'number', source: 'count', sourceMode: 'prefill' }
  assert.deepEqual(responseSources(editable, '', catalog), ['confirmed', 'original', 'manual'])
  assert.deepEqual(responseSources({ ...editable, readOnly: true }, '', catalog), ['confirmed', 'original'])
  assert.deepEqual(responseSources(question, 'members', { dataPoints: [{ ...catalog.dataPoints[0], active: false }] }), ['confirmed'])
  const settings = { responseInput: { field: 'members', source: 'original' } }
  assert.deepEqual(configuredEvidenceInputs(question, settings, catalog).map(i => i.key), ['self'])
})

test('framework validation rejects incompatible own and linked evidence and permits legacy repair', () => {
  const catalog = structuredClone(baseline)
  const q = catalog.questions.find(q => q.type === 'choice' && !q.source && !q.dataPoint)
  q.indicator = { classification: 'C', questions: [], responseInput: { source: 'derived' } }
  assert.throws(() => validateCatalog(catalog, null), /Calculated field is unavailable/)
  const prior = structuredClone(catalog)
  validateCatalog(catalog, prior)
  assert.throws(() => validateCatalog(catalog, prior, true), /Calculated field is unavailable/)
  q.indicator.responseInput.source = 'confirmed'
  validateCatalog(catalog, prior)
  const other = catalog.questions.find(candidate => candidate.id !== q.id)
  other.indicator = { classification: 'C', questions: [q.id], inputLinks: { [q.id]: { source: 'original' } } }
  assert.throws(() => validateCatalog(catalog, prior), /Original source is unavailable/)
  other.indicator.inputLinks[q.id].source = 'confirmed'
  validateCatalog(catalog, prior, true)
})

test('cycle validation catches incompatible sources inherited from an older framework', () => {
  const catalog = structuredClone(baseline)
  const question = catalog.questions.find(q => q.type === 'number' && !q.source && !q.dataPoint)
  question.indicator = { ...question.indicator, evaluationEnabled: true, questions: [],
    responseInput: { source: 'original' }, assessmentRule: rule }
  assert.throws(() => validateCycleQuestions(catalog, {}, false), /Original source requires an active Sai Connect mapping/)
})

test('original, confirmed and skipped evidence are resolved from the submitted record', () => {
  const q = { id: 'members', type: 'number', source: 'members' }
  const catalog = { questions: [q], dataPoints: [] },
    record = { answers: { members: 12 }, source: { data: { members: 10 } } }
  for (const [source, expected] of [
    ['confirmed', 12],
    ['original', 10],
    ['manual', undefined],
  ]) {
    const definitions = evidenceInputs(
      q,
      { responseInput: { source } },
      catalog,
    )
    assert.equal(frozenEvidence(definitions, record).self, expected)
    assert.equal(
      frozenEvidence(definitions, { ...record, skipped: ['members'] }).self,
      undefined,
    )
  }
})
test('required roster percentages use the pinned position list and require one known status per applicable position', () => {
  const q = {
    id: 'positions',
    fixedRowsBy: 'position',
    initialRows: ['a', 'b', 'c'].map((position) => ({ position })),
    fields: [
      {
        id: 'position',
        type: 'choice',
        options: [{ id: 'a' }, { id: 'b' }, { id: 'c', active: false }],
      },
      {
        id: 'status',
        type: 'choice',
        options: [{ id: 'active' }, { id: 'vacant' }],
      },
    ],
  }
  const run = (entries) =>
    calculateRecords(
      { operation: 'rosterPercentage', filter: 'status', option: 'active' },
      q,
      {
        answers: {
          positions: entries.map(([position, status]) => ({
            position,
            status,
          })),
        },
      },
    )
  assert.equal(
    run([
      ['a', 'active'],
      ['b', 'vacant'],
      ['c', 'active'],
    ]),
    50,
  )
  assert.equal(run([['a', 'active']]), undefined)
  assert.equal(
    run([
      ['a', 'active'],
      ['b', null],
    ]),
    undefined,
  )
  assert.equal(
    run([
      ['a', 'active'],
      ['a', 'active'],
      ['b', 'vacant'],
    ]),
    undefined,
  )
  assert.equal(
    run([
      ['a', 'vacant'],
      ['b', 'vacant'],
    ]),
    0,
  )
})

test('repeatable-record evidence distinguishes empty, filtered and incomplete records', () => {
  const q = { id: 'activities' }
  const spec = { filter: 'kind', option: 'meeting', field: 'members' }
  const run = (operation, rows) =>
    calculateRecords({ ...spec, operation }, q, {
      answers: { activities: rows },
    })
  const rows = [
    { kind: 'meeting', members: 0 },
    { kind: 'meeting', members: 8 },
    { kind: 'visit', members: 7 },
  ]
  assert.equal(run('count', rows), 2)
  assert.equal(run('sum', rows), 8)
  assert.equal(run('average', rows), 4)
  assert.equal(run('percentage', rows), 200 / 3)
  assert.equal(run('count', []), 0)
  assert.equal(run('percentage', []), undefined)
  assert.equal(run('count', undefined), undefined)
  assert.equal(run('count', [{ kind: [] }]), undefined)
  assert.equal(run('sum', [{ kind: 'meeting' }]), undefined)
})

test('MariaDB job is post-close, revision-specific, idempotent and uses stored rules and a frozen answer', async () => {
  await isolatedDatabase()
  await seedPortal()
  const [v] = await query(
    `SELECT v.* FROM framework_version v JOIN assessment a ON a.version_id=v.id JOIN assessment_revision r ON r.assessment_id=a.id WHERE r.status='FROZEN' LIMIT 1`,
  )
  const [rev] = await query(
    "SELECT r.id FROM assessment_revision r JOIN assessment a ON a.id=r.assessment_id WHERE a.version_id=? AND r.status='FROZEN'",
    [v.id],
  )
  const policy = {
    ...rule,
    method: 'direct',
    mapping: ['rural', 'semiUrban', 'urban'].map((option) => ({
      option,
      outcome: 'F',
    })),
  }
  // The test edition represents a published rule configured before capture.
  await transaction(async (q) => {
    const c = await readCatalog(q, v)
    const owner = c.questions.find((item) => item.id === 'PR-GEOGRAPHY')
    owner.indicator = {
      ...defaultIndicatorSettings,
      questions: [],
      assessmentRule: policy,
    }
    // Persist assessment rows via the regular catalogue writer on a separate draft,
    // then copy its policy into this fixture's already pinned edition.
    const draft = await q(
      "INSERT INTO framework_version(framework_id,version_no,translation_release_id,status) VALUES(?,NULL,?,'DRAFT')",
      [v.framework_id, v.translation_release_id],
    )
    await writeCatalog(q, draft.insertId, c)
    const [saved] = await q('SELECT * FROM framework_version WHERE id=?', [
      draft.insertId,
    ])
    const loaded = (await readCatalog(q, saved)).questions.find(
      (item) => item.id === owner.id,
    ).indicator.assessmentRule
    assert.deepEqual(loaded, policy)
    const { readQuestionRules, writeQuestionRule } =
      await import('../server/question-assessment-store.js')
    const [entry] = await readQuestionRules(q, draft.insertId)
    await writeQuestionRule(q, v.id, entry.entity, loaded)
    const explicit = {
      ...rule,
      resolution: 'unique',
      measure: {
        kind: 'optionValue',
        values: [
          { option: 'a', value: '1' },
          { option: 'b', value: '3' },
        ],
      },
      groups: {
        full: group(row('ge', '2', 'measure')),
        fail: group(row('lt', '2', 'measure')),
      },
    }
    const testCycle = await q(
      'SELECT cycle_id,category_id FROM assessment WHERE id=(SELECT assessment_id FROM assessment_revision WHERE id=?)',
      [rev.id],
    )
    await writeQuestionRule(
      q,
      draft.insertId,
      entry.entity,
      explicit,
      testCycle[0].cycle_id,
      testCycle[0].category_id,
    )
    const [restored] = await readQuestionRules(
      q,
      draft.insertId,
      testCycle[0].cycle_id,
      testCycle[0].category_id,
    )
    assert.deepEqual(restored.rule, explicit)
    await q('DELETE FROM question_assessment_rule WHERE id=?', [restored.id])
    const bounded = {
      ...rule,
      method: 'multi',
      resolution: 'first',
      groups: {
        full: group({
          input: 'self',
          op: 'countRange',
          count: 1,
          upper: 2,
          values: ['a', 'b'],
        }),
      },
    }
    await writeQuestionRule(
      q,
      draft.insertId,
      entry.entity,
      bounded,
      testCycle[0].cycle_id,
      testCycle[0].category_id,
    )
    const [restoredBounds] = await readQuestionRules(
      q,
      draft.insertId,
      testCycle[0].cycle_id,
      testCycle[0].category_id,
    )
    assert.deepEqual(restoredBounds.rule, bounded)
    await q('DELETE FROM question_assessment_rule WHERE id=?', [
      restoredBounds.id,
    ])
    const [context] = await q(
      'SELECT a.cycle_id,a.category_id FROM assessment_revision r JOIN assessment a ON a.id=r.assessment_id WHERE r.id=?',
      [rev.id],
    )
    const condition = {
      key: 'has-answer',
      input: 'self',
      op: 'any',
      count: 1,
      values: loaded.mapping.map((m) => m.option),
    }
    await writeQuestionRule(
      q,
      v.id,
      entry.entity,
      {
        ...loaded,
        mapping: loaded.mapping.map((m) => ({ ...m, outcome: 'PF' })),
        groups: { applies: group(condition) },
        findings: [
          {
            condition: 'has-answer',
            matched: true,
            text: 'Recorded area type',
            action: '',
            owner: '',
          },
        ],
      },
      context.cycle_id,
      context.category_id,
    )
    await q(
      'INSERT INTO indicator_setting(version_id,indicator_id,pillar_id,classification_code,critical,assess_indicator,include_in_pillar,include_in_overall,include_in_findings) SELECT ?,indicator_id,pillar_id,classification_code,critical,assess_indicator,include_in_pillar,include_in_overall,include_in_findings FROM indicator_setting WHERE version_id=? AND indicator_id=?',
      [v.id, draft.insertId, entry.entity],
    )
    await clearDraft(q, draft.insertId)
  })
  assert.deepEqual(await query('SELECT id FROM evaluation_run'), [])
  const admin = { role: 'admin', rights: ['publish'], phone: '9000000109' }
  const run = (requestKey = crypto.randomUUID()) =>
    workspace(admin, { action: 'runQuestionAssessment', cycleId: 'initial',requestKey })
  await assert.rejects(run(), { status: 409 })
  await assert.rejects(
    workspace(
      { rights: ['responses'], role: 'dp' },
      { action: 'runQuestionAssessment', cycleId: 'initial' },
    ),
    { status: 403 },
  )
  await query(
    "UPDATE assessment_cycle SET status='CLOSED' WHERE source_code='initial'",
  )
  assert.deepEqual(await query('SELECT id FROM evaluation_run'), [])
  const firstRun = run('batch-one')
  const runs = await Promise.all([firstRun, run('batch-two')])
  assert.deepEqual(await run('batch-one'),await firstRun)
  assert.equal(
    runs.reduce((sum, r) => sum + r.processed, 0),
    1,
  )
  assert.equal((await run()).processed, 0)
  const events = await query(
    `SELECT u.external_subject FROM audit_event e JOIN app_user u ON u.id=e.actor_id
     WHERE e.action_code='Queued question assessment' AND e.object_id='initial'`,
  )
  assert.deepEqual(
    events.map((e) => e.external_subject),
    [admin.phone],
  )
  const results = await questionOutcomes(query, rev.id)
  assert.equal(
    results.outcomes.find((r) => r.target === 'PR-GEOGRAPHY').outcome,
    'Partially fulfilled',
  )
  assert.ok(
    results.findings.some(
      (f) => f.target === 'PR-GEOGRAPHY' && f.text === 'Recorded area type',
    ),
  )
  assert.equal(
    (
      await query(
        "SELECT * FROM question_assessment_trace WHERE purpose='mapping'",
      )
    ).length,
    1,
  )
  assert.equal((await query('SELECT * FROM evaluation_result')).length, 0)
})
