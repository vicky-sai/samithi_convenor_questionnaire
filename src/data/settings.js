// Portal-wide settings edited in the Settings tab. A setting that has not been
// saved uses its default, so a new setting changes nothing until an admin does.
export const responseLevels = ['district', 'state', 'national']
export const responseLevelNames = { district: 'District', state: 'State', national: 'National' }

export const settingDefaults = {
  // Whether Sai Connect viewers granted at each level can open submitted answers.
  // With a level off, its viewers still see which units have submitted.
  responseVisibility: { district: true, state: true, national: true },
}

export function settingError(key, value) {
  if (!Object.hasOwn(settingDefaults, key)) return 'Choose a listed setting.'
  if (key === 'responseVisibility') {
    const keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : null
    if (!keys || keys.length !== responseLevels.length ||
      responseLevels.some((level) => typeof value[level] !== 'boolean'))
      return 'Choose whether each level can view answers.'
  }
  return ''
}
