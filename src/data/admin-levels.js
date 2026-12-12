import { masterFrameworkId } from './cycle-questionnaire.js'

// The bodies a framework can assess, matching the levels of the organisational
// snapshot. Samithis and Bhajan Mandalis share the master framework. District,
// State and National each keep a framework of their own; it is created when an
// admin starts it, with the level as its category and framework code.
export const adminLevels = [
  { id: 'unit', label: 'Samithi and Bhajan Mandali', master: masterFrameworkId },
  { id: 'district', label: 'District', master: 'district' },
  { id: 'state', label: 'State', master: 'state' },
  { id: 'national', label: 'National', master: 'national' },
]

export const levelLabel = (level) => adminLevels.find((l) => l.id === level)?.label
// The framework a level's cycles use.
export const levelMaster = (level) => adminLevels.find((l) => l.id === level)?.master
// The level a category or framework belongs to; every other category is a unit category.
export const levelOf = (code) =>
  adminLevels.find((l) => l.id !== 'unit' && l.master === code)?.id || 'unit'
export const isLevelMaster = (code) => adminLevels.some((l) => l.master === code)
