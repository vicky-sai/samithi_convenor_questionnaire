// A list with fixed rows keeps its listed records: each keeps its listed value and cannot be
// removed. A record added with a value already listed must stay editable and removable, or a
// convenor cannot correct the duplicate the list refuses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { issue, listedRecord } from '../src/framework.js'

const centres = {
  id: 'PR-CENTRES',
  type: 'records',
  required: true,
  fixedRowsBy: 'type',
  uniqueBy: ['type'],
  initialRows: [{ type: 'skill' }, { type: 'tuition' }],
  fields: [
    { id: 'type', type: 'choice', required: true, options: [{ id: 'skill', label: { en: 'Skill' } }, { id: 'tuition', label: { en: 'Tuition' } }, { id: 'other', label: { en: 'Other' } }] },
    { id: 'operational', type: 'number', required: true, min: 0 },
  ],
}

test('only the first record with a listed value is that listed record', () => {
  const rows = [{ type: 'skill' }, { type: 'tuition' }, { type: 'tuition', operational: 0 }]
  assert.deepEqual(rows.map((_, i) => listedRecord(centres, rows, i)), [true, true, false])
  // The duplicate is refused, and it is the added record that can be corrected.
  assert.equal(issue(centres, rows, null, {}, false), 'Each listed entry must be unique.')
  const changed = rows.map((r, i) => (i === 2 ? { ...r, type: 'other' } : r))
  assert.equal(issue(centres, changed, null, {}, false), '')
  assert.equal(issue(centres, rows.slice(0, 2), null, {}, false), '')
})

test('added records with other values, blank records and lists without fixed rows are not listed', () => {
  const rows = [{ type: 'skill' }, { type: 'tuition' }, { type: 'other' }, {}]
  assert.deepEqual(rows.map((_, i) => listedRecord(centres, rows, i)), [true, true, false, false])
  assert.equal(listedRecord({ ...centres, fixedRowsBy: undefined }, rows, 0), false)
  assert.equal(listedRecord(centres, undefined, 0), false)
})
