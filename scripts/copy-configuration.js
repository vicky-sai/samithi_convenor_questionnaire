// Copies the portal configuration from the database in MYSQL_DATABASE to a new
// database on the same server, without questionnaire content:
//   npm run db:copy-configuration -- --to <database> [--frameworks | --rest] [--check]
// It first runs the database setup on the target (tables, then starter records
// such as the SYSTEM_ADMIN_PHONES administrators), then copies, in one
// transaction:
// - admin access: portal roles and their permissions and translation
//   languages, Sai Connect admin profiles and their roles and languages, and
//   the Sai Connect access rules;
// - settings and integrations: the Settings tab, the Sai Connect choice lists
//   and the hierarchy endpoint;
// - language and indicator classification names;
// - the categories and their frameworks, without versions, so that a new
//   master version can be started with a blank draft.
// Framework versions, which hold the questions, indicators, pillars and data
// points, stay behind, and so do cycles, submissions, results and change
// history, which depend on them.
// The target must not have been used yet; otherwise nothing is copied.
// --frameworks copies only the categories and frameworks, to a target that has
// none. --rest copies, to a target that already has the configuration, the
// admin accounts, organisational snapshots and data points (see copy-rest.js).
// --check reports what would be copied and changes nothing.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { mysqlConfig } from '../server/config.js'
import { connect } from '../server/database.js'
import { systemAdminPhones } from '../server/access.js'
import { copyRest } from './copy-rest.js'

const args = process.argv.slice(2)
const check = args.includes('--check')
const frameworksOnly = args.includes('--frameworks')
const rest = args.includes('--rest')
const source = process.env.MYSQL_DATABASE
const target = args[args.indexOf('--to') + 1]
const name = /^\w{1,64}$/
const stop = (message) => {
  console.error('Copy failed: ' + message)
  process.exit(1)
}
if (!args.includes('--to') || !name.test(target ?? ''))
  stop('name the target database: npm run db:copy-configuration -- --to <database>')
if (!name.test(source ?? '')) stop('set MYSQL_DATABASE to the source database.')
if (source === target) stop('the target must be a different database from MYSQL_DATABASE.')
if (frameworksOnly && rest) stop('choose either --frameworks or --rest.')
const from = (table) => `\`${source}\`.\`${table}\``
const to = (table) => `\`${target}\`.\`${table}\``

// How each table is copied, in foreign-key order. 'merge' updates the target's
// starter rows with the source's values, keeping a starter value the source lacks, 'replace' swaps the target's seeded rows for the
// source's, 'add' inserts into a table the target has left empty.
const portalRoles = `SELECT id FROM ${from('app_role')} WHERE portal_name IS NOT NULL
  UNION SELECT role_id FROM ${from('sai_admin_role')}`
const plan = [
  ['language_locale', 'merge'],
  ['indicator_classification', 'merge'],
  ['app_role', 'add', `id IN (${portalRoles})`],
  ['role_permission', 'add', `role_id IN (${portalRoles})`],
  ['role_translation_language', 'add', `role_id IN (${portalRoles})`],
  ['sai_admin_profile', 'add'],
  ['sai_admin_role', 'add'],
  ['admin_role_translation_language', 'add'],
  ['sai_access_rule', 'replace'],
  ['sai_permission_rule', 'replace'],
  // Maintenance mode belongs to each portal, so it is neither copied nor replaced.
  ['portal_setting', 'replace', "setting_key<>'maintenance'"],
  ['organisation_service', 'replace'],
]
// Any of these rows means the target is already in use.
const inUse = [
  ['app_role', '1=1'],
  ['sai_admin_profile', '1=1'],
  ['portal_setting', '1=1'],
  ['sai_permission_rule', 'review_only=0'],
  ['sai_access_rule', 'review_only=0'],
  ['category', '1=1'],
  ['framework', '1=1'],
  ['assessment_cycle', '1=1'],
]

