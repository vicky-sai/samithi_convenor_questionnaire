import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseline, newForm, roster } from './fixtures.js'
import { cycleOpenSql } from './cycle-window.js'
import { database } from './database.js'
import {
  readCatalog,
  writeCatalog,
  catalogMetadata,
  clearDraft,
} from './catalog-store.js'

const tables = {
  account: 'sdf_accounts',
  framework: 'sdf_frameworks',
  form: 'sdf_forms',
}
const duplicate = (e) => e.code === '23505'
let ready
async function prepareSchema(q) {
  const sql = readFileSync(join(process.cwd(), 'db/schema.sql'), 'utf8')
  for (let statement of sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)) {
    await q(statement)
  }
}
function normalizeImportedTitles(catalog) {
  for (const section of catalog.sections) {
    const standard = baseline.sections.find(
      (s) => s.kind === 'pillar' && s.id === section.id,
    )
    if (
      standard &&
      section.label?.en?.toLowerCase() === standard.label.en.toLowerCase()
    )
      section.label.en = standard.label.en
  }
  return catalog
}
const catalogMarker = 'category-catalog-rows-v1'
const cycleMarker = 'assessment-cycles-v1'
const marker = 'question-languages-v1'
async function initialize() {
  const db = await database.connect()
  try {
    try {
      if (
        (await db.query('SELECT id FROM sdf_migrations WHERE id=$1', [marker]))
          .rows.length
      )
        return db
    } catch (e) {
      if (e.code !== '42P01') throw e
    }
    // First writer owns this migration. All conversions, seed rows and the marker commit together.
    try {
      await db.transaction(async (q) => {
        await q('SELECT pg_advisory_xact_lock(893304781)')
        await prepareSchema(q)
        if (
          (await q('SELECT id FROM sdf_migrations WHERE id=$1', [marker])).rows
            .length
        )
          return
        await q('INSERT INTO sdf_migrations (id) VALUES ($1)', [marker])
        const { default: questionDictionaries } = await import(
          '../db/question-languages.json',
          { with: { type: 'json' } }
        )
        await q(
          'INSERT INTO sdf_question_languages(locale,entries) SELECT key,value FROM jsonb_each($1::jsonb) ON CONFLICT(locale) DO UPDATE SET entries=EXCLUDED.entries',
          [JSON.stringify(questionDictionaries)],
        )
        if (
          (await q('SELECT id FROM sdf_migrations WHERE id=$1', [cycleMarker]))
            .rows.length
        )
          return
        await q('INSERT INTO sdf_migrations (id) VALUES ($1)', [cycleMarker])
        if (
          !(
            await q('SELECT id FROM sdf_migrations WHERE id=$1', [
              catalogMarker,
            ])
          ).rows.length
        ) {
          const versions = (await q('SELECT * FROM sdf_versions')).rows
          for (const r of versions) {
            const c = normalizeImportedTitles(JSON.parse(r.catalog))
            await writeCatalog(q, r.framework_id, r.version, c)
            // Retain the imported published snapshot for historical deployments.
          }
          for (const row of (await q('SELECT id,payload FROM sdf_frameworks'))
            .rows) {
            const f = JSON.parse(row.payload)
            if (row.id === 'bhajan-mandali' && f.label === 'Bhajan Mandali')
              f.label = 'Bhajana Mandali'
            if (f.draft)
              await writeCatalog(q, row.id, 0, normalizeImportedTitles(f.draft))
            await q('UPDATE sdf_frameworks SET payload=$1 WHERE id=$2', [
              JSON.stringify(f),
              row.id,
            ])
          }
          if (!versions.length) {
            for (const [id, label] of [
              ['samithi', 'Samithi'],
              ['bhajan-mandali', 'Bhajana Mandali'],
            ]) {
              await writeCatalog(q, id, 1, baseline)
              await q(
                'INSERT INTO sdf_versions(framework_id,version,catalog) VALUES($1,$2,$3)',
                [id, 1, JSON.stringify(catalogMetadata(baseline))],
              )
              await q('INSERT INTO sdf_frameworks(id,payload) VALUES($1,$2)', [
                id,
                JSON.stringify({ label, published: 1, draft: null, audit: [] }),
              ])
            }
            for (const a of roster) {
              await q('INSERT INTO sdf_accounts(id,payload) VALUES($1,$2)', [
                a.phone,
                JSON.stringify(a),
              ])
              if (['9000000102', '9000000103'].includes(a.phone)) {
                const f = newForm(a, 1, baseline, true)
                await q(
                  'INSERT INTO sdf_forms(id,payload,has_submitted) VALUES($1,$2,$3)',
                  [a.phone, JSON.stringify(f), f.has_submitted],
                )
              }
            }
          }
          await q('INSERT INTO sdf_migrations(id) VALUES($1)', [catalogMarker])
        }
        const original =
          (
            await q(
              "SELECT catalog::jsonb->'period' AS period FROM sdf_versions WHERE framework_id='samithi' AND version=1",
            )
          ).rows[0]?.period || baseline.period
        await q(
          "INSERT INTO sdf_cycles(id,name,date_from,date_to,status) VALUES ('initial','Initial assessment cycle',$1,$2,'open')",
          [original.from, original.to],
        )
        await q(
          "ALTER TABLE sdf_forms ADD COLUMN cycle_id varchar(64) NOT NULL DEFAULT 'initial' REFERENCES sdf_cycles(id)",
        )
        await q(
          "CREATE UNIQUE INDEX sdf_forms_cycle_unit ON sdf_forms (cycle_id, (payload::jsonb #>> '{unit,phone}'))",
        )
      })
    } catch (e) {
      if (
        !duplicate(e) ||
        !(await db.query('SELECT id FROM sdf_migrations WHERE id=$1', [marker]))
          .rows.length
      )
        throw e
    }
    return db
  } catch (e) {
    await db.close()
    throw e
  }
}
export function connection() {
  return (ready ??= initialize().catch((e) => {
    ready = null
    throw e
  }))
}
async function unpack(q, kind, row) {
  if (!row) return undefined
  const data = JSON.parse(row.payload)
  if (kind === 'framework' && data.draft)
    data.draft = await readCatalog(q, row.id, 0, data.draft)
  return {
    ...data,
    ...(kind === 'form' ? { cycleId: row.cycle_id } : {}),
    id: row.id,
    revision: row.revision,
  }
}
export async function get(kind, id) {
  const db = await connection()
  const read = async (q) =>
    unpack(
      q,
      kind,
      (await q('SELECT * FROM ' + tables[kind] + ' WHERE id=$1', [id])).rows[0],
    )
  return kind === 'framework' ? db.transaction(read, true) : read(db.query)
}
export async function list(kind, cycleId) {
  const db = await connection()
  const read = async (q) => {
    const result = []
    for (const row of (
      await q(
        'SELECT * FROM ' +
          tables[kind] +
          (kind === 'form' && cycleId ? ' WHERE cycle_id=$1' : '') +
          ' ORDER BY id',
        kind === 'form' && cycleId ? [cycleId] : [],
      )
    ).rows)
      result.push(await unpack(q, kind, row))
    return result
  }
  return kind === 'framework' ? db.transaction(read, true) : read(db.query)
}
async function save(q, kind, id, data, revision) {
  const { id: ignored, revision: ignoredRevision, ...payload } = data
  if (kind === 'framework' && data.draft)
    payload.draft = catalogMetadata(data.draft)
  const args = [JSON.stringify(payload)],
    fields = ['payload']
  if (kind === 'form') {
    const cycleId = data.cycleId || 'initial'
    const open = await q(
      'SELECT id FROM sdf_cycles WHERE id=$1 AND ' +
        cycleOpenSql +
        ' FOR SHARE',
      [cycleId],
    )
    if (!open.rows.length)
      throw Object.assign(
        Error('This assessment cycle is closed for submissions.'),
        { status: 409 },
      )
    fields.push('has_submitted', 'cycle_id')
    args.push(Boolean(data.has_submitted), cycleId)
  }
  let result
  if (revision == null)
    result = await q(
      'INSERT INTO ' +
        tables[kind] +
        ' (id,' +
        fields.join(',') +
        ') VALUES ($1,' +
        fields.map((_, i) => '$' + (i + 2)).join(',') +
        ')',
      [id, ...args],
    )
  else
    result = await q(
      'UPDATE ' +
        tables[kind] +
        ' SET ' +
        fields.map((n, i) => n + '=$' + (i + 1)).join(',') +
        ',revision=revision+1 WHERE id=$' +
        (args.length + 1) +
        ' AND revision=$' +
        (args.length + 2),
      [...args, id, revision],
    )
  if (result.changed && kind === 'framework' && data.draft)
    await writeCatalog(q, id, 0, data.draft)
  return Boolean(result.changed)
}
export async function put(kind, id, data, revision) {
  const db = await connection()
  try {
    return await db.transaction((q) => save(q, kind, id, data, revision))
  } catch (e) {
    if (revision == null && duplicate(e)) return false
    throw e
  }
}
export async function saveDrafts(frames) {
  const db = await connection()
  await db.transaction(async (q) => {
    for (const f of frames.sort((a, b) => a.id.localeCompare(b.id))) {
      if (!(await save(q, 'framework', f.id, f, f.revision)))
        throw Object.assign(
          Error('Another editor changed a category. Refresh and retry.'),
          { status: 409 },
        )
    }
  })
}
export async function versionCatalog(id, version) {
  const db = await connection()
  const row = (
    await db.query(
      "SELECT catalog::jsonb - 'sections' - 'questions' - 'indicators' AS metadata FROM sdf_versions WHERE framework_id=$1 AND version=$2",
      [id, version],
    )
  ).rows[0]
  return row ? readCatalog(db.query, id, version, row.metadata) : null
}
export async function publish(f, catalog) {
  const db = await connection()
  return db.transaction(async (q) => {
    if (!(await save(q, 'framework', f.id, f, f.revision))) return false
    await writeCatalog(q, f.id, f.published, catalog)
    await q(
      'INSERT INTO sdf_versions(framework_id,version,catalog) VALUES($1,$2,$3)',
      [f.id, f.published, JSON.stringify(catalogMetadata(catalog))],
    )
    await clearDraft(q, f.id)
    return true
  })
}

export async function hasUnitForm(phone) {
  const db = await connection()
  return (
    (
      await db.query(
        "SELECT 1 FROM sdf_forms WHERE payload::jsonb #>> '{unit,phone}'=$1 LIMIT 1",
        [phone],
      )
    ).rows.length > 0
  )
}
