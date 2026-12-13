import mysql from 'mysql2/promise'
import { randomUUID, createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { after } from 'node:test'
import { close, transaction } from '../server/database.js'
import { baseline, newForm, roster } from '../server/fixtures.js'
import { insertRows, writeCatalog } from '../server/catalog-store.js'
import { saveAccount } from '../server/store.js'
import { saveForm } from '../server/form-store.js'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

// `provision: false` leaves the database empty, for tests of the setup itself.
export async function isolatedDatabase({ provision = true } = {}) {
  const name = 'sdf_test_' + randomUUID().replaceAll('-', '')
  const host = process.env.MYSQL_TEST_HOST
  if (!host) throw new Error('Set MYSQL_TEST_HOST to a disposable MariaDB test server.')
  const port = process.env.MYSQL_TEST_PORT || '3306'
  const user = process.env.MYSQL_TEST_USER || 'root'
  const password = process.env.MYSQL_TEST_PASSWORD || ''
  const admin = await mysql.createConnection({
    host,
    port: Number(port),
    user,
    password,
  })
  try {
    await admin.query(
      'CREATE DATABASE ' + name + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin',
    )
  } catch (error) {
    await admin.end()
    throw error
  }
  after(async () => {
    await close()
    try {
      await admin.query('DROP DATABASE ' + name)
    } finally {
      await admin.end()
    }
  })
  Object.assign(process.env, {
    SAICONNECT_ROLES_LIVE: 'false',
    // Tests sign members in with administrator-issued codes unless a test turns SMS on.
    SDF_TESTING_MODE: 'true',
    MYSQL_DATABASE: name,
    MYSQL_HOST: host,
    MYSQL_PORT: port,
    MYSQL_USER: user,
    MYSQL_PASSWORD: password,
  })
  delete process.env.MYSQL_SSL_CA
  if (!provision) return
  execFileSync(process.execPath, ['scripts/migrate.js'], { stdio: 'pipe' })
  execFileSync(process.execPath, ['scripts/install-question-assessment.js'])
  execFileSync(process.execPath, ['scripts/install-translation-scope.js'])
}

export async function selectUnit(q, phone, cycle) {
  await q(
    `INSERT INTO organisation_snapshot(AssessmentCycleID,AdminLevelID,LocaleID,unit_id,name,category_id,selected,captured_at)
    SELECT c.AssessmentCycleID,-1,u.id,u.id,u.source_key,cat.id,1,UTC_TIMESTAMP(6)
    FROM stable_unit u JOIN app_user a ON a.external_subject=u.source_key
    JOIN category cat ON cat.code=JSON_UNQUOTE(JSON_EXTRACT(a.portal_profile,'$.category'))
    JOIN assessment_cycle c ON c.source_code=? WHERE u.source_key=?`,
    [cycle, phone],
  )
}

export async function seedPortal() {
  const fixture = new URL(
    './fixtures/question-languages.json.gz',
    import.meta.url,
  )
  const dictionaries = JSON.parse(
    gunzipSync(readFileSync(fixture)).toString('utf8'),
  )
  await transaction(async (q) => {
    const release = (
      await q("INSERT INTO translation_release(status) VALUES ('PUBLISHED')")
    ).insertId
    const locales = ['en', ...Object.keys(dictionaries)]
    await insertRows(
      q,
      'language_locale',
      ['code', 'native_name'],
      locales.map((l) => [l, l]),
    )
    await insertRows(
      q,
      'translation_release_locale',
      ['release_id', 'locale_code'],
      locales.map((l) => [release, l]),
    )
    const phrases = [
      ...new Set(Object.values(dictionaries).flatMap((p) => Object.keys(p))),
    ]
    await insertRows(
      q,
      'translation_key',
      ['code'],
      phrases.map((_, i) => ['test/' + i]),
    )
    const keys = await q('SELECT id,code FROM translation_key')
    const entries = []
    for (const { id, code } of keys) {
      const en = phrases[Number(code.slice(5))]
      const hash = createHash('sha256').update(en).digest('hex')
      for (const l of locales) {
        const text = l === 'en' ? en : dictionaries[l]?.[en]
        if (text) entries.push([release, id, l, text, hash, 'DRAFT'])
      }
    }
    await insertRows(
      q,
      'translation_entry',
      [
        'release_id',
        'key_id',
        'locale_code',
        'content',
        'source_hash',
        'status',
      ],
      entries,
    )
    const cycle = (
      await q(
        `INSERT INTO assessment_cycle(name,source_code,reference_start,reference_end,timezone,status,policy)
      VALUES ('Initial assessment cycle','initial',?,?,'Asia/Kolkata','OPEN','{}')`,
        [baseline.period.from, baseline.period.to],
      )
    ).insertId
    for (const [code, label] of [
      ['samithi', 'Samithi'],
      ['bhajan-mandali', 'Bhajana Mandali'],
    ]) {
      const key = 'category/' + code + '/label'
      await q('INSERT INTO translation_key(code) VALUES (?)', [key])
      const cat = (
        await q('INSERT INTO category(code,label_key) VALUES (?,?)', [
          code,
          key,
        ])
      ).insertId
      const frame = (
        await q(
          'INSERT INTO framework(category_id,code,portal_label) VALUES (?,?,?)',
          [cat, code, label],
        )
      ).insertId
      const version = (
        await q(
          "INSERT INTO framework_version(framework_id,version_no,translation_release_id,status) VALUES (?,1,?,'PUBLISHED')",
          [frame, release],
        )
      ).insertId
      await writeCatalog(q, version, baseline)
      await q(
        'INSERT INTO cycle_framework(cycle_id,category_id,framework_id,version_id) VALUES (?,?,?,?)',
        [cycle, cat, frame, version],
      )
    }
    for (const [i, [code, name]] of [
      ['E', 'Essential'],
      ['C', 'Core'],
      ['EN', 'Enrichment'],
      ['D', 'Diagnostic'],
    ].entries())
      await q(
        'UPDATE indicator_classification SET display_name=?,display_order=? WHERE code=?',
        [name, i, code],
      )
    for (const a of roster) {
      await saveAccount(q, a.phone, a, null)
      if (a.role === 'convenor') await selectUnit(q, a.phone, 'initial')
      if (['9000000102', '9000000103'].includes(a.phone))
        await saveForm(q, newForm(a, 1, baseline, true), null)
    }
  })
}
