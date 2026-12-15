import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import { removedFields, removedItemUse, validateCatalog } from '../server/definitions.js'
import { catalogRows, entityCode } from '../server/catalog-store.js'
import { catalogWithout, itemUses, targetUses, usesSentence } from '../src/data/dependencies.js'

const catalog = () => structuredClone(baseline)
const places = (uses) => uses.map((u) => u.where)
// A copy of the catalogue without some fields of a question.
function withoutFields(c, questionId, ...fieldIds) {
  const next = structuredClone(c)
  const q = next.questions.find((x) => x.id === questionId)
  q.fields = q.fields.filter((f) => !fieldIds.includes(f.id))
  return next
}

test('a removed field is found with the path its entity is stored under', () => {
  const before = catalog()
  assert.deepEqual(removedFields(before, before), [])
  const [field] = removedFields(withoutFields(before, 'PR-OFFICE', 'temporary'), before)
  assert.equal(field.path, 'PR-OFFICE/field/temporary')
  const stored = new Set(catalogRows(before).nodes.filter((n) => n.type === 'FIELD').map((n) => n.code))
  assert.ok(stored.has(entityCode(field.owner.id, field.steps)))
  assert.deepEqual(removedFields({ questions: 'x' }, before), [])
})

test('a saved field leaves the catalogue only when it is listed as removable', () => {
  const before = catalog()
  const next = withoutFields(before, 'PR-OFFICE', 'temporary')
  assert.throws(() => validateCatalog(next, before), /Deactivate previously saved/)
  assert.doesNotThrow(() => validateCatalog(next, before, false, new Set(['PR-OFFICE/field/temporary'])))
  // A changed field code is the old field removed and a new one added.
  const renamed = structuredClone(before)
  const office = renamed.questions.find((q) => q.id === 'PR-OFFICE')
  office.fields = office.fields.map((f) => (f.id === 'temporary' ? { ...f, id: 'acting' } : f))
  assert.deepEqual(removedFields(renamed, before).map((r) => r.path), ['PR-OFFICE/field/temporary'])
  assert.doesNotThrow(() => validateCatalog(renamed, before, false, new Set(['PR-OFFICE/field/temporary'])))
})

test('a field in use is reported with every use, and an unused one is not', () => {
  const before = catalog()
  const use = (next) => removedItemUse(next, before, removedFields(next, before))
  assert.equal(use(withoutFields(before, 'PR-OFFICE', 'temporary')), undefined)
  assert.equal(use(withoutFields(before, 'PR-OFFICE', 'status')),
    'The field “Position status” in PR-OFFICE is used in the display condition of Office bearer’s name in PR-OFFICE, ' +
    'the display condition of Appointment date in PR-OFFICE, the display condition of Tenure in PR-OFFICE ' +
    'and the record settings of PR-OFFICE. Change those first.')
  // Removing the fields that use it, in the same save, leaves only the summary.
  assert.equal(use(withoutFields(before, 'PR-OFFICE', 'status', 'name', 'appointedOn', 'tenure')),
    'The field “Position status” in PR-OFFICE is used in the record settings of PR-OFFICE. Change that setting first.')
  const cleared = withoutFields(before, 'PR-OFFICE', 'status', 'name', 'appointedOn', 'tenure')
  cleared.questions.find((q) => q.id === 'PR-OFFICE').summaries = []
  assert.equal(use(cleared), undefined)
})

test('the editor lists where a question, field or choice is used', () => {
  const c = catalog()
  assert.deepEqual(places(itemUses(c, { question: 'OD-01', option: '3-months' })), ['the display condition of OD-03'])
  assert.deepEqual(itemUses(c, { question: 'OD-01', option: '3-months' })[0].open, { kind: 'question', id: 'OD-03' })
  assert.ok(places(itemUses(c, { question: 'OD-01' })).includes('the display condition of OD-03'))
  assert.deepEqual(places(itemUses(c, { question: 'PR-OFFICE', fields: ['temporary'] })), [])
  assert.deepEqual(places(itemUses(c, { question: 'PR-OFFICE', fields: ['position'] })), ['the record settings of PR-OFFICE'])
  assert.deepEqual(itemUses(c, { question: 'NOPE' }), [])
  assert.deepEqual(itemUses(c, { question: 'PR-OFFICE', fields: ['nope'] }), [])
})

test('limits, totals, indicator evidence, rules and calculations are found', () => {
  const c = {
    sections: [], indicators: [{ id: 'IND-1', questions: ['A'], inputLinks: { A: { field: 'a2' } } }],
    questions: [
      { id: 'A', type: 'group', label: { en: 'Counts' }, fields: [
        { id: 'a1', type: 'number', label: { en: 'Total' }, totalOf: ['a2'] },
        { id: 'a2', type: 'number', label: { en: 'Part' } },
        { id: 'a3', type: 'number', label: { en: 'Capped' }, maxField: 'a2' },
      ] },
      { id: 'B', type: 'number', label: { en: 'Limited' }, maxField: 'A/a2' },
      { id: 'C', type: 'number', label: { en: 'Whole' }, maxFields: ['B'] },
      { id: 'D', type: 'group', label: { en: 'Nested' }, fields: [
        { id: 'd1', type: 'number', label: { en: 'Inner' }, maxField: 'B/#answer' },
      ] },
    ],
    dataPoints: [],
  }
  assert.deepEqual(places(itemUses(c, { question: 'A', fields: ['a2'] })), [
    'the limits of Total in A', 'the limits of Capped in A', 'the limits of B', 'the indicator evidence of IND-1',
  ])
  assert.deepEqual(itemUses(c, { question: 'A', fields: ['a2'] }).at(-1).open, { kind: 'indicator', id: 'IND-1' })
  assert.deepEqual(places(itemUses(c, { question: 'B' })), ['the limits of C', 'the limits of D'])
  // B's limit reads a field of A, so deleting A affects B too.
  assert.deepEqual(places(itemUses(c, { question: 'A' })), ['the limits of B', 'the indicator evidence of IND-1'])
  // The catalogue without a nested field, a choice or a question.
  assert.deepEqual(catalogWithout(c, { question: 'A', fields: ['a3'] }).questions[0].fields.map((f) => f.id), ['a1', 'a2'])
  assert.deepEqual(catalogWithout(c, { question: 'B' }).questions.map((q) => q.id), ['A', 'C', 'D'])
  const sentence = usesSentence('B', itemUses(c, { question: 'B' }))
  assert.equal(sentence, 'B is used in the limits of C and the limits of D. Change those first.')
})

test('a rule of the question itself and a data point calculation are found by what they break', () => {
  const c = catalog()
  const records = c.questions.find((q) => q.type === 'records' && q.fields?.some((f) => f.type === 'choice' && f.options?.length))
  const choiceField = records.fields.find((f) => f.type === 'choice' && f.options?.length)
  const option = choiceField.options[0].id
  c.dataPoints = [...(c.dataPoints || []), {
    id: 'point-count', label: { en: 'Counted rows' }, dataType: 'integer',
    calculation: { question: records.id, operation: 'count', field: '', filter: choiceField.id, option },
  }]
  const uses = itemUses(c, { question: records.id, fields: [choiceField.id], option })
  assert.ok(places(uses).includes('the calculation of the data point Counted rows'), JSON.stringify(places(uses)))
  assert.deepEqual(uses.find((u) => u.noun === 'calculation').open, { kind: 'point', id: 'point-count' })
  // What a target that is not in the catalogue uses: nothing.
  assert.deepEqual(targetUses({ question: 'NOPE', option: 'x' }, c, c), [])
})
