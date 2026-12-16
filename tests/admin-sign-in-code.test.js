import assert from 'node:assert/strict'
import test from 'node:test'
import { issueAdminCode, redeemAdminCode } from '../server/sai-login.js'

// The database parts are covered in portal.test.js; these checks come before any query.
test('an admin sign-in code is issued for a Sai Connect ID and redeemed with six digits', async () => {
  for (const saiId of [undefined, '', '12345', '1234567', 'SC0009', 123456])
    await assert.rejects(issueAdminCode(saiId, '9000000000'), (e) => e.status === 400 && /admin profile/.test(e.message))
  const profile = { saiId: '000009', phone: '9876543210' }
  for (const code of [undefined, '', '12345', '1234567', 'abcdef', 123456])
    await assert.rejects(redeemAdminCode(profile, code), (e) => e.status === 401)
})
