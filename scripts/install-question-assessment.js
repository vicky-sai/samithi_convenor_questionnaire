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
  const [[group]] = await db.query(
    "SHOW COLUMNS FROM question_assessment_group LIKE 'purpose'",
  )
  if (!group.Type.includes("'fail'"))
    await db.query(
      "ALTER TABLE question_assessment_group MODIFY purpose ENUM('applies','full','partial','gate','conflict','fail') NOT NULL",
    )
  const [[calculation]] = await db.query(
    "SHOW COLUMNS FROM question_assessment_calculation LIKE 'operation'",
  )
  if (!calculation.Type.includes("'rosterPercentage'"))
    await db.query(
      "ALTER TABLE question_assessment_calculation MODIFY operation ENUM('count','sum','average','percentage','rosterPercentage') NOT NULL",
    )
} finally {
  await db.end()
}
