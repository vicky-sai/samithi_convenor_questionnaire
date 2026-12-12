import { masterFrameworkId } from './cycle-questionnaire.js'

// The bodies a framework can assess, matching the levels of the organisational
// snapshot. Samithis and Bhajan Mandalis share the master framework. District,
// State and National each keep a framework of their own; it is created when an
// admin starts it, with the level as its category and framework code.
export const adminLevels = [
  { id: 'unit', label: 'Samithi and Bhajan Mandali', master: masterFrameworkId, one: 'unit', many: 'units' },
  { id: 'district', label: 'District', master: 'district', one: 'district', many: 'districts' },
  { id: 'state', label: 'State', master: 'state', one: 'state', many: 'states' },
  { id: 'national', label: 'National', master: 'national', one: 'national body', many: 'national bodies' },
]

export const levelLabel = (level) => adminLevels.find((l) => l.id === level)?.label
// The word for a number of bodies of a level, such as "district" or "units".
export const levelNoun = (level, count) => {
  const l = adminLevels.find((x) => x.id === level) || adminLevels[0]
  return count === 1 ? l.one : l.many
}
// Such as "1 district" or "12 units".
export const levelCount = (level, count) => count + ' ' + levelNoun(level, count)
// A cycle assesses one level, named by the categories it binds.
export const bindingLevel = (codes) =>
  codes.map(levelOf).find((level) => level !== 'unit') || 'unit'
// The framework a level's cycles use.
export const levelMaster = (level) => adminLevels.find((l) => l.id === level)?.master
// The level a category or framework belongs to; every other category is a unit category.
export const levelOf = (code) =>
  adminLevels.find((l) => l.id !== 'unit' && l.master === code)?.id || 'unit'
export const isLevelMaster = (code) => adminLevels.some((l) => l.master === code)
