import { readFile } from 'node:fs/promises'
import { connect } from '../server/database.js'

const db = await connect()
try {
  for (const file of ['role-translation-language.sql', 'admin-role-translation-language.sql']) {
    const sql = await readFile(new URL('../db/mariadb/' + file, import.meta.url), 'utf8')
    await db.query(sql)
  }
} finally {
  await db.end()
}
