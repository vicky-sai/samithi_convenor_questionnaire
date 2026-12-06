import { readFile } from 'node:fs/promises'
import { connect } from '../server/database.js'

const sql = await readFile(
  new URL('../db/mariadb/question-assessment.sql', import.meta.url),
  'utf8',
)
const db = await connect()
try {
  for (const statement of sql.split(/;\s*(?:\n|$)/).filter((s) => s.trim()))
    await db.query(statement)
} finally {
  await db.end()
}
