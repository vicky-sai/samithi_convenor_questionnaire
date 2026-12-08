// Only send the service credential to the configured Sai Connect origin.
export function problem(status, message) {
  return Object.assign(Error(message), { status })
}

export function servicePath(value) {
  if (
    typeof value !== 'string' ||
    !/^\/(?!\/)/.test(value) ||
    /[\\#\s]/.test(value) ||
    value.length > 512
  )
    throw problem(
      400,
      'Enter a relative Sai Connect endpoint path starting with a single slash.',
    )
  return value
}

export async function fetchSaiConnectPage(url, key) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let response
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + key },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
    } catch {
      if (attempt === 0) continue
      throw problem(503, 'Sai Connect timed out or could not be reached.')
    }
    if ([401, 403].includes(response.status))
      throw problem(503, 'Sai Connect refused the service credential.')
    if (response.ok) return response
    if (response.status < 500 || attempt === 1)
      throw problem(503, 'Sai Connect returned HTTP ' + response.status + '.')
  }
}

// Retain custom service paths and upgrade the original database default.
export function hierarchyPath(path) {
  const url = new URL(servicePath(path), 'https://organisation.invalid')
  if (url.pathname === '/api/v1/organisation/snapshot') url.pathname = '/api/v1/organisation/orgsnapshot'
  url.searchParams.delete('status')
  return url.pathname + url.search
}

export async function retrieveOrganisation(path, { activeOnly = false } = {}) {
  const { SAICONNECT_API_KEY: key, SAICONNECT_BASE_URL: base } = process.env
  if (!path || !base || !key)
    throw problem(
      503,
      'Configure the Sai Connect organisation endpoint and service credential.',
    )
  const origin = new URL(base).origin
  const seen = new Set()
  let url = new URL(hierarchyPath(path), origin),
    first
  const data = []
  while (url) {
    if (activeOnly) url.searchParams.set('status', '1')
    else url.searchParams.delete('status')
    if (
      url.protocol !== 'https:' ||
      url.origin !== origin ||
      url.username ||
      url.password ||
      seen.has(url.href) ||
      seen.size >= 1000
    )
      throw problem(422, 'Invalid Sai Connect pagination link.')
    seen.add(url.href)
    const response = await fetchSaiConnectPage(url, key)
    const page = await response.json().catch(() => {
      throw problem(422, 'Invalid Sai Connect response.')
    })
    if (
      page?.success !== true ||
      !Array.isArray(page.data) ||
      !page.data.length ||
      (first &&
        (page.snapshotAt !== first.snapshotAt ||
          page.totalRecords !== first.totalRecords))
    )
      throw problem(422, 'Incomplete or inconsistent Sai Connect snapshot.')
    if (activeOnly && page.data.some(row => row?.IsActive !== true))
      throw problem(422, 'Sai Connect returned records without active status in an active-only snapshot.')
    first ||= page
    for (const row of page.data) data.push(row)
    const next = response.headers
      .get('link')
      ?.match(/<([^>]+)>\s*;\s*rel="?next"?(?:\s*[,;]|$)/i)?.[1]
    url = next ? new URL(next, url) : null
  }
  return { ...first, data }
}

// Only simultaneous workspace reads share a download. Each request resolves its own member grants.
const pendingHierarchies = new Map()
export function viewerHierarchy(path) {
  const key = JSON.stringify([process.env.SAICONNECT_BASE_URL, path])
  let pending = pendingHierarchies.get(key)
  if (!pending) {
    pending = retrieveOrganisation(path)
      .then(body => normaliseOrganisation(body).rows)
      .finally(() => pendingHierarchies.delete(key))
    pendingHierarchies.set(key, pending)
  }
  return pending
}

export const levels = ['national', 'state', 'district', 'unit']
const categoryCodes = new Map([
  ['samithi', 'samithi'],
  ['bhajan mandali', 'bhajan-mandali'],
  ['bhajana mandali', 'bhajan-mandali'],
])
export const checkedId = (v, max) =>
  (typeof v === 'number' ? Number.isSafeInteger(v) : typeof v === 'string') &&
  /^[1-9]\d*$/.test(String(v)) &&
  String(v).length <= 19 &&
  BigInt(v) <= max
