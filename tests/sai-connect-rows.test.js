// Lists supplied by Sai Connect, in a live form and in the admin previews, without a database.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bindSources, issue, materialize, projectSourceValue, sampleSource,
  sourceLocked, sourceValue, startingRecords, suppliedFields,
} from '../src/framework.js'
import { formView } from '../server/presentation.js'
import { saiConnectSnapshot, vacantPost } from '../server/sai-connect.js'

const choices = (...ids) => ids.map((id) => ({ id, label: { en: id } }))
const positions = {
  id: 'POSITIONS', section: 's', label: { en: 'Office bearer positions' }, type: 'records', required: true,
  dataPoint: 'bearers', source: 'officeBearers',
  fixedRowsBy: 'position', initialRows: [{ position: 'convenor' }], minRows: 9, uniqueBy: ['position'],
  fields: [
    { id: 'position', label: { en: 'Position' }, type: 'choice', required: true, options: choices('convenor', 'education') },
    { id: 'status', label: { en: 'Position status' }, type: 'choice', required: true, options: choices('active', 'vacant') },
    { id: 'temporary', label: { en: 'Temporary arrangements' }, type: 'text' },
  ],
}
// Two fields read columns of the list; the third is answered by the convenor.
const columns = {
  id: 'COLUMNS', section: 's', label: { en: 'Office bearers' }, type: 'records', required: true,
  dataPoint: 'bearers', sourceMode: 'readOnly', readOnly: true, fallback: 'unavailable',
  fields: [
    { id: 'field-1', label: { en: 'Designation' }, type: 'text', dataPoint: 'designation', sourceMode: 'readOnly', readOnly: true, fallback: 'unavailable' },
    { id: 'field-2', label: { en: 'Member' }, type: 'text', dataPoint: 'member', sourceMode: 'readOnly', readOnly: true, fallback: 'unavailable' },
    { id: 'field-3', label: { en: 'Attends meetings' }, type: 'choice', required: true, options: choices('yes', 'no') },
  ],
}
const catalog = {
  sections: [{ id: 's' }],
  dataPoints: [
    { id: 'bearers', path: 'officeBearers' },
    { id: 'designation', path: 'officeBearers[].designationName' },
    { id: 'member', path: 'officeBearers[].memberName' },
  ],
  questions: [positions, columns],
}
const live = (officeBearers) => ({ provider: 'Sai Connect', data: { officeBearers } })
const source = live([
  { designationName: 'Samithi Convenor', memberName: 'Member A', memberId: 501, position: 'convenor' },
  { designationName: 'Samithi Education Coordinator', position: 'Samithi Education Coordinator', status: 'vacant' },
])
const bind = (from) => bindSources(catalog, from).questions

test('a live list keeps the rows Sai Connect supplies and lets the convenor answer the rest', () => {
  const [q] = bind(source)
  assert.equal(q.sourceRows, true)
  assert.equal(q.allowAddRecords, false)
  for (const key of ['fixedRowsBy', 'initialRows', 'minRows', 'uniqueBy']) assert.equal(q[key], undefined, key)
  assert.equal(sourceLocked(q, source), false)
  assert.deepEqual(startingRecords(q, source), [
    { position: 'convenor' },
    { position: 'Samithi Education Coordinator', status: 'vacant' },
  ])
  assert.deepEqual([...suppliedFields(q, source, 0)], ['position'])
  assert.deepEqual([...suppliedFields(q, source, 1)], ['position', 'status'])
  // Nothing answered yet: the first row still needs its status.
  const blank = materialize(q, undefined, source)
  assert.match(issue(q, blank, source), /^Record 1 · Position status — Please enter a response\.$/)
  const answered = materialize(q, [{ position: 'convenor', status: 'active' }, {}], source)
  assert.equal(issue(q, answered, source), '')
})

test('the server keeps supplied values and the number of rows', () => {
  const [q] = bind(source)
  const sent = [
    { position: 'education', status: 'active', temporary: 'Acting' },
    { position: 'convenor', status: 'active' },
    { status: 'active' },
  ]
  assert.deepEqual(materialize(q, sent, source), [
    { position: 'convenor', status: 'active', temporary: 'Acting' },
    { position: 'Samithi Education Coordinator', status: 'vacant' },
  ])
  assert.deepEqual(materialize(q, 'not rows', source), startingRecords(q, source))
})

