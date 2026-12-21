// The answer limits an admin can change in the published version an in-progress cycle uses
// (see server/cycle-limits.js): the range a number or date accepts, the earlier answers
// that set its maximum, and how many options a multi-select answer takes. The rest of a
// question stays as published.
const numberKeys = ['min', 'max', 'maxField', 'maxFields']
const keysByType = {
  number: numberKeys,
  decimal: numberKeys,
  date: ['minDate', 'maxDate', 'maxField', 'maxFields'],
  multi: ['min', 'max'],
}

export const limitSettingKeys = ['min', 'max', 'minDate', 'maxDate', 'maxField', 'maxFields']

// The limits an answer of `type` takes, none for other types.
export const limitKeys = (type) => keysByType[type] || []

// A limit's name, as the question editor shows it.
export function limitSettingName(key, type) {
  const multi = type === 'multi'
  return {
    min: multi ? 'Minimum selections' : 'Minimum value',
    max: multi ? 'Maximum selections' : 'Maximum value',
    minDate: 'Earliest date',
    maxDate: 'Latest date',
    maxField: 'Answer code that sets the maximum',
    maxFields: 'Other answer codes that limit the maximum',
  }[key] || key
}

// The limits an answer has, with unset ones left out.
export function limitSettings(item) {
  const settings = {}
  for (const key of limitKeys(item?.type)) {
    const value = item[key]
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value) && !value.length) continue
    settings[key] = structuredClone(value)
  }
  return settings
}