export function normaliseOrganisation(body) {
  const invalid = (message) => {
    throw problem(422, message)
  }
  if (
    body?.success !== true ||
    !Array.isArray(body.data) ||
    !body.data.length ||
    body.totalRecords !== body.data.length
  )
    invalid('The reported record count does not match the complete dataset.')
  if (
    typeof body.snapshotAt !== 'string' ||
    !/(Z|[+-]\d{2}:\d{2})$/.test(body.snapshotAt) ||
    !Number.isFinite(Date.parse(body.snapshotAt))
  )
    invalid('A valid snapshot capture timestamp with timezone is required.')
  const micros = (body.snapshotAt.match(/\.(\d+)/)?.[1] || '')
    .padEnd(6, '0')
    .slice(0, 6)
  const captured =
    new Date(body.snapshotAt).toISOString().slice(0, 19).replace('T', ' ') +
    '.' +
    micros
  const byKey = new Map(),
    kindForLevel = new Map()
  const counts = {
    national: 0,
    states: 0,
    districts: 0,
    samithis: 0,
    bhajanMandalis: 0,
  }
  for (const item of body.data) {
    if (
      !item ||
      !checkedId(item.AdminLevelID, 2147483647n) ||
      !checkedId(item.LocaleID, 9223372036854775807n)
    )
      invalid('Invalid administrative level or locale ID.')
    const level = Number(item.AdminLevelID),
      locale = String(item.LocaleID)
    const key = 'sc:' + level + ':' + locale
    const label = item.AdminLevelName?.toLowerCase?.().trim()
    const kind = ['functional unit', 'samithi', 'samiti'].includes(label) ? 'unit' : label
    if (
      !levels.includes(kind) ||
      (kindForLevel.has(level) && kindForLevel.get(level) !== kind)
    )
      invalid('Unknown or inconsistent administrative level for ' + key)
    kindForLevel.set(level, kind)
    if (byKey.has(key)) invalid('Duplicate organisation ' + key)
    const name = typeof item.Name === 'string' && item.Name.trim()
    if (!name || name.length > 255)
      invalid('Invalid organisation name for ' + key)
    const parentLevel = item.ParentAdminLevelID,
      parentLocale = item.ParentLocaleID
    if (
      kind === 'national'
        ? parentLevel !== null || parentLocale !== null
        : !checkedId(parentLevel, 2147483647n) ||
          !checkedId(parentLocale, 9223372036854775807n)
    )
      invalid('Invalid parent identifiers for ' + key)
    const category =
      kind === 'unit'
        ? categoryCodes.get(item.CategoryName?.toLowerCase?.().trim())
        : null
    if (kind === 'unit' && !category)
      invalid('Unknown functional unit category for ' + key)
    const active = item.IsActive ?? null
    if (active !== null && typeof active !== 'boolean')
      invalid('Invalid operational status for ' + key)
    const established = item.EstablishmentDate ?? null
    if (
      established !== null &&
      (typeof established !== 'string' ||
        !/^\d{4}-\d\d-\d\d$/.test(established) ||
        !Number.isFinite(Date.parse(established)) ||
        new Date(established).toISOString().slice(0, 10) !== established)
    )
      invalid('Invalid establishment date for ' + key)
    counts[
      {
        national: 'national',
        state: 'states',
        district: 'districts',
        unit: category === 'samithi' ? 'samithis' : 'bhajanMandalis',
      }[kind]
    ]++
    byKey.set(key, {
      key,
      level,
      locale,
      parentLevel,
      parentLocale,
      kind,
      name,
      category,
      established,
      active,
    })
  }
  if (!counts.national) invalid('The national administration is missing.')
  for (const row of byKey.values()) {
    if (row.kind === 'national') continue
    const parent = byKey.get('sc:' + row.parentLevel + ':' + row.parentLocale)
    if (parent?.kind !== levels[levels.indexOf(row.kind) - 1])
      invalid('Missing, circular or incorrect parent for ' + row.key)
  }
  if (Object.keys(counts).some((k) => counts[k] !== body.summary?.[k]))
    invalid('Sai Connect summary totals do not match the hierarchy.')
  return {
    captured,
    rows: [...byKey.values()].sort(
      (a, b) => levels.indexOf(a.kind) - levels.indexOf(b.kind),
    ),
  }
}
