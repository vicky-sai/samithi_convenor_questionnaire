import {
  checkedId,
  normaliseOrganisation,
  problem,
  fetchSaiConnectPage,
} from './organisation-source.js'
import {
  sampleRoleCatalogue,
  sampleOrganisation,
} from './organisation-sample.js'
import { scopeNames, saiAdminLevelIds } from '../src/data/sai-access.js'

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
  process.env.VERCEL_ENV === 'production' || process.env.SAICONNECT_ROLES_LIVE !== 'false'

export async function assignmentCatalogue(scopeKind, review) {
  if (!Object.hasOwn(scopeNames, scopeKind))
    throw problem(400, 'Choose an administrative level.')
  if (review === liveRoleCatalogue())
    throw problem(400, 'Reload User access to use the configured assignment catalogue.')

  let level = saiAdminLevelIds[scopeKind]
  if (review) {
    // Historical demo assignments have their own hierarchy and identifiers.
    const { rows } = normaliseOrganisation(sampleOrganisation())
    level = rows.find((row) => row.kind === scopeKind).level
  }
  const payload = review ? sampleRoleCatalogue(level) : await fetchRoles(level)
  if (
    payload?.success !== true ||
    String(payload.data?.AdminLevelID) !== String(level)
  )
    throw problem(502, 'Sai Connect did not confirm the selected level.')
  return catalogueEntries(payload.data)
}

async function fetchRoles(level) {
  const { SAICONNECT_API_KEY: key, SAICONNECT_BASE_URL: base } = process.env
  if (!key || !URL.canParse(base))
    throw problem(503, 'Configure the Sai Connect service address and credential.')
  const url = new URL('/api/v1/access/roles', base)
  if (url.protocol !== 'https:' || url.username || url.password)
    throw problem(503, 'Configure a secure Sai Connect catalogue endpoint.')
  url.searchParams.set('adminLevelID', String(level))
  const response = await fetchSaiConnectPage(url, key)
  return response.json().catch(() => null)
}
