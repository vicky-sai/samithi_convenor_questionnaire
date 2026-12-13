import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import mysql from 'mysql2/promise'
import { isolatedDatabase } from './mysql.js'
import { query } from '../server/database.js'

await isolatedDatabase()
delete process.env.VERCEL
const source = process.env.MYSQL_DATABASE
const target = source + '_copy'
const admin = await mysql.createConnection({
  host: process.env.MYSQL_HOST,
  port: Number(process.env.MYSQL_PORT),
  user: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD,
})
await admin.query(`CREATE DATABASE ${target} CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`)
after(async () => {
  try {
    await admin.query(`DROP DATABASE ${target}`)
  } finally {
    await admin.end()
  }
})
const copy = (...args) =>
  spawnSync(process.execPath, ['scripts/copy-configuration.js', ...args], {
    env: { ...process.env, SYSTEM_ADMIN_PHONES: '9000000301,9000000302' },
    encoding: 'utf8',
  })
const inTarget = (sql) => query(sql.replaceAll('$t', '`' + target + '`'))

// Configuration in the source, and questionnaire content that must stay behind.
await query("INSERT INTO language_locale(code,native_name) VALUES ('en','English (source)'),('ta','தமிழ்')")
await query("INSERT INTO app_user(external_subject,portal_profile) VALUES ('9000000301',JSON_OBJECT('name','Source Admin','role','admin'))")
const [{ id: editor }] = await query("SELECT id FROM app_user WHERE external_subject='9000000301'")
await query("INSERT INTO app_role(id,code,portal_name) VALUES (41,'portal-role','Regional translators'),(42,'legacy-role',NULL)")
await query("INSERT INTO role_permission VALUES (41,'translate'),(41,'audit'),(42,'audit')")
await query("INSERT INTO role_translation_language VALUES (41,'ta')")
await query("INSERT INTO sai_admin_profile(sai_id,name,mobile,active) VALUES ('123456','Profile Admin','9000000302',1)")
await query("INSERT INTO sai_admin_role VALUES ('123456',41)")
await query("INSERT INTO admin_role_translation_language VALUES ('123456',41,'ta')")
await query(
  `INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only)
   VALUES ('Live convenors','unit',JSON_ARRAY(),1,0,1,0)`,
)
await query("INSERT INTO portal_setting(setting_key,value_json,updated_by) VALUES ('gradeVisibility','{}',?)", [editor])
await query("UPDATE organisation_service SET endpoint_path='/api/v2/hierarchy' WHERE service_code='hierarchy'")
await query("INSERT INTO category(code,label_key) VALUES ('samithi','category/samithi/label')")
await query("INSERT INTO framework(category_id,code) SELECT id,'samithi' FROM category")

test('--check reports what would be copied and changes nothing', async () => {
  const run = copy('--to', target, '--check')
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /sai_admin_profile: 1 rows/)
  assert.match(run.stdout, /has 0 tables\. Nothing was changed\./)
})

test('copies the configuration into a new database, without questionnaire content', async () => {
  const run = copy('--to', target)
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.match(run.stdout, /Copied the configuration from .+; 2 system administrator names taken from/)

  assert.deepEqual(
    (await inTarget('SELECT id,portal_name AS name FROM $t.app_role ORDER BY id')).map((r) => [r.id, r.name]),
    [[41, 'Regional translators']],
  )
  assert.deepEqual(
    (await inTarget('SELECT permission_code AS code FROM $t.role_permission ORDER BY 1')).map((r) => r.code),
    ['audit', 'translate'],
  )
  assert.equal((await inTarget('SELECT * FROM $t.role_translation_language')).length, 1)
  assert.equal((await inTarget("SELECT * FROM $t.sai_admin_profile WHERE sai_id='123456'")).length, 1)
  assert.equal((await inTarget('SELECT * FROM $t.admin_role_translation_language')).length, 1)
  assert.equal((await inTarget("SELECT * FROM $t.sai_permission_rule WHERE name='Live convenors'")).length, 1)
  const [setting] = await inTarget("SELECT updated_by FROM $t.portal_setting WHERE setting_key='gradeVisibility'")
  assert.equal(setting.updated_by, null)
  assert.deepEqual(await inTarget('SELECT service_code,endpoint_path FROM $t.organisation_service'), [
    { service_code: 'hierarchy', endpoint_path: '/api/v2/hierarchy' },
  ])
  // Source names win; starter records the source lacks are kept.
  assert.equal((await inTarget("SELECT native_name AS n FROM $t.language_locale WHERE code='en'"))[0].n, 'English (source)')
  assert.equal(Number((await inTarget('SELECT COUNT(*) AS n FROM $t.language_locale'))[0].n), 12)
  assert.equal((await inTarget("SELECT display_name AS n FROM $t.indicator_classification WHERE code='E'"))[0].n, 'Essential')

  assert.equal(Number((await inTarget('SELECT COUNT(*) AS n FROM $t.framework'))[0].n), 0)
  assert.equal(Number((await inTarget('SELECT COUNT(*) AS n FROM $t.category'))[0].n), 0)
  const admins = await inTarget(
    "SELECT external_subject AS phone,JSON_UNQUOTE(JSON_EXTRACT(portal_profile,'$.name')) AS name, JSON_UNQUOTE(JSON_EXTRACT(portal_profile,'$.role')) AS role FROM $t.app_user ORDER BY 1",
  )
  assert.deepEqual(admins, [
    { phone: '9000000301', name: 'Source Admin', role: 'admin' },
    { phone: '9000000302', name: 'Profile Admin', role: 'admin' },
  ])
  assert.equal(Number((await inTarget("SELECT COUNT(*) AS n FROM $t.audit_event WHERE action_code='Copy configuration'"))[0].n), 1)
})

test('a database already in use is left unchanged', async () => {
  const run = copy('--to', target)
  assert.equal(run.status, 1)
  assert.match(run.stderr, /is already in use \(1 app_role rows, 1 sai_admin_profile rows, 1 portal_setting rows, 1 sai_permission_rule rows\)\. Nothing was copied\./)
  assert.equal(Number((await inTarget("SELECT COUNT(*) AS n FROM $t.audit_event WHERE action_code='Copy configuration'"))[0].n), 1)
})
