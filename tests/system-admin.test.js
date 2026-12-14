import test from 'node:test'
import assert from 'node:assert/strict'
import { adminSignIn, isSystemAdmin, systemAdminPhones } from '../server/access.js'

test('system administrators come from the SYSTEM_ADMIN_PHONES setting', () => {
  const env = { SYSTEM_ADMIN_PHONES: ' 9000000201, 9000000202 ,12345,not-a-number' }
  assert.deepEqual(systemAdminPhones(env), ['9000000201', '9000000202'])
  assert.equal(isSystemAdmin('9000000202', env), true)
  assert.equal(isSystemAdmin('12345', env), false)
  // The former built-in number is no longer special.
  assert.equal(isSystemAdmin('9000000109', env), false)
  assert.deepEqual(systemAdminPhones({}), [])
  assert.equal(isSystemAdmin('9000000201', {}), false)
  // Read when asked, so a changed deployment setting applies without a code change.
  const previous = process.env.SYSTEM_ADMIN_PHONES
  process.env.SYSTEM_ADMIN_PHONES = '9000000203'
  try {
    assert.equal(isSystemAdmin('9000000203'), true)
  } finally {
    if (previous === undefined) delete process.env.SYSTEM_ADMIN_PHONES
    else process.env.SYSTEM_ADMIN_PHONES = previous
  }
})

test('only the numbers in SYSTEM_ADMIN_PHONES sign in with the shared admin password', () => {
  const env = { SYSTEM_ADMIN_PHONES: '9000000201' }
  const account = (phone, role) => ({ phone, role, active: true })
  // A listed number uses the password whatever its account's role.
  for (const role of ['admin', 'translator', 'config', 'convenor'])
    assert.equal(adminSignIn(account('9000000201', role), env), 'password')
  // Every other admin or translator account receives a one-time code on its number instead.
  assert.equal(adminSignIn(account('9000000202', 'admin'), env), 'code')
  assert.equal(adminSignIn(account('9000000202', 'translator'), env), 'code')
  for (const role of ['config', 'approver', 'convenor', 'delegated', undefined])
    assert.equal(adminSignIn(account('9000000202', role), env), null)
  assert.equal(adminSignIn(undefined, env), null)
  // Without the setting nobody uses the password.
  assert.equal(adminSignIn(account('9000000201', 'admin'), {}), 'code')
})
