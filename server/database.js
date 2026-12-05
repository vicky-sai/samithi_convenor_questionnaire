import { Pool, neon } from '@neondatabase/serverless'
import { databaseUrl, PortalConfigurationError } from './config.js'

export const database = {
  async connect() {
    const url = databaseUrl()
    if (!url)
      throw new PortalConfigurationError(
        'Set SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL for Neon.',
      )
    const sql = neon(url),
      pool = new Pool({
        connectionString: url,
        max: 4,
        idleTimeoutMillis: 10000,
      })
    return {
      query: async (statement, args = []) => ({
        rows: await sql.query(statement, args),
      }),
      async transaction(fn, readOnly = false) {
        const client = await pool.connect()
        try {
          await client.query(
            readOnly
              ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
              : 'BEGIN',
          )
          const result = await fn(async (statement, args = []) => {
            const r = await client.query(statement, args)
            return { rows: r.rows, changed: r.rowCount }
          })
          await client.query('COMMIT')
          return result
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {})
          throw error
        } finally {
          client.release()
        }
      },
      close: () => pool.end(),
    }
  },
}
