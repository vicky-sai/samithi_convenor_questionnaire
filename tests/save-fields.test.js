import test from 'node:test'
import assert from 'node:assert/strict'
import { questionFields } from '../server/form-store.js'
import { entityCode } from '../server/catalog-store.js'

// A version's question rows, as master_entity and version_definition hold them. The fake
// answers the two queries questionFields makes and counts the rows each one reads.
function database(questions) {
  const rows = questions.map(([entity_id, id, code = entityCode(id, [])]) => ({ entity_id, id, code }))
  const db = { lookups: 0, scans: 0, read: 0 }
  db.q = async (sql, args) => {
    if (sql.includes('m.code IN')) {
      db.lookups++
      const [versionId, ...codes] = args
      assert.equal(versionId, 7)
      const found = rows.filter((r) => codes.includes(r.code))
      db.read += found.length
      return found.map((r) => ({ entity_id: r.entity_id, code: r.code, id: r.id }))
    }
    db.scans++
    db.read += rows.length
    return rows.map((r) => ({ entity_id: r.entity_id, code: r.id }))
  }
  return db
}
const many = Array.from({ length: 200 }, (_, i) => [100 + i, 'Q-' + i])

test('only the answered questions are read', async () => {
  const db = database(many)
  const ids = await questionFields(db.q, 7, ['Q-3', 'Q-150'])
  assert.deepEqual([...ids], [['Q-3', 103], ['Q-150', 250]])
  assert.equal(db.lookups, 1)
  assert.equal(db.scans, 0, 'the version is not scanned')
  assert.equal(db.read, 2)
})

test('a long question id is found by its stored code', async () => {
  const long = 'PR-' + 'X'.repeat(140)
  assert.notEqual(entityCode(long, []), long, 'the stored code is shortened')
  const db = database([[5, long], ...many])
  const ids = await questionFields(db.q, 7, [long])
  assert.equal(ids.get(long), 5)
  assert.equal(db.scans, 0)
})

test('nothing is read when there are no answers', async () => {
  const db = database(many)
  assert.equal((await questionFields(db.q, 7, [])).size, 0)
  assert.equal(db.lookups + db.scans, 0)
})

test('a question not found by its code makes the whole version be read, as before', async () => {
  // Its definition id differs from the id its code was built from.
  const db = database([[1, 'Q-A'], [2, 'Q-B', 'OLD-CODE']])
  const ids = await questionFields(db.q, 7, ['Q-A', 'Q-B'])
  assert.deepEqual([...ids], [['Q-A', 1], ['Q-B', 2]])
  assert.equal(db.scans, 1)
})

test('an answer with no question in the version still has no field', async () => {
  const db = database(many)
  const ids = await questionFields(db.q, 7, ['Q-1', 'NOT-IN-VERSION'])
  assert.equal(ids.has('NOT-IN-VERSION'), false, 'saveForm refuses it, as before')
  assert.equal(ids.get('Q-1'), 101)
  assert.equal(db.scans, 1)
})
