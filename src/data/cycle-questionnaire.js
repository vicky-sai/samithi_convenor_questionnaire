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
// The evidence a rule can use. A cycle may change it within its pinned version.
export const evidenceSettings = ['responseInput', 'questions', 'inputLinks', 'dataPoints']
export const cycleSettingKeys = [
  'classification',
  'assessmentRule',
  ...evidenceSettings,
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
    inclusionEnabled: base.inclusionEnabled ?? defaultIndicatorSettings.inclusionEnabled,
  }
  for (const key of indicatorFlags) settings[key] = Boolean(settings[key])
  for (const key of indicatorTextSettings) settings[key] ??= ''
  return { ...settings, ...overrides }
}

// No evidence and an empty evidence list are the same.
const noEvidence = (value) =>
  value == null || (typeof value === 'object' && !Object.keys(value).length)
function differs(key, value, base) {
  if (evidenceSettings.includes(key))
    return !(noEvidence(value) && noEvidence(base)) && JSON.stringify(value) !== JSON.stringify(base)
  return key === 'assessmentRule' ? JSON.stringify(value) !== JSON.stringify(base) : value !== base
}

// Keep only cycle-specific values so other settings continue to inherit the master.
export function indicatorOverrides(question, settings) {
  if (!settings) return null
  const defaults = cycleSettings(question)
  const entries = cycleSettingKeys
    .filter(
      (key) => settings[key] !== undefined && differs(key, settings[key], defaults[key]),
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

function applyChoices(field, rules) {
  const here = rules.find((r) => !r.path.length)
  const result = { ...field }
  if (here) {
    result.cycleDisabledOptions = here.disabled
    result.options = (field.options || []).map((o) =>
      here.disabled.includes(o.id) ? { ...o, active: false } : o,
    )
  }
  if (field.fields)
    result.fields = field.fields.map((child) => {
      const children = rules
        .filter((r) => r.path[0] === child.id)
        .map((r) => ({ ...r, path: r.path.slice(1) }))
      return children.length ? applyChoices(child, children) : child
    })
  return result
}

export function applyCycleQuestions(master, rules) {
  if (!rules || !Object.keys(rules).length) return master
  const questions = cycleQuestions(master)
    .filter((q) => !rules[q.id]?.excluded)
    .map((q) => {
      const rule = rules[q.id]
      const chosen = rule?.choices?.length ? applyChoices(q, rule.choices) : q
      const field = rule?.answerOptions ? { ...chosen, ...rule.answerOptions } : chosen
      if (!rule?.settings) return field
      return {
        ...field,
        indicator: { questions: [], ...cycleSettings(q, rule.settings) },
      }
    })
  const included = new Set(questions.map((q) => q.id))
  const sections = new Set(questions.map((q) => q.section))
  function evidence(indicator) {
    return {
      ...indicator,
      questions: (indicator.questions || []).filter((id) => included.has(id)),
      inputLinks: Object.fromEntries(
        Object.entries(indicator.inputLinks || {}).filter(([id]) =>
          included.has(id),
        ),
      ),
    }
  }
  return {
    ...master,
    sections: master.sections.filter((s) => sections.has(s.id)),
    questions: questions.map((q) =>
      q.indicator ? { ...q, indicator: evidence(q.indicator) } : q,
    ),
    indicators: master.indicators
      .filter((i) => sections.has(i.section))
      .map(evidence),
  }
}
