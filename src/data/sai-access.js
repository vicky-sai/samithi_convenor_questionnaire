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

// What one designation or role of a rule may do. Above units each one carries its own
// fill and view marks; rules saved before that carry them on the rule for every entry.
export function assignmentPermission(rule, entry) {
  if (rule.scopeKind === 'unit') return { canFill: Boolean(rule.canFill), canView: Boolean(rule.canView) }
  return {
    canFill: typeof entry?.canFill === 'boolean' ? entry.canFill : Boolean(rule.canFill),
    canView: typeof entry?.canView === 'boolean' ? entry.canView : Boolean(rule.canView),
  }
}

// Samithi / Bhajan Mandali assignments fill and submit their unit's questionnaire.
// Above units a rule fills when any of its entries fills and views when any views.
export function validRulePermission({ scopeKind, canFill, canView }) {
  return (
    Object.hasOwn(scopeNames, scopeKind) &&
    (scopeKind === 'unit'
      ? canFill === true && canView === false
      : typeof canFill === 'boolean' && typeof canView === 'boolean' && (canFill || canView))
  )
}
