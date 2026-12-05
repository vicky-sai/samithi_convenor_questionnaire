import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { isolatedDatabase } from './mysql.js'
import { query } from '../server/database.js'
import { get, versionCatalog } from '../server/store.js'

await isolatedDatabase()
test('language migration removes unsupported locales and preserves retained text and release membership', async () => {
  // Recreate the pre-005 locale constraints in this suite's disposable database.
  await query('ALTER TABLE response DROP FOREIGN KEY fk_response_text_language')
  await query('ALTER TABLE language_locale DROP CONSTRAINT ck_portal_language')
  await query('DELETE FROM sdf_schema_migration WHERE version_no=5')
  await query(
    "INSERT INTO language_locale(code,native_name) VALUES ('zz','Fixture'),('ta','தமிழ்')",
  )
  await query("UPDATE language_locale SET fallback_code='zz' WHERE code='ta'")
  await query(
    "INSERT INTO translation_release(id,status) VALUES (11,'PUBLISHED')",
  )
  await query(
    "INSERT INTO translation_release_locale VALUES (11,'zz',NULL),(11,'ta','zz')",
  )
  await query("INSERT INTO translation_key(id,code) VALUES (6,'test/migrate')")
  for (const [locale, wording] of [
    ['zz', 'Fixture'],
    ['ta', 'சேவை'],
  ])
    await query(
      "INSERT INTO translation_entry VALUES (11,6,?,?,REPEAT('a',64),'APPROVED')",
      [locale, wording],
    )
  execFileSync(process.execPath, ['scripts/migrate.js'])
  assert.deepEqual(
    await query('SELECT code,fallback_code FROM language_locale'),
    [{ code: 'ta', fallback_code: null }],
  )
  assert.deepEqual(
    await query(
      'SELECT locale_code,fallback_locale_code FROM translation_release_locale',
    ),
    [{ locale_code: 'ta', fallback_locale_code: null }],
  )
  assert.deepEqual(
    await query('SELECT locale_code,content,status FROM translation_entry'),
    [{ locale_code: 'ta', content: 'சேவை', status: 'APPROVED' }],
  )
  await assert.rejects(
    query(
      "INSERT INTO language_locale(code,native_name) VALUES ('zz','Fixture')",
    ),
    (e) => [3819, 4025].includes(e.errno),
  )
})
test('reads imported entity IDs, parent relationships, translations and pinned cycle dates', async () => {
  // These rows have the structure of the catalogue imported before the portal cutover.
  await query("INSERT INTO translation_key(id,code) VALUES (8,'section/label')")
  await query(
    "INSERT INTO language_locale(code,native_name) VALUES ('en','English')",
  )
  await query(
    "INSERT INTO translation_release(id,status) VALUES (17,'PUBLISHED')",
  )
  await query("INSERT INTO translation_release_locale VALUES (17,'en',NULL)")
  await query(
    "INSERT INTO translation_entry VALUES (17,8,'en','Imported wording',REPEAT('a',64),'APPROVED')",
  )
  await query(
    "INSERT INTO category(id,code,label_key) VALUES (22,'custom','section/label')",
  )
  await query(
    "INSERT INTO framework(id,category_id,code) VALUES (42,22,'custom')",
  )
  await query(
    "INSERT INTO framework_version(id,framework_id,version_no,translation_release_id,status) VALUES (103,42,1,17,'PUBLISHED')",
  )
  await query(
    "INSERT INTO master_entity(id,entity_type,code) VALUES (301,'PILLAR','FV'),(302,'QUESTION','count')",
  )
  for (const [id, parent, body] of [
    [
      301,
      null,
      { id: 'FV', kind: 'pillar', label: { translationKey: 'section/label' } },
    ],
    [
      302,
      301,
      {
        id: 'count',
        type: 'number',
        label: { translationKey: 'section/label' },
      },
    ],
  ])
    await query(
      'INSERT INTO version_definition(version_id,entity_id,parent_entity_id,active,display_order,definition) VALUES (103,?,?,1,0,?)',
      [id, parent, JSON.stringify(body)],
    )
  await query(
    "INSERT INTO assessment_cycle(AssessmentCycleID,name,source_code,reference_start,reference_end,timezone,status,policy) VALUES (7,'Initial','initial','2025-01-01','2025-12-31','Asia/Kolkata','OPEN','{}')",
  )
  await query(
    'INSERT INTO cycle_framework(cycle_id,category_id,version_id,framework_id) VALUES (7,22,103,42)',
  )
  await query(
    "INSERT INTO master_entity(id,entity_type,code) VALUES (303,'DATA_POINT','unit.count')",
  )
  await query(
    'INSERT INTO version_definition(version_id,entity_id,active,display_order,definition) VALUES (103,303,1,0,?)',
    [JSON.stringify({ path: 'unit.count', origin: 'legacy-source-path' })],
  )
  await query("INSERT INTO definition_source VALUES (103,302,'VALUE',303)")
  execFileSync(process.execPath, ['scripts/migrate.js'])
  const f = await get('framework', 'custom')
  assert.equal(f.label, 'Imported wording')
  const c = await versionCatalog('custom', 1)
  assert.equal(c.dataPoints[0].id, 'unit.count')
  assert.equal(c.questions[0].dataPoint, 'unit.count')
  assert.equal(c.questions[0].section, 'FV')
  assert.deepEqual(c.questions[0].label, { en: 'Imported wording' })
  assert.deepEqual(c.period, { from: '2025-01-01', to: '2025-12-31' })
  assert.deepEqual(
    (
      await query('SELECT entity_id FROM version_definition ORDER BY entity_id')
    ).map((r) => r.entity_id),
    [301, 302, 303],
  )
  assert.equal((await query('SELECT COUNT(*) AS n FROM app_user'))[0].n, 0)
})
