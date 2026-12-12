import test from 'node:test'
import assert from 'node:assert/strict'
import { isSystemAdmin, systemAdminPhones } from '../server/access.js'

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
