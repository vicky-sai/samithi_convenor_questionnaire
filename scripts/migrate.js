import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { connect } from '../server/database.js'

const directory = new URL('../db/migrations/', import.meta.url)
const scripts = (await readdir(directory))
  .filter((name) => /^\d{3}_\w+\.sql$/.test(name))
  .sort()
const db = await connect()

try {
  await db.query("SET SESSION time_zone = '+00:00'")
  const [[{ locked }]] = await db.query(
    "SELECT GET_LOCK(CONCAT('sdf-ddl-',LEFT(SHA2(DATABASE(),256),40)),10) AS locked",
  )
  if (locked !== 1) throw new Error('Another migration is running.')
  await db.query(`CREATE TABLE IF NOT EXISTS sdf_schema_migration (
    version_no INT PRIMARY KEY, script_name VARCHAR(200) NOT NULL,
    sha256 CHAR(64) NOT NULL, applied_steps INT NOT NULL, completed_at DATETIME(6)
  )`)

  for (const name of scripts) {
    const version = Number(name.slice(0, 3))
    const sql = await readFile(new URL(name, directory), 'utf8')
    const digest = createHash('sha256').update(sql).digest('hex')
    const [[row]] = await db.execute(
      'SELECT * FROM sdf_schema_migration WHERE version_no=?',
      [version],
    )
    if (row && (row.sha256 !== digest || row.script_name !== name))
      throw new Error('Changed migration: ' + name)
    if (row?.completed_at) {
      console.log(name, 'already applied')
      continue
    }
    // Numbered files use plain statements terminated at end of line and full-line comments.
    // Run one statement per request to preserve the failing statement number.
    const statements = sql
      .replace(/^\s*--.*$/gm, '')
      .split(/;[ \t]*(?:\r?\n|$)/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!row) {
      if (version === 1) {
        const [existing] = await db.query(
          "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME <> 'sdf_schema_migration'",
        )
        if (existing.length)
          throw new Error(
            'Existing schema has no baseline receipt. Compare it with 001 before recording a baseline.',
          )
      }
      await db.execute(
        'INSERT INTO sdf_schema_migration VALUES (?,?,?,0,NULL)',
        [version, name, digest],
      )
    }
    for (let i = row?.applied_steps || 0; i < statements.length; i++) {
      try {
        await db.query(statements[i])
        await db.execute(
          'UPDATE sdf_schema_migration SET applied_steps=?,completed_at=IF(?,UTC_TIMESTAMP(6),NULL) WHERE version_no=?',
          [i + 1, i + 1 === statements.length, version],
        )
      } catch (error) {
        throw new Error(
          name +
            ', statement ' +
            (i + 1) +
            ' failed (' +
            (error.code || 'connection error') +
            '). Inspect the schema before retrying.',
        )
      }
    }
    console.log(name, 'applied')
  }
} finally {
  await db.end()
}