const db = await connect()
let dst
const rows = async (sql, values = []) => (await db.query(sql, values))[0]
const count = async (table, where = '1=1') =>
  Number((await rows(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`))[0].n)
// Categories and their frameworks, without versions. A category's label key
// comes along without its translations, so each framework keeps its English
// label as its portal label, as the source shows it.
async function copyFrameworks(copied) {
  await db.query(
    `INSERT INTO ${to('translation_key')}(code,context)
     SELECT k.code,k.context FROM ${from('translation_key')} k
     WHERE k.code IN (SELECT label_key FROM ${from('category')})
       AND k.code NOT IN (SELECT code FROM ${to('translation_key')})`,
  )
  copied.category = (
    await db.query(
      `INSERT INTO ${to('category')}(id,code,label_key,active)
       SELECT id,code,label_key,active FROM ${from('category')}`,
    )
  )[0].affectedRows
  copied.framework = (
    await db.query(
      `INSERT INTO ${to('framework')}(id,category_id,code,portal_revision,portal_label)
       SELECT f.id,f.category_id,f.code,f.portal_revision,
         COALESCE(f.portal_label,(SELECT e.content FROM ${from('category')} c
           JOIN ${from('translation_key')} k ON k.code=c.label_key
           JOIN ${from('translation_entry')} e ON e.key_id=k.id AND e.locale_code='en'
           WHERE c.id=f.category_id ORDER BY e.release_id DESC LIMIT 1))
       FROM ${from('framework')} f`,
    )
  )[0].affectedRows
}
try {
  const [exists] = await rows('SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?', [target])
  if (!exists) throw new Error(`the database ${target} does not exist. Create it with CHARACTER SET utf8mb4 first.`)

  if (rest) {
    dst = await mysql.createConnection(mysqlConfig({ ...process.env, MYSQL_DATABASE: target }))
    const lines = await copyRest({ db, dst, source, target, check })
    console.log(check ? `From ${source} to ${target}, would copy:` : `Copied from ${source} to ${target}:`)
    for (const line of lines) console.log('  ' + line)
    console.log(
      'Left behind: the questionnaire, assessment cycles, framework versions, other portal accounts and the change history.' +
        (check ? ' Nothing was changed.' : ''),
    )
  } else if (check) {
    console.log(`From ${source}, would copy:`)
    if (!frameworksOnly)
      for (const [table, , where] of plan) console.log(`  ${table}: ${await count(from(table), where)} rows`)
    for (const table of ['category', 'framework']) console.log(`  ${table}: ${await count(from(table))} rows`)
    const [{ n }] = await rows('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=?', [target])
    console.log(`${target} has ${n} tables. Nothing was changed.`)
  } else if (frameworksOnly) {
    const used = []
    for (const table of ['category', 'framework']) {
      const n = await count(to(table))
      if (n) used.push(`${n} ${table} rows`)
    }
    if (used.length)
      throw new Error(`${target} already has frameworks (${used.join(', ')}). Nothing was copied.`)
    await db.beginTransaction()
    const copied = {}
    await copyFrameworks(copied)
    await db.query(
      `INSERT INTO ${to('audit_event')}(actor_id,action_code,object_type,object_id,operation_detail,details)
       VALUES (NULL,'Copy frameworks','DATABASE',?,?,?)`,
      [source, `Copied the categories and frameworks, without versions, from ${source}.`, JSON.stringify(copied)],
    )
    await db.commit()
    for (const [table, n] of Object.entries(copied)) console.log(`  ${table}: ${n} rows`)
    console.log(`Copied the categories and frameworks from ${source} to ${target}, without versions.`)
  } else {
    // Tables and starter records first, with the same steps as every deployment.
    const env = { ...process.env, MYSQL_DATABASE: target }
    delete env.SDF_DB_SETUP
    delete env.VERCEL
    execFileSync(process.execPath, [fileURLToPath(new URL('setup-database.js', import.meta.url))], {
      env,
      stdio: 'inherit',
    })

    const used = []
    for (const [table, where] of inUse) {
      const n = await count(to(table), where)
      if (n) used.push(`${n} ${table} rows`)
    }
    if (used.length)
      throw new Error(`${target} is already in use (${used.join(', ')}). Nothing was copied.`)

    // Both databases must have the same columns; generated columns are left to the target.
    const columns = async (schema, table) =>
      (
        await rows(
          `SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND EXTRA NOT LIKE '%GENERATED%'
             AND EXTRA NOT LIKE '%VIRTUAL%' AND EXTRA NOT LIKE '%STORED%' ORDER BY ORDINAL_POSITION`,
          [schema, table],
        )
      ).map((row) => row.name)
    const shapes = new Map()
    for (const [table] of plan) {
      const [mine, theirs] = [await columns(source, table), await columns(target, table)]
      if (!mine.length || mine.join() !== theirs.join())
        throw new Error(`${table} differs between ${source} and ${target}. Run npm run db:setup on ${source} first.`)
      shapes.set(table, mine)
    }
    const [keys] = await db.query(
      `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS name FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA=? AND CONSTRAINT_NAME='PRIMARY'`,
      [target],
    )

    await db.beginTransaction()
    const copied = {}
    for (const [table, mode, where = '1=1'] of plan) {
      const list = shapes.get(table)
      const names = list.map((c) => `\`${c}\``).join(',')
      // Settings name their last editor, who does not exist in the target.
      const values = list.map((c) => (table === 'portal_setting' && c === 'updated_by' ? 'NULL' : `\`${c}\``)).join(',')
      if (mode === 'replace') await db.query(`DELETE FROM ${to(table)} WHERE ${where}`)
      const primary = new Set(keys.filter((k) => k.tableName === table).map((k) => k.name))
      // Target columns are qualified, because the source table has the same names.
      const update =
        mode === 'merge'
          ? ' ON DUPLICATE KEY UPDATE ' +
            list
              .filter((c) => !primary.has(c))
              .map((c) => `${to(table)}.\`${c}\`=COALESCE(VALUES(\`${c}\`),${to(table)}.\`${c}\`)`)
              .join(',')
          : ''
      const [result] = await db.query(
        `INSERT INTO ${to(table)} (${names}) SELECT ${values} FROM ${from(table)} WHERE ${where}${update}`,
      )
      copied[table] = await count(from(table), where)
      if (mode !== 'merge' && result.affectedRows !== copied[table])
        throw new Error(`${table}: copied ${result.affectedRows} of ${copied[table]} rows.`)
    }
    await copyFrameworks(copied)

    // A system administrator created by the setup takes the name the source knows.
    let renamed = 0
    for (const phone of systemAdminPhones()) {
      const [known] = await rows(
        `SELECT name FROM (
           SELECT 1 AS priority, JSON_UNQUOTE(JSON_EXTRACT(portal_profile,'$.name')) AS name FROM ${from('app_user')}
           WHERE external_subject=? AND JSON_TYPE(JSON_EXTRACT(portal_profile,'$.name'))='STRING'
           UNION ALL SELECT 2, name FROM ${from('sai_admin_profile')} WHERE mobile=? AND active=1
         ) known ORDER BY priority LIMIT 1`,
        [phone, phone],
      )
      if (known?.name?.trim())
        renamed += (
          await db.query(
            `UPDATE ${to('app_user')} SET portal_profile=JSON_SET(portal_profile,'$.name',?)
             WHERE external_subject=? AND JSON_UNQUOTE(JSON_EXTRACT(portal_profile,'$.name'))='System administrator'`,
            [known.name.trim(), phone],
          )
        )[0].affectedRows
    }
    await db.query(
      `INSERT INTO ${to('audit_event')}(actor_id,action_code,object_type,object_id,operation_detail,details)
       VALUES (NULL,'Copy configuration','DATABASE',?,?,?)`,
      [source, `Copied the portal configuration from ${source}.`, JSON.stringify(copied)],
    )
    await db.commit()
    for (const [table, n] of Object.entries(copied)) console.log(`  ${table}: ${n} rows`)
    console.log(
      `Copied the configuration from ${source} to ${target}; ${renamed} system administrator names taken from ${source}.`,
    )
  }
} catch (error) {
  await db.rollback().catch(() => {})
  console.error('Copy failed: ' + error.message)
  process.exitCode = 1
} finally {
  await dst?.end()
  await db.end()
}
