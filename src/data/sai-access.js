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
  return /^(?:[0-9]{1,80}|[A-Za-z][A-Za-z0-9_-]{1,79})$/.test(trimmed)
    ? trimmed.toUpperCase()
    : null
}

export function validRulePermission({ scopeKind, canFill, canView }) {
  return (
    Object.hasOwn(scopeNames, scopeKind) &&
    canFill === (scopeKind === 'unit') &&
    canView === (scopeKind !== 'unit')
  )
}
