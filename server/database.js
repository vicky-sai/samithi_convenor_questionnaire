import mysql from 'mysql2/promise'
import { mysqlConfig } from './config.js'

export async function connect() {
  return mysql.createConnection(mysqlConfig())
}

let pool
function getPool() {
  return (pool ??= mysql.createPool({ ...mysqlConfig(), connectionLimit: 4 }))
}
const execute = async (db, sql, args) => (await db.execute(sql, args))[0]
export const query = (sql, args = []) => execute(getPool(), sql, args)

export async function transaction(fn, readOnly = false) {
  const db = await getPool().getConnection()
  try {
    await db.query(
      readOnly
        ? 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'
        : 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED',
    )
    await db.query(
      readOnly ? 'START TRANSACTION READ ONLY' : 'START TRANSACTION',
    )
    const value = await fn((sql, args = []) => execute(db, sql, args))
    await db.commit()
    return value
  } catch (error) {
    await db.rollback().catch(() => db.destroy())
    throw error
  } finally {
    db.release()
  }
}

export async function close() {
  await pool?.end()
  pool = undefined
}

export function json(value) {
  return typeof value === 'string' ? JSON.parse(value) : value
}
