import test from 'node:test'
import assert from 'node:assert/strict'
import { total, totalAvailable } from '../src/framework.js'

test('a group offers a total only when every current field is a number', () => {
  const group = (fields) => ({ type: 'group', fields })
  assert.equal(totalAvailable(group([])), false)
  assert.equal(totalAvailable(group([{ id: 'a', type: 'number' }, { id: 'b', type: 'decimal' }])), true)
  assert.equal(totalAvailable(group([{ id: 'a', type: 'number' }, { id: 'b', type: 'text' }])), false)
  // Inactive fields are not added, so they do not count against a total.
  assert.equal(
    totalAvailable(group([{ id: 'a', type: 'number' }, { id: 'b', type: 'text', active: false }])),
    true,
  )
})

test('a group total adds its fields once all of them are answered', () => {
  assert.equal(total({ a: 2, b: 3 }, ['a', 'b']), 5)
  assert.equal(total({ a: 2 }, ['a', 'b']), null)
})
