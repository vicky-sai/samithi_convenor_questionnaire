import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import { removedChoices, removedChoiceUse, validateCatalog } from '../server/definitions.js'
import { catalogRows, entityCode } from '../server/catalog-store.js'
import { defaultIndicatorSettings } from '../src/data/cycle-questionnaire.js'

const catalog = () => structuredClone(baseline)
// A copy of the catalogue without one choice of a question, or of one of its fields.
function without(c, questionId, optionId, fieldId) {
  const next = structuredClone(c)
  const q = next.questions.find((x) => x.id === questionId)
  const owner = fieldId ? q.fields.find((f) => f.id === fieldId) : q
  owner.options = owner.options.filter((o) => o.id !== optionId)
  return next
}

test('a removed choice is found with the path its entity is stored under', () => {
  const before = catalog()
  assert.deepEqual(removedChoices(before, before), [])
  const [choice] = removedChoices(without(before, 'OD-02', '5-months'), before)
  assert.equal(choice.path, 'OD-02/option/5-months')
  const [nested] = removedChoices(without(before, 'PR-OFFICE', 'vacant', 'status'), before)
  assert.equal(nested.path, 'PR-OFFICE/field/status/option/vacant')
  // The code matches the one the catalogue is stored under, hashed when long.
  const stored = new Set(catalogRows(before).nodes.filter((n) => n.type === 'OPTION').map((n) => n.code))
  for (const r of [choice, nested]) assert.ok(stored.has(entityCode(r.owner.id, r.steps)))
  assert.ok(entityCode('Q'.repeat(130), [['option', 'a']]).length <= 120)
  // Malformed input is left to validateCatalog.
  assert.deepEqual(removedChoices({ questions: 'x' }, before), [])
})

test('a saved choice leaves the catalogue only when it is listed as removable', () => {
  const before = catalog()
  const next = without(before, 'OD-02', '5-months')
  assert.throws(() => validateCatalog(next, before), /Deactivate previously saved/)
  assert.doesNotThrow(() => validateCatalog(next, before, false, new Set(['OD-02/option/5-months'])))
  const nested = without(before, 'PR-OFFICE', 'vacant', 'status')
  assert.throws(() => validateCatalog(nested, before, false, new Set(['OD-02/option/5-months'])), /Deactivate/)
  assert.doesNotThrow(() =>
    validateCatalog(nested, before, false, new Set(['PR-OFFICE/field/status/option/vacant'])))
})

test('a choice still used by a display condition or an assessment rule is reported', () => {
  const before = catalog()
  const use = (next) => removedChoiceUse(next, before, removedChoices(next, before))
  assert.equal(use(without(before, 'OD-02', '5-months')), undefined)
  assert.match(use(without(before, 'OD-01', '3-months')),
    /“.+” in OD-01 is used in the display condition of OD-03\. Change that condition first\./)
  // Every use is named, not only the first: here three field conditions and a summary.
  assert.equal(use(without(before, 'PR-OFFICE', 'active', 'status')),
    '“Active” in PR-OFFICE (Position status) is used in the display condition of Office bearer’s name in PR-OFFICE, ' +
    'the display condition of Appointment date in PR-OFFICE, the display condition of Tenure in PR-OFFICE ' +
    'and the record settings of PR-OFFICE. Change those first.')
  // A rule that maps every choice of its question to an outcome.
  const geography = before.questions.find((q) => q.id === 'PR-GEOGRAPHY')
  geography.indicator = {
    ...defaultIndicatorSettings,
    questions: [],
    assessmentRule: {
      primary: 'self', method: 'direct', gateFailure: 'NF', findings: [], groups: {},
      mapping: geography.options.map((o) => ({ option: o.id, outcome: 'F' })),
    },
  }
  assert.doesNotThrow(() => validateCatalog(before, before))
  assert.match(use(without(before, 'PR-GEOGRAPHY', 'urban')),
    /in PR-GEOGRAPHY is used in the assessment rule of PR-GEOGRAPHY\. Change that rule first\./)
})
