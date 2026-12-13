import test from 'node:test'
import assert from 'node:assert/strict'
import { answerMatrix } from '../src/data/answer-matrix.js'

const name = (f) => f.label
const field = (label, id = label) => ({ id, label })
const membership = ['Gents – Senior', 'Ladies – Senior', 'Total membership'].flatMap((row) =>
  ['As per Sai Connect', 'Actual', 'Active'].map((column) => field(row + ' · ' + column)))

test('fields named "Row · Column" form a table in label order', () => {
  const matrix = answerMatrix(membership, name)
  assert.deepEqual(matrix.rows, ['Gents – Senior', 'Ladies – Senior', 'Total membership'])
  assert.deepEqual(matrix.columns, ['As per Sai Connect', 'Actual', 'Active'])
  assert.equal(matrix.cell('Ladies – Senior', 'Actual').label, 'Ladies – Senior · Actual')
  assert.equal(matrix.cell('Ladies – Senior', 'Missing'), undefined)
})

test('other groups keep the plain list', () => {
  // A field without the separator, as in most groups or a translation without it.
  assert.equal(answerMatrix([...membership, field('Remarks')], name), null)
  // A single row or a single column is a list, not a table.
  assert.equal(answerMatrix(['A · x', 'A · y', 'A · z', 'A · w'].map((l) => field(l)), name), null)
  assert.equal(answerMatrix(['A · x', 'B · x', 'C · x', 'D · x'].map((l) => field(l)), name), null)
  // The same cell twice cannot be shown in a table.
  assert.equal(answerMatrix(['A · x', 'A · x', 'B · y', 'B · x'].map((l, i) => field(l, 'f' + i)), name), null)
  // A table that would be mostly empty stays a list.
  assert.equal(answerMatrix(['A · x', 'B · y', 'C · z', 'D · w'].map((l) => field(l)), name), null)
  // Too few fields.
  assert.equal(answerMatrix(['A · x', 'B · y', 'A · y'].map((l) => field(l)), name), null)
})
