// Runs the test suite against the MariaDB server named in .env.
// Use it only when that server is a test server. Each database-backed test
// creates its own sdf_test_* database there and drops it afterwards; the
// database named by MYSQL_DATABASE is not used. The account needs CREATE and
// DROP privileges. Only the MYSQL_* settings reach the tests, so they never
// receive the Sai Connect key.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const file = new URL('../.env', import.meta.url)
const settings = parseEnv(readFileSync(file, 'utf8'))
if (!settings.MYSQL_HOST || !settings.MYSQL_USER)
  throw new Error('Set MYSQL_HOST and MYSQL_USER in .env.')

const env = { ...process.env }
for (const key of Object.keys(env))
  if (/^(MYSQL_|SAICONNECT_|SESSION_SECRET$|ADMIN_PASSWORD$)/.test(key))
    delete env[key]
Object.assign(env, {
  MYSQL_TEST_HOST: settings.MYSQL_HOST,
  MYSQL_TEST_PORT: settings.MYSQL_PORT || '3306',
  MYSQL_TEST_USER: settings.MYSQL_USER,
  MYSQL_TEST_PASSWORD: settings.MYSQL_PASSWORD || '',
})

const tests = readdirSync(new URL('../tests/', import.meta.url))
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => 'tests/' + name)
console.log(
  `Testing against ${env.MYSQL_TEST_HOST}:${env.MYSQL_TEST_PORT} as ${env.MYSQL_TEST_USER}.`,
)
const run = spawnSync(
  process.execPath,
  ['--test', ...process.argv.slice(2), ...tests],
  { env, stdio: 'inherit', cwd: new URL('..', import.meta.url) },
)
process.exit(run.status ?? 1)
