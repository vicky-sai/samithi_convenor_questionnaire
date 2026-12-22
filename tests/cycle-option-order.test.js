// A new order of a question's answer options on an in-progress cycle: how a request is
// checked and what happens to each working draft. Reordering on a cycle is covered with a
// test database in portal.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import { orderDraftPlan, orderError, orderRequest } from '../server/cycle-option-order.js'

const question = baseline.questions.find((x) => x.id === 'FV-01a')
const before = question.options.map((o) => o.id)
const reversed = [...before].reverse()
const request = { question: 'FV-01a', path: [], order: reversed }
const withOrder = (ids) => {
  const copy = structuredClone(baseline)
  const q = copy.questions.find((x) => x.id === 'FV-01a')
  q.options = ids.map((id) => q.options.find((o) => o.id === id) || { id, label: { en: id } })
  return copy
}

test('a request needs a question and each answer option once', () => {
  assert.ok(before.length > 1)
  assert.deepEqual(orderRequest(request), request)
  assert.deepEqual(orderRequest({ question: 'X', order: ['a', 'b'], path: ['f'] }).path, ['f'])
  for (const bad of [{}, { ...request, question: '' }, { ...request, path: [1] }, { ...request, order: [] },
    { ...request, order: 'a,b' }, { ...request, order: ['a', 'a'] }, { ...request, order: ['a', 2] },
    { ...request, order: Array.from({ length: 501 }, (_, i) => 'o' + i) }])
    assert.throws(() => orderRequest(bad), (e) => e.status === 400)
})

test('the new order holds exactly the options the version has', () => {
  assert.equal(orderError(before, reversed), '')
  assert.equal(orderError(before, before), '')
  assert.match(orderError(before, reversed.slice(1)), /changed in another session/)
  assert.match(orderError(before, [...reversed, 'new']), /changed in another session/)
  assert.match(orderError(before, [...reversed.slice(1), 'new']), /changed in another session/)
})

test('a working draft gets the new order where it still has the published order, and is skipped otherwise', () => {
  assert.deepEqual(orderDraftPlan(baseline, request, before), { action: 'copy' })
  assert.deepEqual(orderDraftPlan(withOrder(reversed), request, before), { action: 'same' })
  // A draft with its own order keeps it.
  const own = [before[1], before[0], ...before.slice(2)]
  if (own.join() !== reversed.join())
    assert.deepEqual(orderDraftPlan(withOrder(own), request, before), { action: 'skip', reason: 'it has its own order' })
  // A draft with another option, or without one, is skipped.
  assert.deepEqual(orderDraftPlan(withOrder([...before, 'extra']), request, before), { action: 'skip', reason: 'its answer options differ' })
  assert.deepEqual(orderDraftPlan(withOrder(before.slice(1)), request, before), { action: 'skip', reason: 'its answer options differ' })
  const missing = structuredClone(baseline)
  missing.questions = missing.questions.filter((x) => x.id !== 'FV-01a')
  assert.equal(orderDraftPlan(missing, request, before).action, 'skip')
  const listed = structuredClone(baseline)
  listed.questions.find((x) => x.id === 'FV-01a').optionsSource = 'activityMasters.spiritual'
  assert.match(orderDraftPlan(listed, request, before).reason, /Sai Connect list/)
  assert.match(orderDraftPlan(baseline, { ...request, path: ['nothing'] }, before).reason, /that part of FV-01a/)
})