test('fields linked to a column read their own row and stay read-only', () => {
  const [, q] = bind(source)
  assert.deepEqual(q.fields.map((f) => [f.id, f.rowSource, f.source, f.dataPoint, f.sourceMode]), [
    ['field-1', 'designationName', undefined, undefined, undefined],
    ['field-2', 'memberName', undefined, undefined, undefined],
    ['field-3', undefined, undefined, undefined, undefined],
  ])
  assert.deepEqual(sourceValue(q, source), [
    { 'field-1': 'Samithi Convenor', 'field-2': 'Member A' },
    { 'field-1': 'Samithi Education Coordinator' },
  ])
  // A column left blank by Sai Connect is not filled in by the convenor.
  assert.deepEqual([...suppliedFields(q, source, 1)], ['field-1', 'field-2'])
  assert.deepEqual(materialize(q, [{ 'field-3': 'yes' }, { 'field-2': 'Typed', 'field-3': 'no' }], source), [
    { 'field-1': 'Samithi Convenor', 'field-2': 'Member A', 'field-3': 'yes' },
    { 'field-1': 'Samithi Education Coordinator', 'field-3': 'no' },
  ])
})

test('the browser receives only the declared columns and reads them the same way', () => {
  const bound = bindSources(catalog, source)
  const view = formView({ source, answers: {} }, bound)
  assert.ok(!JSON.stringify(view.source.data).includes('501'))
  for (const q of bound.questions)
    assert.deepEqual(sourceValue(q, view.source), sourceValue(q, source), q.id)
  const [, q] = bound.questions
  const once = projectSourceValue(q, source.data.officeBearers)
  assert.deepEqual(projectSourceValue(q, once), once)
})

test('a list is read-only when Sai Connect gives no rows or leaves nothing to answer', () => {
  const unavailable = { provider: 'Sai Connect', data: {} }
  assert.equal(sourceLocked(bind(unavailable)[0], unavailable), true)
  const none = live([])
  assert.equal(sourceLocked(bind(none)[0], none), true)
  const complete = live([{ designationName: 'Samithi Convenor', memberName: 'Member A', 'field-3': 'yes' }])
  assert.equal(sourceLocked(bind(complete)[1], complete), true)
  assert.equal(issue(bind(complete)[1], undefined, complete), '')
})

test('a list answered manually, or outside a live form, is unchanged', () => {
  const manual = { ...catalog, questions: [{ ...positions, sourceMode: 'manual' }] }
  const [q] = bindSources(manual, source).questions
  assert.equal(q.sourceRows, undefined)
  assert.equal(q.fixedRowsBy, 'position')
  const demo = { provider: 'Sai Connect demo', data: source.data }
  assert.equal(bind(demo)[0].sourceRows, undefined)
  assert.equal(bind({ data: {} })[0].sourceRows, undefined)
})

test('admin previews read sample data as a live form reads Sai Connect data', () => {
  const empty = sampleSource()
  assert.equal(empty.provider, 'Sai Connect')
  assert.equal(empty.sample, true)
  assert.notEqual(sampleSource().data, empty.data)
  assert.equal(sourceLocked(bind(empty)[0], empty), true)
  // Sample rows are entered by field id.
  const sample = { ...empty, data: { officeBearers: [{ position: 'convenor' }, { 'field-1': 'Typed designation' }] } }
  const [q, linked] = bind(sample)
  assert.equal(q.sourceRows, true)
  assert.equal(sourceLocked(q, sample), false)
  assert.deepEqual([...suppliedFields(q, sample, 0)], ['position'])
  assert.deepEqual(sourceValue(linked, sample), [{}, { 'field-1': 'Typed designation' }])
})

test('an answer with nothing to read keeps what another answer read from the same data', () => {
  const unread = {
    id: 'UNREAD', section: 's', label: { en: 'Count' }, type: 'number', dataPoint: 'bearers',
  }
  const bound = bindSources({ ...catalog, questions: [positions, unread] }, source)
  const view = formView({ source, answers: {} }, bound)
  assert.deepEqual(sourceValue(bound.questions[0], view.source), sourceValue(bound.questions[0], source))
})

