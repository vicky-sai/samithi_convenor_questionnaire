import test from 'node:test'
import assert from 'node:assert/strict'
import { normaliseOrganisation, viewerHierarchy } from '../server/organisation-source.js'
import { sourceFixture, useSource } from './organisation-fixture.js'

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

test('concurrent viewers share only the in-flight hierarchy and recover after an invalid response', async t => {
  let body = {}
  const fetches = useSource(t, async () => Response.json(body))
  const load = () => viewerHierarchy('/api/v1/organisation/orgsnapshot')
  const results = await Promise.allSettled([load(), load()])
  assert.deepEqual(results.map(result => result.reason.status), [422, 422])
  assert.equal(fetches.mock.callCount(), 1)
  body = sourceFixture()
  const [first, second] = await Promise.all([load(), load()])
  assert.equal(fetches.mock.callCount(), 2)
  assert.deepEqual(first, second)
  await load()
  assert.equal(fetches.mock.callCount(), 3)
})
