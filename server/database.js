import { AsyncLocalStorage } from 'node:async_hooks'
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
const operation = new AsyncLocalStorage()
export const query = (sql, args = []) => operation.getStore()?.(sql, args) ?? execute(getPool(), sql, args)

// Business writes and their idempotency receipt must commit on the same connection.
export const atomicOperation = fn => transaction(q => operation.run(q, () => fn(q)))
// True inside atomicOperation, where every write rolls back with the operation.
export const inOperation = () => operation.getStore() !== undefined

export async function transaction(fn, readOnly = false) {
  const current = operation.getStore()
  if (current) return fn(current)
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
    const run = (sql, args = []) => execute(db, sql, args)
    // Savepoints use the text protocol; prepared statements may not accept them.
    run.text = (sql) => db.query(sql)
    const value = await fn(run)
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
