import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { database } from '../server/database.js'
import { get, versionCatalog } from '../server/store.js'

test('backfills legacy drafts and published catalogues without changing a submitted form', async (t) => {
  const pg = new PGlite()
  t.after(() => pg.close())
  const queryFor =
    (db) =>
    async (sql, args = []) => {
      const r = await db.query(sql, args)
      return { rows: r.rows, changed: r.affectedRows }
    }
  t.mock.method(database, 'connect', async () => ({
    query: queryFor(pg),
    transaction: (fn) => pg.transaction((tx) => fn(queryFor(tx))),
    close: async () => {},
  }))
  await pg.exec(`
    CREATE TABLE sdf_frameworks(id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
    CREATE TABLE sdf_versions(framework_id TEXT NOT NULL,version INTEGER NOT NULL,catalog TEXT NOT NULL,PRIMARY KEY(framework_id,version));
    CREATE TABLE sdf_forms(id TEXT PRIMARY KEY,revision INTEGER NOT NULL DEFAULT 0,has_submitted BOOLEAN NOT NULL DEFAULT FALSE,payload TEXT NOT NULL);
  `)
  const archived = {
    sections: [
      { id: 'FV', kind: 'pillar', label: { en: 'Functional vibrancy' } },
    ],
    questions: [
      {
        id: 'old',
        section: 'FV',
        type: 'number',
        label: { en: 'Activity count' },
      },
    ],
    indicators: [
      {
        id: 'old-indicator',
        section: 'FV',
        label: { en: 'Activity' },
        classification: 'C',
        questions: ['old'],
      },
    ],
  }
  const draft = structuredClone(archived)
  draft.questions[0].label.en = 'Revised activity count'
  await pg.query('INSERT INTO sdf_versions VALUES ($1,1,$2)', [
    'samithi',
    JSON.stringify(archived),
  ])
  await pg.query('INSERT INTO sdf_frameworks VALUES ($1,6,$2)', [
    'samithi',
    JSON.stringify({ label: 'Samithi', published: 1, draft, audit: [] }),
  ])
  const form = JSON.stringify({
    answers: { old: 8 },
    version: 1,
    has_submitted: true,
  })
  await pg.query('INSERT INTO sdf_forms VALUES ($1,7,true,$2)', ['unit', form])
  const migrated = await versionCatalog('samithi', 1)
  assert.equal(migrated.sections[0].label.en, 'Functional Vibrancy')
  assert.equal(migrated.indicators[0].inputLinks.old.source, 'confirmed')
  assert.equal(migrated.indicators[0].inputLinks.old.active, true)
  assert.equal((await get('form', 'unit')).cycleId, 'initial')
  const frame = await get('framework', 'samithi')
  assert.equal(frame.revision, 6)
  assert.equal(frame.draft.questions[0].label.en, 'Revised activity count')
  assert.equal(
    (await pg.query('SELECT catalog FROM sdf_versions')).rows[0].catalog,
    JSON.stringify(archived),
  )
  assert.deepEqual(
    (await pg.query('SELECT revision,has_submitted,payload FROM sdf_forms'))
      .rows[0],
    { revision: 7, has_submitted: true, payload: form },
  )
})
