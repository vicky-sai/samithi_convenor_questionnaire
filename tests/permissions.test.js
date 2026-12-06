import assert from 'node:assert/strict'
import test from 'node:test'
import { adminPermissions, permissions } from '../src/data/permissions.js'
import { allowedRights, grants } from '../src/data/roles.js'

test('every grantable permission has a group, a label, actions and scope for the editors', () => {
  const keys = new Set([
    ...Object.keys(adminPermissions),
    ...Object.keys(grants).flatMap(allowedRights),
  ])
  for (const code of keys) {
    for (const field of ['group', 'label', 'action', 'scope'])
      assert.ok(permissions[code]?.[field]?.trim(), code + ' needs ' + field)
  }
  for (const reporting of ['responses', 'dashboard', 'export'])
    assert.equal(Object.hasOwn(adminPermissions, reporting), false)
})
