import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import {
  documentSections,
  documentCounts,
  subsectionGroups,
  conditionText,
  sourceNote,
  listColumns,
  activityList,
  limitNotes,
  listedRecords,
  ruleSummary,
  documentFileName,
} from '../src/data/questionnaire-document.js'
import { pageBreaks } from '../src/report-export.js'

const text = (v) => (typeof v === 'string' ? v : v?.en || '')
const catalog = {
  sections: [
    { id: 'profile', label: { en: 'Profile' } },
    { id: 'p1', kind: 'pillar', pillarNumber: 1, label: { en: 'Pillar one' } },
    { id: 'off', label: { en: 'Switched off' }, active: false },
    { id: 'empty', label: { en: 'Nothing here' } },
  ],
  questions: [
    { id: 'PR-01', section: 'profile', type: 'text', label: { en: 'Name' }, required: true, dataPoint: 'name' },
    { id: 'PR-02', section: 'profile', type: 'text', label: { en: 'Kept back' }, sourceMode: 'backend' },
    { id: 'P1-01', section: 'p1', type: 'choice', label: { en: 'Do you meet?' }, required: true, subsection: { en: 'Meetings' },
      options: [{ id: 'yes', label: { en: 'Yes' } }, { id: 'no', label: { en: 'No' } }, { id: 'gone', label: { en: 'Old' }, active: false }] },
    { id: 'P1-02', section: 'p1', type: 'number', label: { en: 'How often?' }, min: 1, max: 12, subsection: { en: 'Meetings' },
      when: { id: 'P1-01', values: ['yes'] } },
    { id: 'P1-03', section: 'p1', type: 'text', label: { en: 'Not for this category' }, categoryEnabled: false },
    { id: 'P1-04', section: 'off', type: 'text', label: { en: 'In a switched-off section' } },
    { id: 'P1-05', section: 'p1', type: 'multi', label: { en: 'Activities' }, optionsSource: 'activityMasters.seva', options: [] },
  ],
  indicators: [],
  dataPoints: [
    { id: 'name', path: 'samithi', label: { en: 'Samithi name' } },
    { id: 'list', path: 'officeBearers', label: { en: 'Office bearers' } },
    { id: 'post', path: 'officeBearers[].position', label: { en: 'Position' } },
    { id: 'old', path: 'retired', label: { en: 'Retired' }, active: false },
  ],
}

test('a document lists what the respondent sees, section by section', () => {
  const parts = documentSections(catalog)
  assert.deepEqual(parts.map((p) => p.section.id), ['profile', 'p1'])
  assert.deepEqual(parts[0].questions.map((q) => q.id), ['PR-01'])
  assert.deepEqual(parts[1].questions.map((q) => q.id), ['P1-01', 'P1-02', 'P1-05'])
  assert.deepEqual(documentCounts(catalog), {
    sections: 2, questions: 4, required: 2, conditional: 1, saiConnect: 1, assessed: 0,
  })
  const groups = subsectionGroups(parts[1].questions, text)
  assert.deepEqual(groups.map((g) => [g.name, g.questions.length]), [['Meetings', 2], ['', 1]])
})

test('the V1.3 questionnaire reads as a document without losing a question', () => {
  const parts = documentSections(baseline)
  const listed = parts.flatMap((p) => p.questions).length
  const expected = baseline.questions.filter((q) =>
    q.active !== false && q.categoryEnabled !== false && q.sourceMode !== 'backend' &&
    baseline.sections.some((s) => s.id === q.section && s.active !== false)).length
  assert.equal(listed, expected)
  assert.ok(listed > 100)
  // Every condition and limit has words.
  for (const q of baseline.questions) {
    if (q.when) assert.match(conditionText(q.when, { questions: baseline.questions, dataPoints: baseline.dataPoints, text }), / is /)
    for (const [, value] of limitNotes(q, { questions: baseline.questions, text })) assert.ok(value)
  }
})

