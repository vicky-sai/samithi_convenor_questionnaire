import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

// No database settings are passed, so no run can reach a database.
const setup = (env) =>
  spawnSync(process.execPath, ['scripts/setup-database.js'], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  })

test('preview deployments skip the database setup', () => {
  const run = setup({ VERCEL: '1', VERCEL_ENV: 'preview' })
  assert.equal(run.status, 0)
  assert.match(run.stdout, /Database setup skipped: this is a preview deployment\./)
})

test('SDF_DB_SETUP=false turns the setup off, even for production', () => {
  const run = setup({ VERCEL: '1', VERCEL_ENV: 'production', SDF_DB_SETUP: 'false' })
  assert.equal(run.status, 0)
  assert.match(run.stdout, /Database setup skipped: SDF_DB_SETUP is false\./)
})

test('production deployments set up the database and stop when it cannot be reached', () => {
  const run = setup({ VERCEL: '1', VERCEL_ENV: 'production' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /Database setup failed: Configure /)
  assert.doesNotMatch(run.stdout, /skipped/)
})

test('a preview with its own database can opt in', () => {
  const run = setup({ VERCEL: '1', VERCEL_ENV: 'preview', SDF_DB_SETUP: 'true' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /Database setup failed: Configure /)
})
