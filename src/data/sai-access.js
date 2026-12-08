export const saiAdminLevelIds = { unit: 1, district: 2, state: 3, national: 4 }

export const scopeNames = {
  national: 'National',
  state: 'State',
  district: 'District',
  unit: 'Samithi / Bhajan Mandali',
}
export function normaliseSaiId(value) {
  const id = Number.isSafeInteger(value) && value >= 0 ? String(value) : value
  if (typeof id !== 'string') return null
  const trimmed = id.trim()
  return /^[0-9]{1,80}$/.test(trimmed) ? trimmed : null
}

export function memberIdentifier(value) {
  if (typeof value !== 'string') return null
  const input = value.trim().replace(/^\+91[ -]?(?=\d{10}$)/, '')
  return /^(?:\d{6}|\d{10})$/.test(input) ? input : null
}

export function validRulePermission({ scopeKind, canFill, canView }) {
  return (
    Object.hasOwn(scopeNames, scopeKind) &&
    canFill === (scopeKind === 'unit') &&
    canView === (scopeKind !== 'unit')
  )
}
