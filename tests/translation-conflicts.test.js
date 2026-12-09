import assert from 'node:assert/strict'
import test from 'node:test'
import { keepUnsavedWork } from '../src/data/translation-conflicts.js'

const list = (fields) => ({
  revision: 1,
  items: [{ group: 'questions', id: 'q', fields }],
})
const phrase = (key, text, status = 'draft') => ({ key, text, status })

test('a save conflict keeps unsaved wording and marks only phrases changed in another session', () => {
  const before = list([
    phrase('untouched', 'A'),
    phrase('edited', 'B'),
    phrase('both', 'C'),
    phrase('same', 'D'),
    phrase('reviewed', 'E'),
    phrase('reviewed-elsewhere', 'F'),
    phrase('deleted', 'G'),
  ])
  const after = list([
    phrase('untouched', 'A'),
    phrase('edited', 'B'),
    // Another translator saved this phrase and the next one.
    phrase('both', 'Their C', 'reviewed'),
    phrase('same', 'Typed D'),
    phrase('reviewed', 'E'),
    phrase('reviewed-elsewhere', 'F', 'approved'),
  ])
  const kept = keepUnsavedWork({
    before,
    after,
    changes: {
      edited: 'My B',
      both: 'My C',
      same: 'Typed D',
      deleted: 'My G',
    },
    reviews: { reviewed: 'reviewed', 'reviewed-elsewhere': 'reviewed' },
  })
  // Typed text is kept, except where the other session saved the same text.
  assert.deepEqual(kept.changes, { edited: 'My B', both: 'My C' })
  // A review mark stays only on wording that did not change.
  assert.deepEqual(kept.reviews, { reviewed: 'reviewed' })
  assert.deepEqual(kept.conflicts, {
    both: phrase('both', 'Their C', 'reviewed'),
    'reviewed-elsewhere': phrase('reviewed-elsewhere', 'F', 'approved'),
  })
  assert.equal(kept.removed, 1)
})

test('a conflict elsewhere in the edition keeps all unsaved work without marks', () => {
  const fields = [phrase('a', 'One'), phrase('b', 'Two', 'reviewed')]
  const kept = keepUnsavedWork({
    before: list(fields),
    after: { ...list(fields), revision: 2 },
    changes: { a: 'Uno' },
    reviews: { b: 'approved' },
  })
  assert.deepEqual(kept, {
    changes: { a: 'Uno' },
    reviews: { b: 'approved' },
    conflicts: {},
    removed: 0,
  })
})
