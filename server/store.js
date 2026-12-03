import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { neon } from '@neondatabase/serverless'
import { gradeAnswers } from '../src/assessment.js'
import { sections } from '../src/data/catalog.js'
import { fixture, roster } from './fixtures.js'
import { databaseUrl, PortalConfigurationError } from './config.js'

let ready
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
        for (const [statement, args] of statements) await run(statement, args)
        db.exec('COMMIT')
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
  for (const row of roster) {
    setup.push([
      'INSERT INTO convenors (phone,name,state,district,samithi,role) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(phone) DO NOTHING',
      row,
    ])
  }
  for (const [phone, , , , , role] of roster) {
    if (role === 'dp') continue
    const a = fixture(phone)
    setup.push([
      'INSERT INTO assessments (phone,answers,confirmations,has_submitted,grade,submitted_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(phone) DO NOTHING',
      [
        phone,
        JSON.stringify(a.answers),
        JSON.stringify(a.confirmations),
        a.has_submitted,
        a.grade ? JSON.stringify(a.grade) : null,
        a.submitted_at,
        new Date().toISOString(),
      ],
    ])
  }
  setup.push([
    'INSERT INTO prior_assessments (phone,rubric_version,assessed_on,score) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    ['9000000103', 'demo-v1', '2025-11-23', 72],
  ])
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
export async function member(phone) {
  const run = await connection()
  return (await run('SELECT * FROM convenors WHERE phone=$1', [phone]))[0]
}
function decode(row) {
  const answers = parse(row.answers)
  const grade = parse(row.grade)
  // Pre-pillar submissions store scores under the original activity names.
  if (grade && !sections.every((s) => grade.sections?.[s.id] != null)) {
    grade.sections = gradeAnswers(answers).sections
  }
  return {
    ...row,
    answers,
    confirmations: parse(row.confirmations),
    grade,
    has_submitted: Boolean(row.has_submitted),
  }
}
export async function assessment(phone) {
  const run = await connection()
  const [row] = await run('SELECT * FROM assessments WHERE phone=$1', [phone])
  return decode(row)
}
export async function persist(phone, rev, a) {
  const run = await connection()
  const rows = await run(
    'UPDATE assessments SET answers=$1, confirmations=$2, has_submitted=$3, grade=$4, submitted_at=$5, updated_at=$6, revision=revision+1 WHERE phone=$7 AND revision=$8 AND has_submitted=FALSE RETURNING *',
    [
      JSON.stringify(a.answers),
      JSON.stringify(a.confirmations),
      a.has_submitted,
      a.grade ? JSON.stringify(a.grade) : null,
      a.submitted_at,
      new Date().toISOString(),
      phone,
      rev,
    ],
  )
  return rows.length ? decode(rows[0]) : null
}
export async function districtReport(profile) {
  const run = await connection()
  return (
    await run(
      `SELECT a.*, c.name, c.samithi,
    (SELECT p.score FROM prior_assessments p WHERE p.phone=a.phone AND p.rubric_version=a.catalog_version AND p.assessed_on < a.submitted_at ORDER BY p.assessed_on DESC LIMIT 1) AS prior_score FROM assessments a JOIN convenors c ON c.phone=a.phone WHERE c.state=$1 AND c.district=$2 ORDER BY c.samithi`,
      [profile.state, profile.district],
    )
  ).map(decode)
}
