// Prepares the database named by MYSQL_*: checks which tables are in place, then
// runs the three provisioning steps of the README in order (the numbered
// migrations, the question assessment tables, the translation-language tables).
// Each step skips what is already in place, so this runs safely before every
// production build. It creates tables only: the database itself, accounts and
// questionnaire content are provisioned separately.
// `--check` reports what is missing and changes nothing.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { connect } from '../server/database.js'

const env = process.env
const check = process.argv.includes('--check')
// Preview builds skip it, so a pull request never changes the database before it is merged.
const skipped =
  env.SDF_DB_SETUP === 'false'
    ? 'SDF_DB_SETUP is false'
    : env.VERCEL && env.VERCEL_ENV !== 'production' && env.SDF_DB_SETUP !== 'true'
      ? `this is a ${env.VERCEL_ENV || 'non-production'} deployment`
      : ''
const steps = ['migrate.js', 'install-question-assessment.js', 'install-translation-scope.js']
const migrations = readdirSync(new URL('../db/migrations/', import.meta.url))
  .filter((name) => /^\d{3}_\w+\.sql$/.test(name))
  .sort()
// The installers' tables have no migration receipt, so they are checked by name.
const installed = [
  'question-assessment.sql',
  'role-translation-language.sql',
  'admin-role-translation-language.sql',
].flatMap((file) =>
  [
    ...readFileSync(new URL('../db/mariadb/' + file, import.meta.url), 'utf8').matchAll(
      /CREATE TABLE IF NOT EXISTS (\w+)/gi,
    ),
  ].map((match) => match[1].toLowerCase()),
)

async function inspect() {
  const db = await connect()
  try {
    const [[schema]] = await db.query(
      'SELECT DEFAULT_CHARACTER_SET_NAME AS charset FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=DATABASE()',
    )
    const [rows] = await db.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE'",
    )
    const tables = new Set(rows.map((row) => row.name.toLowerCase()))
    const applied = new Set()
    if (tables.has('sdf_schema_migration')) {
      const [receipts] = await db.query(
        'SELECT version_no FROM sdf_schema_migration WHERE completed_at IS NOT NULL',
      )
      for (const row of receipts) applied.add(Number(row.version_no))
    }
    return { charset: schema?.charset, tables, applied }
  } finally {
    await db.end()
  }
}
const pending = (state) => migrations.filter((name) => !state.applied.has(Number(name.slice(0, 3))))
const missing = (state) => installed.filter((name) => !state.tables.has(name))

async function setUp() {
  const before = await inspect()
  console.log(
    before.tables.size
      ? `Found ${before.tables.size} tables. Migrations to apply: ${pending(before).join(', ') || 'none'}. ` +
          `Missing assessment and translation tables: ${missing(before).join(', ') || 'none'}.`
      : 'The database is empty, so every table will be created.',
  )
  // Tables take the database's character set; regional languages need utf8mb4.
  if (!before.tables.size && before.charset !== 'utf8mb4')
    throw new Error(
      `the database uses character set ${before.charset}. Create it with CHARACTER SET utf8mb4 so regional languages can be stored.`,
    )
  if (check) return
  const applying = pending(before)
  for (const step of steps)
    try {
      execFileSync(process.execPath, [fileURLToPath(new URL(step, import.meta.url))], {
        stdio: 'inherit',
      })
    } catch {
      throw new Error(`scripts/${step} failed; see its message above. The steps after it did not run.`)
    }
  const after = await inspect()
  const absent = [...pending(after), ...missing(after)]
  if (absent.length) throw new Error('still missing after setup: ' + absent.join(', '))
  const created = [...after.tables].filter((name) => !before.tables.has(name))
  console.log(`Database ready: ${applying.length} migrations applied, ${created.length} tables created.`)
}

if (skipped) console.log(`Database setup skipped: ${skipped}.`)
else
  try {
    await setUp()
  } catch (error) {
    console.error(
      'Database setup failed: ' +
        (error.code === 'ER_BAD_DB_ERROR'
          ? 'the database in MYSQL_DATABASE does not exist. Create it with CHARACTER SET utf8mb4 first.'
          : error.message),
    )
    process.exitCode = 1
  }
