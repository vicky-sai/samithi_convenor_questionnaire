export const scopeNames = {
  national: 'National',
  state: 'State',
  district: 'District',
  unit: 'Samithi / Bhajan Mandali',
}
export const validSaiId = (value) =>
  typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{1,79}$/.test(value)

export function validRulePermission({ scopeKind, canFill, canView }) {
  return (
    Object.hasOwn(scopeNames, scopeKind) &&
    canFill === (scopeKind === 'unit') &&
    canView === (scopeKind !== 'unit')
  )
}
