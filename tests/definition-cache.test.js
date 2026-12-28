import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalog } from '../server/catalog-store.js'

// A database holding one section and one question per version. The checksum the server
// would compute is the stored text of the version's rows.
function database() {
  const db = { versions: new Map(), rowReads: 0, onStamp: null, asObjects: false }
  db.put = (id, label) => db.versions.set(id, [
    { entity_id: 1, parent_entity_id: null, active: 1, applicable: 1, display_order: 0, entity_type: 'SECTION', code: 'S',
      definition: JSON.stringify({ id: 'S', label: { en: 'Section' } }) },
    { entity_id: 2, parent_entity_id: 1, active: 1, applicable: 1, display_order: 0, entity_type: 'QUESTION', code: 'Q',
      definition: JSON.stringify({ id: 'Q', type: 'text', label: { en: label } }) },
  ])
  db.q = async (sql, args = []) => {
    if (sql.includes('CRC32')) {
      db.onStamp?.()
      const rows = db.versions.get(args[0]) || []
      return [{ n: rows.length, total: JSON.stringify(rows), mixed: 0 }]
    }
    if (sql.includes('SELECT d.*')) {
      db.rowReads++
      return (db.versions.get(args[0]) || []).map((r) =>
        db.asObjects ? { ...r, definition: JSON.parse(r.definition) } : { ...r })
    }
    return []
  }
  return db
}
const version = (id) => ({ id, translation_release_id: null, portal_metadata: null })
const question = (catalog) => catalog.questions[0]

test('an unchanged version is read once, and each caller gets its own copy', async () => {
  const db = database()
  db.put(9001, 'First wording')
  const one = await readCatalog(db.q, version(9001))
  const two = await readCatalog(db.q, version(9001))
  assert.equal(db.rowReads, 1, 'the second request reads only the checksum')
  assert.deepEqual(two, one)
  question(one).label.en = 'Changed by a caller'
  one.period = { from: 'x' }
  const three = await readCatalog(db.q, version(9001))
  assert.equal(question(three).label.en, 'First wording')
  assert.equal(three.period, undefined)
})

test('any change to the definitions is read afresh', async () => {
  const db = database()
  db.put(9002, 'Before')
  await readCatalog(db.q, version(9002))
  db.put(9002, 'After')
  assert.equal(question(await readCatalog(db.q, version(9002))).label.en, 'After')
  assert.equal(db.rowReads, 2)
  assert.equal(question(await readCatalog(db.q, version(9002))).label.en, 'After')
  assert.equal(db.rowReads, 2)
})

test('definitions the driver returns as objects are not shared between requests', async () => {
  const db = database()
  db.asObjects = true
  db.put(9003, 'Shared?')
  const one = await readCatalog(db.q, version(9003))
  question(one).label.en = 'Mutated'
  question(one).extra = true
  const two = await readCatalog(db.q, version(9003))
  assert.equal(db.rowReads, 1)
  assert.equal(question(two).label.en, 'Shared?')
  assert.equal(question(two).extra, undefined)
})

test('rows that changed while they were read are not kept', async () => {
  const db = database()
  db.put(9004, 'A')
  let stamps = 0
  // The definitions change between the checksum before the read and the one after it.
  db.onStamp = () => { if (++stamps === 2) db.put(9004, 'B') }
  await readCatalog(db.q, version(9004))
  db.onStamp = null
  assert.equal(question(await readCatalog(db.q, version(9004))).label.en, 'B')
  assert.equal(db.rowReads, 2, 'read again, not served from a copy of unknown age')
})

test('only the versions read last are kept', async () => {
  const db = database()
  for (let id = 9100; id < 9110; id++) db.put(id, 'v' + id)
  for (let id = 9100; id < 9110; id++) await readCatalog(db.q, version(id))
  assert.equal(db.rowReads, 10)
  await readCatalog(db.q, version(9109))
  assert.equal(db.rowReads, 10, 'a recent version is kept')
  await readCatalog(db.q, version(9100))
  assert.equal(db.rowReads, 11, 'the oldest was let go')
})
