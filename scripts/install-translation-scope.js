import { readFile } from 'node:fs/promises'
import { connect } from '../server/database.js'

const sql = await readFile(new URL('../db/mariadb/role-translation-language.sql', import.meta.url), 'utf8')
const db = await connect()
try {
  await db.query(sql)
} finally {
  await db.end()
}
