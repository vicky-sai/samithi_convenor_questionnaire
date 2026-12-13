import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { isolatedDatabase } from './mysql.js'
import { query } from '../server/database.js'
import { portal } from '../server/portal.js'
import { languages } from '../src/data/catalog.js'

await isolatedDatabase({ provision: false })
delete process.env.VERCEL
Object.assign(process.env, {
  SYSTEM_ADMIN_PHONES: '9000000201, 9000000202',
  ADMIN_PASSWORD: 'fresh-database-test-password',
  SESSION_SECRET: 'fresh-database-test-only-secret-123456789',
})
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
const admin = async (phone) => {
  const [row] = await query(
    'SELECT active,portal_profile AS profile FROM app_user WHERE external_subject=?',
    [phone],
  )
  return row && { active: !!row.active, ...(typeof row.profile === 'string' ? JSON.parse(row.profile) : row.profile) }
}
async function call(action, params = {}, cookie = '') {
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v
    },
    end(raw) {
      this.body = JSON.parse(raw)
    },
  }
  await portal({ method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: { action, ...params } }, res)
  return res
}

test('setup creates every table and starter record of an empty database and changes nothing when rerun', async () => {
  assert.deepEqual(await tables(), [])
  assert.match(setup('--check'), /The database is empty/)
  assert.deepEqual(await tables(), [], '--check changes nothing')

  const first = setup()
  assert.match(first, new RegExp(`Database ready: ${migrations.length} migrations applied, \\d+ tables created\\.`))
  assert.match(
    first,
    new RegExp(`Starter records: ${languages.length} languages added, 1 published translation release added, 4 classification names set, system administrators 2 created and 0 updated\\.`),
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

  assert.deepEqual(
    (await query('SELECT code FROM language_locale ORDER BY code')).map((r) => r.code),
    languages.map(({ id }) => id).sort(),
  )
  assert.equal(
    Number((await query("SELECT COUNT(*) AS n FROM translation_release WHERE status='PUBLISHED'"))[0].n),
    1,
  )
  assert.deepEqual(
    await query('SELECT code,display_name AS name FROM indicator_classification ORDER BY display_order'),
    [
      { code: 'E', name: 'Essential' },
      { code: 'C', name: 'Core' },
      { code: 'EN', name: 'Enrichment' },
      { code: 'D', name: 'Diagnostic' },
    ],
  )
  for (const phone of ['9000000201', '9000000202']) {
    const account = await admin(phone)
    assert.equal(account.active, true)
    assert.equal(account.role, 'admin')
    assert.equal(account.name, 'System administrator')
    assert.ok(account.rights.includes('users') && account.rights.includes('frameworks'))
  }

  assert.match(
    setup('--check'),
    /Migrations to apply: none\. Missing assessment and translation tables: none\. Missing starter records: none\./,
  )
  const again = setup()
  assert.match(again, /Database ready: 0 migrations applied, 0 tables created\./)
  assert.match(again, /0 languages added, 0 published translation release added, 0 classification names set, system administrators 0 created and 0 updated\./)
  assert.deepEqual(await tables(), created)
})

test('a number added to SYSTEM_ADMIN_PHONES makes its existing account an active administrator', async () => {
  await query(
    `INSERT INTO app_user(external_subject,active,portal_profile)
     VALUES ('9000000203',0,JSON_OBJECT('name','Existing member','role','convenor','rights',JSON_ARRAY()))`,
  )
  process.env.SYSTEM_ADMIN_PHONES += ',9000000203'
  assert.match(setup('--check'), /Missing starter records: 1 of 3 system administrator accounts\./)
  assert.match(setup(), /system administrators 0 created and 1 updated\./)
  const account = await admin('9000000203')
  assert.equal(account.active, true)
  assert.equal(account.role, 'admin')
  assert.equal(account.name, 'Existing member')
  assert.equal(account.audit.at(-1).actor, 'SYSTEM_ADMIN_PHONES')
})

test('the first system administrator signs in with the password on the new database', async () => {
  const request = await call('requestOtp', { phone: '9000000201' })
  assert.equal(request.statusCode, 200)
  assert.equal(request.body.method, 'password')
  const signedIn = await call('verifyPassword', {
    challenge: request.body.challenge,
    password: process.env.ADMIN_PASSWORD,
  })
  assert.equal(signedIn.statusCode, 200)
  const cookie = signedIn.headers['Set-Cookie'].split(';')[0]
  const state = await call('state', {}, cookie)
  assert.equal(state.statusCode, 200)
  assert.equal(state.body.profile.role, 'admin')
})
