import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { neon } from '@neondatabase/serverless'
import { baseline, newForm, roster } from './fixtures.js'
import { databaseUrl, PortalConfigurationError } from './config.js'

let ready, atomic
function parse(value) {
  return typeof value === 'string' ? JSON.parse(value) : value
}
async function initialize() {
  let run, initializeSchema
  const url = databaseUrl()
  if (url) {
    let sql
    try {
      const parsed = new URL(url)
      if (
        !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
        !parsed.hostname
      )
        throw new Error('Invalid PostgreSQL URL')
      sql = neon(url)
    } catch {
      throw new PortalConfigurationError(
        'The configured Neon database URL is invalid.',
      )
    }
    run = (stmt, args = []) => sql.query(stmt, args)
    initializeSchema = (statements) =>
      sql.transaction([
        sql.query('SELECT pg_advisory_xact_lock(893304781)'),
        ...statements.map(([stmt, args]) => sql.query(stmt, args || [])),
      ])
  } else {
    if (process.env.VERCEL)
      throw new PortalConfigurationError(
        'Database URL missing. Set SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL or DATABASE_URL for this deployment.',
      )
    const { DatabaseSync } = await import('node:sqlite')
    const dir = process.env.DEMO_DB_DIR || join(process.cwd(), '.local')
    mkdirSync(dir, { recursive: true })
    const db = new DatabaseSync(join(dir, 'samithi.sqlite'))
    db.exec('PRAGMA journal_mode=WAL')
    run = async (statement, args = []) => {
      const ordered = []
      const sqlite = statement.replace(/\$(\d+)/g, (_, i) => {
        ordered.push(args[Number(i) - 1])
        return '?'
      })
      return db
        .prepare(sqlite)
        .all(...ordered.map((v) => (typeof v === 'boolean' ? Number(v) : v)))
    }
    initializeSchema = async (statements) => {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = []
        for (const [statement, args] of statements)
          result.push(await run(statement, args))
        db.exec('COMMIT')
        return [[], ...result]
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
  }
  const schema = readFileSync(join(process.cwd(), 'db', 'schema.sql'), 'utf8')
  const setup = schema
    .split(';')
    .filter((s) => s.trim())
    .map((statement) => [statement])
  // Seed once per database. Concurrent bootstraps and retries preserve live records.
  atomic = initializeSchema
  const exists = await run(
    "SELECT framework_id FROM sdf_versions WHERE framework_id='samithi' AND version=1",
  ).catch((e) => {
    if (e.code === '42P01' || (!url && e.message.includes('no such table')))
      return []
    throw e
  })
  if (exists.length) return run
  for (const id of ['samithi', 'bhajan-mandali']) {
    const payload = {
      label: id === 'samithi' ? 'Samithi' : 'Bhajan Mandali',
      published: 1,
      draft: null,
      audit: [],
    }
    setup.push([
      'INSERT INTO sdf_versions(framework_id,version,catalog) VALUES($1,1,$2) ON CONFLICT DO NOTHING',
      [id, JSON.stringify(baseline)],
    ])
    setup.push([
      'INSERT INTO sdf_frameworks(id,payload) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',
      [id, JSON.stringify(payload)],
    ])
  }
  for (const account of roster) {
    setup.push([
      'INSERT INTO sdf_accounts(id,payload) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',
      [account.phone, JSON.stringify(account)],
    ])
    if (['9000000102', '9000000103'].includes(account.phone)) {
      const form = newForm(account, 1, baseline, true)
      setup.push([
        'INSERT INTO sdf_forms(id,payload,has_submitted) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',
        [account.phone, JSON.stringify(form), form.has_submitted],
      ])
    }
  }
  await initializeSchema(setup)
  return run
}
function connection() {
  if (!ready)
    ready = initialize().catch((e) => {
      ready = null
      throw e
    })
  return ready
}
const tables = {
  account: 'sdf_accounts',
  framework: 'sdf_frameworks',
  form: 'sdf_forms',
}
function unpack(row) {
  return row && { ...parse(row.payload), id: row.id, revision: row.revision }
}
export async function get(kind, id) {
  const run = await connection()
  return unpack(
    (
      await run(
        'SELECT id,revision,payload FROM ' + tables[kind] + ' WHERE id=$1',
        [id],
      )
    )[0],
  )
}
export async function list(kind) {
  const run = await connection()
  return (
    await run(
      'SELECT id,revision,payload FROM ' + tables[kind] + ' ORDER BY id',
    )
  ).map(unpack)
}
export async function put(kind, id, data, revision) {
  const run = await connection(),
    table = tables[kind],
    form = kind === 'form'
  const { revision: ignored, id: ignoredId, ...payload } = data
  const args = [id, JSON.stringify(payload)]
  if (form) args.push(Boolean(payload.has_submitted))
  let statement
  if (revision == null)
    statement =
      'INSERT INTO ' +
      table +
      '(id,payload' +
      (form ? ',has_submitted' : '') +
      ') VALUES($1,$2' +
      (form ? ',$3' : '') +
      ') ON CONFLICT(id) DO NOTHING'
  else {
    args.push(revision)
    statement =
      'UPDATE ' +
      table +
      ' SET payload=$2,revision=revision+1' +
      (form ? ',has_submitted=$3' : '') +
      ' WHERE id=$1 AND revision=$' +
      args.length
  }
  return !!(await run(statement + ' RETURNING id', args)).length
}

export async function versionCatalog(id, version) {
  const run = await connection()
  const row = (
    await run(
      'SELECT catalog FROM sdf_versions WHERE framework_id=$1 AND version=$2',
      [id, version],
    )
  )[0]
  return row && parse(row.catalog)
}
export async function publish(f, catalog) {
  const { id, revision, ...meta } = f,
    payload = JSON.stringify(meta)
  await connection()
  const result = await atomic([
    [
      'UPDATE sdf_frameworks SET payload=$2,revision=revision+1 WHERE id=$1 AND revision=$3 RETURNING id',
      [id, payload, revision],
    ],
    [
      'INSERT INTO sdf_versions(framework_id,version,catalog) SELECT id,$2,$3 FROM sdf_frameworks WHERE id=$1 AND revision=$4 AND payload=$5 ON CONFLICT DO NOTHING',
      [id, f.published, JSON.stringify(catalog), revision + 1, payload],
    ],
  ])
  return Boolean(result[1].length)
}
