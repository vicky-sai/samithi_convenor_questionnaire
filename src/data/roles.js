export const grants = {
  convenor: [],
  dp: ['dashboard', 'responses'],
  state: ['dashboard', 'responses'],
  national: ['dashboard', 'responses', 'export'],
  config: ['configure', 'audit'],
  translator: ['translate'],
  approver: ['publish', 'reopen', 'audit'],
  admin: [
    'configure',
    'publish',
    'reopen',
    'users',
    'audit',
    'responses',
    'dashboard',
    'export',
  ],
}
export function allowedRights(role) {
  return ['dp', 'state', 'national'].includes(role)
    ? ['dashboard', 'responses', 'export']
    : grants[role] || []
}
export function canEditTranslations(profile, locale) {
  return (
    (profile.role === 'admin' && profile.rights.includes('configure')) ||
    (['translator','delegated'].includes(profile.role) && profile.rights.includes('translate') &&
      (locale === undefined || profile.translationLanguages?.includes(locale)))
  )
}
