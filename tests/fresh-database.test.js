import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { isolatedDatabase } from './mysql.js'
import { query } from '../server/database.js'

await isolatedDatabase({ provision: false })
const setup = (...args) =>
  execFileSync(process.execPath, ['scripts/setup-database.js', ...args], { encoding: 'utf8' })
const tables = async () =>
  (
    await query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY 1",
    )
  ).map((row) => row.name)
const migrations = readdirSync('db/migrations').filter((name) => /^\d{3}_\w+\.sql$/.test(name))
const installed = readdirSync('db/mariadb').flatMap((file) =>
  [...readFileSync('db/mariadb/' + file, 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(
    (match) => match[1],
  ),
)

test('setup creates every table of an empty database and changes nothing when rerun', async () => {
  assert.deepEqual(await tables(), [])
  assert.match(setup('--check'), /The database is empty/)
  assert.deepEqual(await tables(), [], '--check changes nothing')

  assert.match(
    setup(),
    new RegExp(`Database ready: ${migrations.length} migrations applied, \\d+ tables created\\.`),
  )
  const created = await tables()
  for (const name of [
    'sdf_schema_migration',
    'translation_key',
    'translation_entry',
    'translation_release_locale',
    'portal_setting',
    ...installed,
  ])
    assert.ok(created.includes(name), name + ' is created')
  assert.ok(installed.includes('question_assessment_rule'))
  assert.ok(installed.includes('role_translation_language'))
  const [{ n }] = await query(
    'SELECT COUNT(*) AS n FROM sdf_schema_migration WHERE completed_at IS NOT NULL',
  )
  assert.equal(Number(n), migrations.length)

  assert.match(setup('--check'), /Migrations to apply: none\. Missing assessment and translation tables: none\./)
  assert.match(setup(), /Database ready: 0 migrations applied, 0 tables created\./)
  assert.deepEqual(await tables(), created)
})
