import test from 'node:test'
import assert from 'node:assert/strict'
import { normaliseOrganisation } from '../server/organisation-source.js'
import { sourceFixture } from './organisation-fixture.js'

test('rejects invalid organisation snapshots', () => {
  const invalidInputs = [
    ['duplicate level/locale', (b) => (b.data[4].LocaleID = b.data[3].LocaleID)],
    ['missing parent', (b) => (b.data[3].ParentLocaleID = 999)],
    [
      'incorrect parent level',
      (b) => (b.data[3].ParentAdminLevelID = b.data[1].AdminLevelID),
    ],
    [
      'circular parent',
      (b) => {
        const r = b.data[2]
        r.ParentAdminLevelID = r.AdminLevelID
        r.ParentLocaleID = r.LocaleID
      },
    ],
    ['national parent', (b) => (b.data[0].ParentLocaleID = 1)],
    ['unmapped category', (b) => (b.data[3].CategoryName = 'Unknown')],
    ['truncated data', (b) => b.totalRecords++],
    ['false summary', (b) => b.summary.states++],
    ['malformed source timestamp', (b) => (b.snapshotAt = 'yesterday')],
    [
      'unsafe numeric locale',
      (b) => (b.data[1].LocaleID = Number.MAX_SAFE_INTEGER + 1),
    ],
  ]
  for (const [description, change] of invalidInputs) {
    const snapshot = sourceFixture()
    change(snapshot)
    assert.throws(() => normaliseOrganisation(snapshot), { status: 422 }, description)
  }
})
