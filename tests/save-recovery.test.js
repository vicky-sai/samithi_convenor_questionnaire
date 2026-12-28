import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HOLD_MS, NOTICE_AFTER, REBASE_LIMIT, UNSAVED_DAYS, dueNow, holdFor, readUnsaved, retryDelay, saveStep, unsavedKey, writeUnsaved,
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

test('an answer waits for the respondent to move on; other actions are sent at once', () => {
  assert.equal(holdFor('answer'), HOLD_MS)
  assert.ok(HOLD_MS >= 2000 && HOLD_MS <= 10000, 'long enough to merge taps, short enough to bound a device switch')
  for (const action of ['confirm', 'skip', 'clear', 'submit']) assert.equal(holdFor(action), 0)
})

test('moving on makes every waiting answer due, but leaves the one being sent alone', () => {
  const now = 1000
  const sent = { action: 'answer', id: 'A', value: 1, due: now + 4000 }
  const waiting = { action: 'answer', id: 'B', value: 2, due: now + 5000 }
  const due = { action: 'skip', id: 'C', due: now - 10 }
  const after = dueNow([sent, waiting, due], now, sent)
  assert.equal(after[0], sent, 'the entry in flight keeps its identity, so it is removed once saved')
  assert.deepEqual(after[1], { ...waiting, due: now })
  assert.equal(after[2], due)
  const settled = [due]
  assert.equal(dueNow(settled, now), settled, 'nothing waiting: the same queue, no new render')
  assert.equal(dueNow([], now).length, 0)
})
