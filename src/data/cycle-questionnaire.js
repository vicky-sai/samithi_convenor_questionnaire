// Reuse the original catalogue and its version history as the shared master.
export const masterFrameworkId = 'samithi'

// Only active master items in the category can be linked to a cycle.
const enabled = (item) =>
  item.active !== false && item.categoryEnabled !== false

export function cycleQuestions(catalog) {
  const sections = new Set(catalog.sections.filter(enabled).map((s) => s.id))
  return catalog.questions.filter((q) => enabled(q) && sections.has(q.section))
}

export function choiceFields(field, path = []) {
  if (!enabled(field)) return []
  return [
    ...(['choice', 'multi'].includes(field.type) ? [{ field, path }] : []),
    ...(field.fields || []).flatMap((child) =>
      choiceFields(child, [...path, child.id]),
    ),
  ]
}

export const indicatorTextSettings = [
  'requiredFrequency',
  'applicability',
  'formula',
  'outcomeRules',
  'findings',
  'responsibility',
]
export const indicatorFlags = [
  'evaluationEnabled',
  'pillarIncluded',
  'overallIncluded',
  'findingsIncluded',
  'inclusionEnabled',
  'critical',
]
export const cycleSettingKeys = [
  'classification',
  ...indicatorTextSettings,
  ...indicatorFlags,
]

export const defaultIndicatorSettings = {
  classification: 'C',
  evaluationEnabled: true,
  pillarIncluded: true,
  overallIncluded: true,
  findingsIncluded: true,
  inclusionEnabled: true,
  critical: false,
}

export function cycleSettings(question, overrides) {
  const base = question.indicator || defaultIndicatorSettings
  const settings = {
    ...base,
    overallIncluded: base.overallIncluded ?? base.pillarIncluded,
  }
  for (const key of indicatorFlags) settings[key] = Boolean(settings[key])
  for (const key of indicatorTextSettings) settings[key] ??= ''
  return { ...settings, ...overrides }
}

// Keep only cycle-specific values so other settings continue to inherit the master.
export function indicatorOverrides(question, settings) {
  if (!settings) return null
  const defaults = cycleSettings(question)
  const entries = cycleSettingKeys
    .filter(
      (key) => settings[key] !== undefined && settings[key] !== defaults[key],
    )
    .map((key) => [key, settings[key]])
  return entries.length || !question.indicator
    ? Object.fromEntries(entries)
    : null
}

// Rebinding a draft to a newer master keeps settings for surviving item and option IDs.
export function compatibleCycleRules(rules, catalog) {
  const questions = new Map(cycleQuestions(catalog).map((q) => [q.id, q]))
  const result = {}
  for (const [id, rule] of Object.entries(rules)) {
    const q = questions.get(id)
    if (!q) continue
    const { choices } = rule
    const rest = { ...rule }
    if (choices) {
      const fields = new Map(
        choiceFields(q).map(({ field, path }) => [JSON.stringify(path), field]),
      )
      const kept = choices.flatMap(({ path, disabled }) => {
        const field = fields.get(JSON.stringify(path))
        const ids = disabled.filter((id) =>
          field?.options?.some((o) => o.id === id && enabled(o)),
        )
        return ids.length ? [{ path, disabled: ids }] : []
      })
      if (kept.length) rest.choices = kept
      else delete rest.choices
    }
    if (Object.keys(rest).length) result[id] = rest
  }
  return result
}
