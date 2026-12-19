import { pathValue, sourcePathKeys } from '../src/framework.js'
import { activityTypes, listChoices } from '../src/data/choice-lists.js'
import { readChoiceLists } from './choice-lists.js'

function unavailable(message) {
  return Object.assign(Error(message), { status: 503 })
}

const profileFailure =
  'Sai Connect could not supply the unit information. Please try again or ask the administrator to check the unit ID and service access.'
const masterFailure =
  'Sai Connect could not supply the activity master. Check the endpoint under Integration settings and try again.'

async function request(path, params, failure = profileFailure) {
  const base = process.env.SAICONNECT_BASE_URL
  const key = process.env.SAICONNECT_API_KEY
  if (!base || !key)
    throw unavailable(
      'Sai Connect is not configured. Please contact the portal administrator.',
    )
  const url = new URL(path, base)
  if (url.protocol !== 'https:' || url.username || url.password)
    throw unavailable('Sai Connect requires a secure service address.')
  if (params) url.search = new URLSearchParams(params)
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + key },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) throw Error()
    const body = await response.json()
    if (body?.success !== true) throw Error()
    return body
  } catch {
    throw unavailable(failure)
  }
}

// Integration settings choose which activity types make up each choice list.
export async function activityMaster(endpoint) {
  const master = await request(endpoint, undefined, masterFailure)
  if (!Array.isArray(master.activityMaster)) throw unavailable(masterFailure)
  return master
}

// Sai Connect sends isVacant as the text "Yes" or "No", although its contract describes
// a boolean. Only a yes (or true) marks a post vacant: the text "No" does not.
export const vacantPost = (value) =>
  value === true || value === 1 ||
  (typeof value === 'string' && /^(yes|y|true|1)$/i.test(value.trim()))

// The imported catalogue uses shorter names than the profile contract.
// Only map values with the same meaning. Missing metrics stay unavailable.
function profileValues(profile, catalog) {
  const unit = profile.samithiProfile
  const members = profile.membershipProfile
  const office = profile.officeBearers
  const positions =
    catalog.questions
      .find((q) => q.source === 'officeBearers')
      ?.fields?.find((f) => f.id === 'position')?.options || []
  const legacy = {
    samithi: unit.samithiName,
    district: unit.districtName,
    state: unit.stateName,
    category: unit.samithiCategoryName,
    convenorId: unit.convenorSaiConnectId,
    name: office?.find(
      (o) =>
        !vacantPost(o.isVacant) &&
        o.saiConnectId &&
        o.saiConnectId === unit.convenorSaiConnectId,
    )?.memberName,
    membership: members,
    sevadal: {
      total: members?.membershipCategories?.find(
        (c) => c.categoryName?.toLowerCase() === 'sevadal',
      )?.total,
    },
    balVikasMembers: { alumni: members?.balVikasAlumni?.total },
    officeBearers: office?.map((o) => ({
      ...o,
      position:
        positions.find((p) => p.label?.en === o.designationName)?.id ??
        o.designationName,
      name: o.memberName,
      appointedOn: o.appointmentDate,
      status: vacantPost(o.isVacant) ? 'vacant' : undefined,
    })),
  }
  if (Array.isArray(profile.adoptedPlaces)) {
    const places = (pattern) =>
      profile.adoptedPlaces
        .filter((p) => pattern.test(p.adoptedPlaceTypeName))
        .map((p) => ({
          name: p.adoptedPlaceName,
          management:
            typeof p.isJointlyAdopted === 'boolean'
              ? p.isJointlyAdopted
                ? 'joint'
                : 'independent'
              : undefined,
          tribal: /tribal/i.test(p.adoptedPlaceTypeName) ? 'yes' : 'no',
        }))
    legacy.adoptedVillages = places(/village/i)
    legacy.vidyaJyotiSchools = places(/vidya\s*jyoti.*school/i)
  }
  return { ...profile, ...legacy }
}

export async function saiConnectSnapshot(unit, catalog) {
  const period = catalog.period
  const snapshot = {
    provider: 'Sai Connect',
    schema: '1.0',
    status: 'unlinked',
    period,
    retrievedAt: new Date().toISOString(),
    data: {},
  }
  if (!unit.saiConnectSamithiId) return snapshot
  const id = String(unit.saiConnectSamithiId)
  if (!/^[1-9]\d{0,14}$/.test(id))
    throw unavailable('Check the Sai Connect Samithi ID for this account.')
  const paths = new Set()
  const points = new Map((catalog.dataPoints || []).map((p) => [p.id, p]))
  function includePoint(id) {
    const point = points.get(id)
    if (point && !point.calculation && point.active !== false) paths.add(point.path)
  }
  function visit(field) {
    if (field.dataPoint) includePoint(field.dataPoint)
    else if (field.source) paths.add(field.source)
    field.indicator?.dataPoints?.forEach(includePoint)
    if (field.optionsSource) paths.add(field.optionsSource)
    function condition(w) {
      if (w?.id?.startsWith('source.')) paths.add(w.id.slice(7))
      for (const child of w?.all || w?.any || []) condition(child)
    }
    condition(field.when)
    field.fields?.forEach(visit)
  }
  catalog.questions.forEach(visit)
  for (const indicator of catalog.indicators || [])
    indicator.dataPoints?.forEach(includePoint)
  const needMaster = [...paths].some((p) => /^activityMasters?(\.|$)/.test(p))
  const lists = needMaster && (await readChoiceLists())
  const [profile, master] = await Promise.all([
    request('/api/v1/samithis/' + id + '/profile', {
      fromDate: period.from,
      toDate: period.to,
    }),
    needMaster && request(lists.endpoint),
  ])
  if (
    String(profile.samithiProfile?.samithiId) !== id ||
    profile.referencePeriod?.fromDate !== period.from ||
    profile.referencePeriod?.toDate !== period.to ||
    (needMaster && !Array.isArray(master.activityMaster))
  )
    throw unavailable(
      'Sai Connect returned a different unit, reporting period or unexpected response. Please check the unit mapping.',
    )
  const values = profileValues(profile, catalog)
  if (needMaster) {
    values.activityMasters = listChoices(activityTypes(master), lists.lists)
    values.activityMaster = master.activityMaster
  }
  // Select configured branches before freezing the profile for this cycle.
  const data = Object.create(null)
  for (const path of [...paths].sort((a, b) => a.length - b.length)) {
    const parts = sourcePathKeys(path)
    if (
      parts.some((key) =>
        ['__proto__', 'prototype', 'constructor'].includes(key),
      )
    )
      continue
    const value = pathValue(values, path)
    if (value == null || pathValue(data, path) !== undefined) continue
    let out = data
    for (const key of parts.slice(0, -1)) out = out[key] ??= Object.create(null)
    out[parts.at(-1)] = value
  }
  return {
    ...snapshot,
    status: 'available',
    schema: String(profile.schemaVersion || '1.0'),
    data,
  }
}
