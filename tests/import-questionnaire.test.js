import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import mysql from 'mysql2/promise'
import { isolatedDatabase } from './mysql.js'
import { query } from '../server/database.js'
import { readCatalog, writeCatalog } from '../server/catalog-store.js'

// The isolated database is the reference; a second one is the target.
await isolatedDatabase()
delete process.env.VERCEL
const reference = process.env.MYSQL_DATABASE
const target = reference + '_import'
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
const setup = spawnSync(process.execPath, ['scripts/setup-database.js'], {
  env: { ...process.env, MYSQL_DATABASE: target },
  encoding: 'utf8',
})
assert.equal(setup.status, 0, setup.stderr)
const inTarget = (sql, values) => query(sql.replaceAll('$t', '`' + target + '`'), values)
await inTarget("INSERT INTO $t.translation_key(code) VALUES ('category/samithi/label')")
await inTarget("INSERT INTO $t.category(id,code,label_key) VALUES (7,'samithi','category/samithi/label')")
await inTarget("INSERT INTO $t.framework(id,category_id,code,portal_label) VALUES (17,7,'samithi','Samithi')")

// The reference master: a translator's Tamil for FV-04, and a question outside V1.3.
await query("INSERT INTO translation_key(code) VALUES ('category/samithi/label')")
await query("INSERT INTO translation_release(id,status) VALUES (5,'PUBLISHED')")
await query("INSERT INTO category(id,code,label_key) VALUES (7,'samithi','category/samithi/label')")
await query("INSERT INTO framework(id,category_id,code,portal_label) VALUES (17,7,'samithi','Samithi')")
const { insertId: published } = await query(
  "INSERT INTO framework_version(framework_id,version_no,translation_release_id,status) VALUES (17,2,5,'PUBLISHED')",
)
await writeCatalog(query, published, {
  sections: [{ id: 'FV', kind: 'pillar', label: { en: 'Functional Vibrancy' } }],
  questions: [
    {
      id: 'FV-04',
      section: 'FV',
      type: 'text',
      label: {
        en: 'What proportion of children eligible to progress from one Bal Vikas group to the next generally continue?',
        ta: 'மொழிபெயர்ப்பாளர் திருத்தம்',
      },
    },
    { id: 'TEST-99', section: 'FV', type: 'text', label: { en: 'A question outside V1.3' } },
  ],
  indicators: [],
  dataPoints: [],
})

const run = (...args) =>
  spawnSync(process.execPath, ['scripts/import-questionnaire.js', '--to', target, '--reference', reference, ...args], {
    env: process.env,
    encoding: 'utf8',
  })
const drafts = () =>
  inTarget("SELECT * FROM $t.framework_version WHERE framework_id=17 AND status='DRAFT'")

test('--check reports the questionnaire and changes nothing', async () => {
  const preview = run('--check')
  assert.equal(preview.status, 0, preview.stdout + preview.stderr)
  assert.match(preview.stdout, /a new working draft "Questionnaire V1\.3"/)
  assert.match(preview.stdout, /Sections: 9 pillars and Unit profile, Reflections\./)
  assert.match(preview.stdout, /Questions: 128, /)
  assert.match(preview.stdout, /Translations: \d+ phrases in 11 languages .+, 0 missing\./)
  assert.match(preview.stdout, /only in .+, not imported: TEST-99/)
  assert.match(preview.stdout, /Nothing was changed\./)
  assert.equal((await drafts()).length, 0)
})

test('imports V1.3 into a new working draft, translated, and leaves it a draft', async () => {
  const result = run()
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const [draft, ...others] = await drafts()
  assert.equal(others.length, 0)
  assert.equal(draft.edition_name, 'Questionnaire V1.3')
  assert.equal(draft.version_no, 0)
  assert.equal(
    Number((await inTarget("SELECT COUNT(*) AS n FROM $t.framework_version WHERE status<>'DRAFT'"))[0].n),
    0,
  )
  // Read the draft from the target, as the portal does.
  const db = await mysql.createConnection({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT),
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: target,
  })
  const catalog = await readCatalog(async (sql, values = []) => (await db.execute(sql, values))[0], draft).finally(() =>
    db.end(),
  )
  assert.equal(catalog.sections.filter((s) => s.kind === 'pillar').length, 9)
  assert.equal(catalog.questions.length, 128)
  assert.equal(catalog.dataPoints.length, 121)
  const fv04 = catalog.questions.find((x) => x.id === 'FV-04')
  assert.equal(fv04.label.ta, 'மொழிபெயர்ப்பாளர் திருத்தம்')
  assert.equal(Object.keys(fv04.label).length, 12)
  assert.equal(Object.keys(fv04.options[0].label).length, 12)
  assert.equal(catalog.questions.find((x) => x.id === 'TEST-99'), undefined)
  const actions = (await inTarget("SELECT action_code AS a FROM $t.audit_event WHERE object_type='FRAMEWORK' ORDER BY id")).map(
    (r) => r.a,
  )
  assert.deepEqual(actions, ['blankMasterDraft', 'saveConfig'])
})

test('a working draft that already has questions is left unchanged', async () => {
  const again = run()
  assert.equal(again.status, 1)
  assert.match(again.stderr, /already has 11 sections and 128 questions\. Nothing was imported\./)
  assert.equal((await drafts()).length, 1)
})