test('conditions name the question, the answer and any Sai Connect value', () => {
  const context = { questions: catalog.questions, dataPoints: catalog.dataPoints, text }
  assert.equal(conditionText({ id: 'P1-01', values: ['yes'] }, context), 'P1-01 · Do you meet? is “Yes”')
  assert.equal(conditionText({ id: 'source.samithi', values: ['A'] }, context), 'Sai Connect Samithi name is “A”')
  assert.equal(
    conditionText({ all: [{ id: 'P1-01', values: ['no'] }, { any: [{ id: 'P1-01', values: ['yes'] }, { id: 'source.x', values: ['1'] }] }] }, context),
    'P1-01 · Do you meet? is “No” and (P1-01 · Do you meet? is “Yes” or Sai Connect x is “1”)',
  )
  // A field's condition names a sibling field first.
  const siblings = [{ id: 'vacant', label: { en: 'Vacant' }, options: [{ id: 'No', label: { en: 'No' } }] }]
  assert.equal(conditionText({ id: 'vacant', values: ['No'] }, { ...context, siblings }), 'Vacant is “No”')
  assert.equal(conditionText(undefined, context), '')
})

test('Sai Connect notes follow how the respondent form fills each item', () => {
  assert.equal(sourceNote({ type: 'text', dataPoint: 'name' }, catalog), 'readOnly')
  assert.equal(sourceNote({ type: 'records', dataPoint: 'list' }, catalog), 'rows')
  assert.equal(sourceNote({ type: 'text', dataPoint: 'name', sourceMode: 'manual' }, catalog), '')
  assert.equal(sourceNote({ type: 'text', dataPoint: 'old' }, catalog), '')
  assert.equal(sourceNote({ type: 'text', source: 'legacy' }, catalog), 'prefill')
  assert.equal(sourceNote({ type: 'text', source: 'legacy', readOnly: true }, catalog), 'readOnly')
  assert.equal(sourceNote({ type: 'text' }, catalog), '')
  const list = {
    type: 'records', dataPoint: 'list',
    fields: [
      { id: 'position', type: 'text', dataPoint: 'post' },
      { id: 'status', type: 'choice' },
      { id: 'hidden', type: 'text', sourceMode: 'backend' },
    ],
  }
  assert.deepEqual([...listColumns(list, catalog)], ['position'])
  assert.deepEqual([...listColumns({ ...list, sourceMode: 'manual' }, catalog)], [])
})

test('activity lists are named, and listed records and limits are described', () => {
  assert.equal(activityList(catalog.questions.at(-1), { 'activityMasters.seva': 'Seva activities' }), 'Seva activities')
  assert.equal(activityList(catalog.questions.at(-1), {}), 'seva')
  assert.equal(activityList(catalog.questions[0], {}), '')
  assert.deepEqual(
    listedRecords({
      fixedRowsBy: 'wing',
      initialRows: [{ wing: 'm' }, { wing: 'w' }],
      fields: [{ id: 'wing', type: 'choice', options: [{ id: 'm', label: { en: 'Men' } }, { id: 'w', label: { en: 'Women' } }] }],
    }, text),
    ['Men', 'Women'],
  )
  assert.deepEqual(limitNotes({ type: 'number', min: 0, max: 5 }, { text }), [['Minimum', '0'], ['Maximum', '5']])
  assert.deepEqual(limitNotes({ type: 'date', minDate: '2026-04-01' }, { text }), [['Earliest', '01/04/2026']])
  assert.deepEqual(
    limitNotes({ type: 'number', maxField: 'P1-02' }, { questions: catalog.questions, text }),
    [['Maximum set by', 'P1-02 · How often?']],
  )
  assert.deepEqual(
    limitNotes({ type: 'number', maxField: 'b' }, { own: [{ id: 'b', label: { en: 'Brothers' } }], questions: catalog.questions, text }),
    [['Maximum set by', 'Brothers']],
  )
})

