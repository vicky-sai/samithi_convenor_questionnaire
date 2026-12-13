import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import { validateCatalog } from '../server/definitions.js'
import { displayCode } from '../src/data/definition-codes.js'

const catalog = () => structuredClone(baseline)
const moved = (c, id, section, indicatorNumber) => ({
  ...c,
  questions: c.questions.map((q) => (q.id === id ? { ...q, section, indicatorNumber } : q)),
})

test('a question moves to another section with a number under its abbreviation', () => {
  const before = catalog()
  const after = moved(before, 'OD-02', 'FV', '07')
  assert.equal(displayCode(after.questions.find((q) => q.id === 'OD-02')), 'FV-07')
  assert.doesNotThrow(() => validateCatalog(after, before))
  // Moving into a section that is not a pillar works the same way.
  assert.doesNotThrow(() => validateCatalog(moved(before, 'OD-02', 'reflections', '09'), before))
})

test('a moved question cannot keep the code of its old section', () => {
  const before = catalog()
  assert.throws(
    () => validateCatalog(moved(before, 'OD-02', 'FV', undefined), before),
    /Choose an indicator number in the new section for OD-02/,
  )
  // A question back in its own section keeps its original code.
  const away = moved(before, 'OD-02', 'FV', '07')
  assert.doesNotThrow(() => validateCatalog(moved(away, 'OD-02', 'OD', undefined), away))
})

test('a moved question still needs its display conditions to refer to earlier questions', () => {
  const before = catalog()
  // OD-03 depends on OD-01. Placed in an earlier pillar, it would come before OD-01.
  assert.throws(
    () => validateCatalog(moved(before, 'OD-03', 'FV', '07'), before),
    /earlier available field: OD-01/,
  )
})

test('evidence-only indicators stay in their pillar', () => {
  const before = catalog()
  before.indicators = [{
    id: 'FV-90', section: 'FV', label: { en: 'Indicator' }, questions: ['FV-01a'], active: true,
  }]
  const after = { ...before, indicators: [{ ...before.indicators[0], section: 'MP', indicatorNumber: '90' }] }
  assert.throws(() => validateCatalog(after, before), /section or pillar is locked/)
})
