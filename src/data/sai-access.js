export const accessFeatures = {
  configure: 'Edit framework and assessment cycles',
  publish: 'Publish frameworks and open cycles',
  reopen: 'Review and reopen submissions',
  translate: 'Edit translations',
  audit: 'View change history',
  users: 'Manage accounts and access',
  responses: 'Read submissions across all units',
  integrations: 'Manage Sai Connect integration settings',
}
export const scopeNames = {
  national: 'National',
  state: 'State',
  district: 'District',
  unit: 'Functional unit',
}
export const validSaiId = (value) =>
  typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{1,79}$/.test(value)