test('assessment rules are summarised in the terms the admin set them up with', () => {
  const owner = catalog.questions[2]
  const direct = ruleSummary(owner, {
    responseInput: { source: 'confirmed' },
    assessmentRule: {
      method: 'direct', primary: 'self', gateFailure: 'NF',
      mapping: [{ option: 'yes', outcome: 'F' }, { option: 'no', outcome: 'NF' }],
      groups: {},
      findings: [{ outcome: 'NF', text: 'Start meeting', action: 'Plan a meeting', owner: 'Convenor' }],
    },
  }, catalog, text)
  assert.equal(direct.method, 'Direct response mapping')
  assert.equal(direct.primary, 'Do you meet?')
  assert.deepEqual(direct.mapping, [{ option: 'Yes', outcome: 'Fulfilled' }, { option: 'No', outcome: 'Not fulfilled' }])
  assert.deepEqual(direct.findings, [{ trigger: 'Not fulfilled', text: 'Start meeting', action: 'Plan a meeting', owner: 'Convenor' }])

  const number = catalog.questions[3]
  const value = ruleSummary(number, {
    responseInput: { source: 'confirmed' },
    assessmentRule: {
      method: 'value', primary: 'self', resolution: 'first', gateFailure: 'PF',
      groups: {
        full: { join: 'all', min: 1, rows: [{ key: 'a', input: 'self', op: 'ge', values: ['6'] }] },
        partial: { join: 'minimum', min: 1, rows: [
          { key: 'b', input: 'self', op: 'between', values: ['2', '5'] },
          { key: 'c', input: 'self', op: 'eq', values: ['1'] },
        ] },
        gate: { join: 'all', min: 1, rows: [{ key: 'd', input: 'self', op: 'na', values: [] }] },
      },
      findings: [{ condition: 'b', matched: false, text: 'Meet more often' }],
    },
  }, catalog, text)
  assert.equal(value.method, 'Value-based assessment')
  assert.deepEqual(value.groups.map((g) => [g.name, g.join, g.rows]), [
    ['Fulfilled when', '', ['How often? · At least 6']],
    ['Partially fulfilled when', 'At least 1 of these', ['How often? · Between 2 and 5 (inclusive)', 'How often? · Equals 1']],
    ['Additional fulfilment conditions', '', ['How often? · Recorded as not applicable']],
  ])
  assert.ok(value.notes.includes('Not fulfilled when no higher outcome matches known evidence.'))
  assert.ok(value.notes.includes('If the additional conditions fail: Partially fulfilled.'))
  assert.equal(value.findings[0].trigger, 'Partially fulfilled when · condition 1 is not satisfied')
  assert.equal(ruleSummary(owner, {}, catalog, text), null)
})

test('short questions stay whole on a page, long ones continue between their fields', () => {
  const q = (top, bottom) => ({ top, bottom })
  // A page holds 100px. A section starts at 200.
  assert.deepEqual(
    pageBreaks(260, 100, { blocks: [q(0, 40), q(40, 90), q(90, 130), q(130, 180), q(200, 260)], starts: [200] }),
    [[0, 90], [90, 180], [180, 200], [200, 260]],
  )
  // A question taller than a page breaks between its fields.
  assert.deepEqual(
    pageBreaks(250, 100, { blocks: [q(0, 250)], rows: [30, 70, 160, 240] }),
    [[0, 70], [70, 160], [160, 250]],
  )
  // A long question starting high on a page fills it rather than leaving it nearly empty.
  assert.deepEqual(
    pageBreaks(150, 100, { blocks: [q(0, 20), q(20, 150)], rows: [50, 80, 120, 145] }),
    [[0, 80], [80, 150]],
  )
  // Between whole fields first, between answer choices only when no field ends in time.
  assert.deepEqual(
    pageBreaks(200, 100, { blocks: [q(0, 200)], rows: [60, 150], parts: [40, 90, 120, 190] }),
    [[0, 60], [60, 150], [150, 200]],
  )
  assert.deepEqual(
    pageBreaks(200, 100, { blocks: [q(0, 200)], parts: [40, 90, 120, 190] }),
    [[0, 90], [90, 190], [190, 200]],
  )
  assert.deepEqual(pageBreaks(230, 100, {}), [[0, 100], [100, 200], [200, 230]])
})

test('a document file is named after its framework, version and language', () => {
  assert.equal(
    documentFileName({ framework: { name: 'Samithi Framework' }, version: { status: 'PUBLISHED', number: 3 }, language: 'ta' }),
    'Samithi-Framework-v3-ta',
  )
  assert.equal(
    documentFileName({ framework: { name: 'Samithi' }, version: { status: 'DRAFT', name: 'Draft 7 – Dec' }, cycle: { name: 'Cycle 2026' }, category: { name: 'Bhajan Mandali' }, language: 'en' }),
    'Samithi-Draft-7-Dec-Cycle-2026-Bhajan-Mandali',
  )
})
