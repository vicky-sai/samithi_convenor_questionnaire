import { query } from './database.js'
import {
  checkedId,
  normaliseOrganisation,
  problem,
  retrieveOrganisation,
} from './organisation-source.js'
import {
  sampleRoleCatalogue,
  sampleOrganisation,
} from './organisation-sample.js'
import { scopeNames } from '../src/data/sai-access.js'

export function catalogueEntries(data) {
  const entries = []
  for (const [type, list, prefix] of [
    ['designation', data?.Designations, 'Designation'],
    ['customRole', data?.CustomRoles, 'CustomRole'],
  ]) {
    if (!Array.isArray(list))
      throw problem(
        502,
        'Sai Connect returned an incomplete assignment catalogue.',
      )
    const seen = new Set()
    for (const item of list) {
      const id = item?.[prefix + 'ID'],
        name = item?.[prefix + 'Name']
      if (
        !checkedId(id, 9007199254740991n) ||
        typeof name !== 'string' ||
        !name.trim() ||
        seen.has(Number(id))
      )
        throw problem(
          502,
          'Sai Connect returned an invalid assignment catalogue.',
        )
      seen.add(Number(id))
      entries.push({
        sourceType: type,
        sourceId: Number(id),
        name: name.trim(),
      })
    }
  }
  return entries
}

export const liveRoleCatalogue = () =>
  process.env.SAICONNECT_ROLES_LIVE === 'true'

export async function assignmentCatalogue(scopeKind, review) {
  if (!Object.hasOwn(scopeNames, scopeKind))
    throw problem(400, 'Choose an administrative level.')
  if (review && liveRoleCatalogue())
    throw problem(400, 'Use the Sai Connect assignment catalogue.')
  let tree
  if (review) tree = sampleOrganisation()
  else {
    if (!liveRoleCatalogue())
      throw problem(
        503,
        'The live assignment catalogue is not enabled. Use the review sample to test rules.',
      )
    const [service] = await query(
      "SELECT endpoint_path AS path FROM organisation_service WHERE service_code='hierarchy'",
    )
    tree = await retrieveOrganisation(service?.path)
  }
  const { rows } = normaliseOrganisation(tree)
  const levels = new Set(
    rows.filter((r) => r.kind === scopeKind).map((r) => r.level),
  )
  if (!levels.size) return []
  if (levels.size !== 1)
    throw problem(502, 'Sai Connect returned ambiguous administrative levels.')
  const [level] = levels
  const payload = review ? sampleRoleCatalogue(level) : await fetchRoles(level)
  if (
    payload?.success !== true ||
    String(payload.data?.AdminLevelID) !== String(level)
  )
    throw problem(502, 'Sai Connect did not confirm the selected level.')
  return catalogueEntries(payload.data)
}

async function fetchRoles(level) {
  const origin = new URL(process.env.SAICONNECT_BASE_URL).origin
  const url = new URL('/api/v1/access/roles', origin)
  if (url.protocol !== 'https:' || url.origin !== origin)
    throw problem(503, 'Configure a secure Sai Connect catalogue endpoint.')
  url.searchParams.set('AdminLevelID', String(level))
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      Authorization: 'Bearer ' + process.env.SAICONNECT_API_KEY,
    },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  }).catch(() => null)
  if (!response?.ok)
    throw problem(503, 'Sai Connect could not supply the assignment catalogue.')
  return response.json().catch(() => null)
}