// A list that shows Sai Connect's vacancy in a field of its own, with a convenor-answered
// field coded "status", as the portal's own vacancy marker is named.
const involvement = {
  id: 'INVOLVEMENT', section: 's', label: { en: 'Office bearer status' }, type: 'records', required: true,
  dataPoint: 'bearers', sourceMode: 'readOnly', readOnly: true, fallback: 'unavailable',
  fixedRowsBy: 'position',
  fields: [
    { id: 'position', label: { en: 'Position' }, type: 'choice', required: true, options: choices('convenor', 'education') },
    { id: 'vacant', label: { en: 'Vacant as per Sai Connect' }, type: 'text', dataPoint: 'vacancy', sourceMode: 'readOnly', readOnly: true, fallback: 'unavailable' },
    { id: 'name', label: { en: 'Name as per Sai Connect' }, type: 'text', dataPoint: 'member', sourceMode: 'readOnly', readOnly: true, fallback: 'unavailable' },
    { id: 'status', label: { en: 'Involvement' }, type: 'choice', required: true,
      options: choices('active', 'limited', 'vacant'), when: { id: 'vacant', values: ['No'] } },
  ],
}
const vacancyCatalog = {
  ...catalog,
  dataPoints: [...catalog.dataPoints, { id: 'vacancy', path: 'officeBearers[].isVacant' }],
  questions: [positions, involvement],
}
// As snapshots taken before the vacancy fix hold them: every post marked "vacant".
const frozen = live([
  { designationName: 'Samithi Convenor', memberName: 'Member A', isVacant: 'No', position: 'convenor', status: 'vacant' },
  { designationName: 'Samithi Education Coordinator', isVacant: 'Yes', position: 'education', status: 'vacant' },
])

test('a list that shows the vacancy itself lets the convenor answer the field coded status', () => {
  const [old, q] = bindSources(vacancyCatalog, frozen).questions
  assert.equal(q.fields.find((f) => f.id === 'status').ownAnswer, true)
  assert.deepEqual([...suppliedFields(q, frozen, 0)], ['position', 'vacant', 'name'])
  assert.deepEqual(sourceValue(q, frozen)[0], { position: 'convenor', vacant: 'No', name: 'Member A' })
  assert.match(issue(q, materialize(q, undefined, frozen), frozen), /^Record 1 · Involvement — Please enter a response\.$/)
  const answered = materialize(q, [{ status: 'limited' }, {}], frozen)
  assert.equal(answered[0].status, 'limited')
  assert.equal(issue(q, answered, frozen), '')
  // A list that does not show the vacancy still reads the portal's marker, as before.
  assert.equal(old.fields.find((f) => f.id === 'status').ownAnswer, undefined)
  assert.deepEqual([...suppliedFields(old, frozen, 0)], ['position', 'status'])
  // The browser reads the same, although both lists share the Sai Connect data.
  const view = formView({ source: frozen, answers: {} }, bindSources(vacancyCatalog, frozen))
  assert.equal(view.source.data.officeBearers[0].status, 'vacant')
  assert.deepEqual(sourceValue(q, view.source), sourceValue(q, frozen))
  assert.deepEqual([...suppliedFields(q, view.source, 0)], ['position', 'vacant', 'name'])
})

test('Sai Connect vacancy text "No" leaves a post filled and its convenor named', async (t) => {
  for (const value of [true, 1, 'Yes', ' yes ', 'Y', 'TRUE', '1']) assert.equal(vacantPost(value), true, String(value))
  for (const value of [false, 0, 'No', 'no', '', 'false', null, undefined]) assert.equal(vacantPost(value), false, String(value))
  const env = { SAICONNECT_BASE_URL: process.env.SAICONNECT_BASE_URL, SAICONNECT_API_KEY: process.env.SAICONNECT_API_KEY }
  t.after(() => {
    for (const [key, value] of Object.entries(env))
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
  })
  process.env.SAICONNECT_BASE_URL = 'https://sai-connect.invalid/'
  process.env.SAICONNECT_API_KEY = 'test-key'
  const period = { from: '2026-12-01', to: '2026-12-15' }
  const body = {
    success: true,
    schemaVersion: '1.0',
    samithiProfile: { samithiId: 42, convenorSaiConnectId: 'SC-1' },
    referencePeriod: { fromDate: period.from, toDate: period.to },
    officeBearers: [
      { designationName: 'Samithi Convenor', memberName: 'Member A', saiConnectId: 'SC-1', isVacant: 'No' },
      { designationName: 'Samithi Education Coordinator', isVacant: 'Yes' },
    ],
  }
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => body }))
  const snapshot = await saiConnectSnapshot({ saiConnectSamithiId: 42 }, {
    period,
    dataPoints: [{ id: 'bearers', path: 'officeBearers' }, { id: 'convenor', path: 'name' }],
    questions: [{ id: 'LIST', dataPoint: 'bearers' }, { id: 'CONVENOR', dataPoint: 'convenor' }],
  })
  assert.equal(snapshot.status, 'available')
  assert.equal(snapshot.data.officeBearers[0].status, undefined)
  assert.equal(snapshot.data.officeBearers[1].status, 'vacant')
  assert.equal(snapshot.data.name, 'Member A')
})
