export const grants = {
  convenor: [],
  dp: ['dashboard', 'responses'],
  state: ['dashboard', 'responses'],
  national: ['dashboard', 'responses', 'export'],
  config: ['frameworks', 'assessment', 'cycles', 'dataPoints', 'audit'],
  translator: ['translate'],
  approver: ['publish', 'reopen', 'audit'],
  admin: [
    'frameworks',
    'assessment',
    'cycles',
    'dataPoints',
    'publish',
    'reopen',
    'users',
    'settings',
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
    (profile.role === 'admin' && profile.rights.includes('frameworks')) ||
    (['translator','delegated'].includes(profile.role) && profile.rights.includes('translate') &&
      (locale === undefined || profile.translationLanguages?.includes(locale)))
  )
}
