import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NOTICE_AFTER, REBASE_LIMIT, UNSAVED_DAYS, readUnsaved, retryDelay, saveStep, unsavedKey, writeUnsaved,
} from '../src/save-recovery.js'

const failure = (status, extra = {}) => Object.assign(Error('x'), { status, ...extra })

test('a lost connection or a failing server is sent again, never given up', () => {
  // fetch rejects without a status ("Load failed", "Failed to fetch"); a cut-off reply fails to parse.
  assert.equal(saveStep(new TypeError('Load failed')), 'retry')
  assert.equal(saveStep(new SyntaxError('Unexpected token <')), 'retry')
  for (const status of [408, 429, 500, 502, 503, 504]) assert.equal(saveStep(failure(status)), 'retry')
  assert.equal(saveStep(failure(503, { maintenance: { mode: 'on' } })), 'retry', 'saved when maintenance ends')
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(retryDelay), [1000, 2000, 4000, 8000, 16000, 30000, 30000])
  assert.ok(NOTICE_AFTER > 1, 'a passing blip says nothing')
})

test('a copy that fell behind loads the latest form a few times, then says so', () => {
  const stale = failure(409, { stale: true })
  for (let i = 0; i < REBASE_LIMIT; i++) assert.equal(saveStep(stale, i), 'reload')
  assert.equal(saveStep(stale, REBASE_LIMIT), 'blocked')
})

test('an ended session, a refused answer and a closed form keep the answers', () => {
  assert.equal(saveStep(failure(401)), 'signin')
  assert.equal(saveStep(failure(400)), 'refused')
  assert.equal(saveStep(failure(409)), 'blocked', 'submitted or cycle closed')
  for (const status of [403, 404, 413]) assert.equal(saveStep(failure(status)), 'blocked')
})

function memory() {
  const data = new Map()
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

test('unsaved answers are kept per form on the device and restored, and removed once saved', () => {
  const storage = memory()
  const key = unsavedKey({ id: 41, cycleId: 'c-1' })
  assert.equal(key, 'sdf-unsaved:c-1:41')
  assert.equal(unsavedKey({ id: 41 }), null)
  assert.equal(unsavedKey(null), null)
  const queue = [
    { action: 'confirm', id: 'name', value: true, due: 5 },
    { action: 'answer', id: 'PR-BV-COUNTS', value: [{ group: 'resI', boys: 3 }], due: 9 },
    { action: 'skip', id: 'Q2', due: 9 },
  ]
  writeUnsaved(storage, key, queue, 1000)
  assert.deepEqual(readUnsaved(storage, key, 2000), [
    { action: 'confirm', id: 'name', value: true, due: 0 },
    { action: 'answer', id: 'PR-BV-COUNTS', value: [{ group: 'resI', boys: 3 }], due: 0 },
    { action: 'skip', id: 'Q2', value: undefined, due: 0 },
  ])
  assert.deepEqual(readUnsaved(storage, 'sdf-unsaved:c-1:42', 2000), [], 'another form has none')
  writeUnsaved(storage, key, [], 3000)
  assert.equal(storage.data.size, 0)
})

test('old, damaged or foreign stored entries are not restored', () => {
  const storage = memory()
  writeUnsaved(storage, 'k', [{ action: 'answer', id: 'A', value: 1 }], 0)
  assert.deepEqual(readUnsaved(storage, 'k', UNSAVED_DAYS * 86400000 + 1), [])
  storage.setItem('k', '{not json')
  assert.deepEqual(readUnsaved(storage, 'k'), [])
  storage.setItem('k', JSON.stringify({ at: Date.now(), entries: [{ action: 'submit', id: 'A' }, { action: 'answer', id: 7 }, null] }))
  assert.deepEqual(readUnsaved(storage, 'k'), [])
})

test('a device that refuses storage still lets the page save', () => {
  const broken = { getItem() { throw Error('denied') }, setItem() { throw Error('full') }, removeItem() { throw Error('denied') } }
  assert.doesNotThrow(() => writeUnsaved(broken, 'k', [{ action: 'answer', id: 'A', value: 1 }]))
  assert.doesNotThrow(() => writeUnsaved(broken, 'k', []))
  assert.deepEqual(readUnsaved(broken, 'k'), [])
})
