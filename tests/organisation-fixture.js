import { readFileSync } from 'node:fs'
import { query } from '../server/database.js'
import assert from 'node:assert/strict'

export const sourceFixture = () =>
  JSON.parse(
    readFileSync(
      new URL('./fixtures/organisation-snapshot.json', import.meta.url),
    ),
  )
// Live administrative levels run from functional unit (1) to national (4).
export function liveSourceFixture() {
  const tree = sourceFixture()
  for (const row of tree.data) {
    row.AdminLevelID = 5 - row.AdminLevelID
    if (row.ParentAdminLevelID !== null) row.ParentAdminLevelID = 5 - row.ParentAdminLevelID
  }
  return tree
}
export function useSource(t, handle) {
  const names = ['SAICONNECT_BASE_URL', 'SAICONNECT_API_KEY']
  const previous = names.map((k) => process.env[k])
  process.env.SAICONNECT_BASE_URL = 'https://sai.example.test'
  process.env.SAICONNECT_API_KEY = 'fixture-only'
  t.after(() =>
    names.forEach((k, i) => {
      if (previous[i] === undefined) delete process.env[k]
      else process.env[k] = previous[i]
    }),
  )
  return t.mock.method(globalThis, 'fetch', handle)
}
export async function mockParticipatingUnits(t) {
  const body = sourceFixture()
  // Synthetic account mappings belong only to this suite's isolated database.
  body.data.push({ ...body.data[3], LocaleID: 3914, Name: 'Another Samithi' })
  body.totalRecords++
  body.summary.samithis++
  const mappings = [
    ['9000000103', 3912],
    ['9000000110', 3913],
    ['9000000101', 3914],
  ]
  for (const [phone, id] of mappings)
    await query(
      "UPDATE app_user SET portal_profile=JSON_SET(portal_profile,'$.saiConnectSamithiId',?) WHERE external_subject=?",
      [String(id), phone],
    )
  useSource(t, async (url) => {
    assert.equal(url.pathname, '/api/v1/organisation/orgsnapshot')
    assert.equal(url.searchParams.get('status'), '1')
    return Response.json(body)
  })
}
export async function confirmedCoverage(admin, cycleId, locales) {
  async function action(name, params) {
    const result = await admin(name, { cycleId, ...params })
    assert.equal(result.statusCode, 200, result.body.error)
    return result.body
  }
  const data = await action('organisationSnapshot')
  const units = data.rows
    .filter((r) => locales.includes(Number(r.locale)) && r.kind === 'unit')
    .map((r) => r.unitId)
  assert.equal(units.length, locales.length)
  const saved = await action('saveCoverage', {
    revision: data.cycle.revision,
    units,
  })
  return action('confirmCoverage', { revision: saved.cycle.revision })
}
