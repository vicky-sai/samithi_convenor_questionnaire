import { isDeepStrictEqual } from 'node:util'
import { indicatorTextSettings } from '../src/data/cycle-questionnaire.js'

// Indicator settings edited on the Assessment and Evidence tabs. Changing them
// needs the assessment criteria permission. Every other part of a definition
// needs the framework (or, within a cycle, the cycle) editing permission.
export const assessmentSettingKeys = [
  'assessmentRule',
  'responseInput',
  'inputLinks',
  'questions',
  'dataPoints',
  ...indicatorTextSettings,
]

// Compare stored and submitted values alike: key order and undefined values do not count.
const plain = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)))
const same = (a, b) => isDeepStrictEqual(plain(a), plain(b))
// Empty notes and empty evidence lists are the same as unset ones.
const empty = (v) => v == null || v === '' || (Array.isArray(v) && !v.length)
function pick(value, keys) {
  const entries = keys.filter((k) => !empty(value?.[k])).map((k) => [k, value[k]])
  return entries.length ? Object.fromEntries(entries) : null
}
const omit = (value, keys) =>
  Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k)))

// An indicator keeps its criteria at the top level; a question keeps them in `indicator`.
function definitionParts(item, kind) {
  if (!item) return [null, null]
  if (kind === 'indicator')
    return [omit(item, assessmentSettingKeys), pick(item, assessmentSettingKeys)]
  if (!item.indicator) return [item, null]
  return [
    { ...item, indicator: omit(item.indicator, assessmentSettingKeys) },
    pick(item.indicator, assessmentSettingKeys),
  ]
}

export function definitionNeeds(before, after, kind) {
  const needs = new Set()
  if (kind === 'point') {
    if (!same(before, after)) needs.add('dataPoints')
    return needs
  }
  const [frameBefore, criteriaBefore] = definitionParts(before, kind)
  const [frameAfter, criteriaAfter] = definitionParts(after, kind)
  if (!same(frameBefore, frameAfter)) needs.add('frameworks')
  if (!same(criteriaBefore, criteriaAfter)) needs.add('assessment')
  return needs
}

const definitionGroups = { questions: 'question', indicators: 'indicator', dataPoints: 'point' }

export function catalogNeeds(before, after) {
  const needs = new Set()
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    const kind = definitionGroups[key]
    if (!kind) {
      if (!same(before?.[key], after?.[key])) needs.add('frameworks')
      continue
    }
    const previous = before?.[key] || [],
      next = after?.[key] || []
    // Adding, removing or reordering items changes the framework or its data points.
    if (!same(previous.map((x) => x?.id), next.map((x) => x?.id)))
      needs.add(kind === 'point' ? 'dataPoints' : 'frameworks')
    const old = new Map(previous.map((x) => [x?.id, x]))
    for (const item of next)
      for (const need of definitionNeeds(old.get(item?.id), item, kind)) needs.add(need)
  }
  return needs
}

// Cycle questionnaire: {category: {question: {excluded, choices, answerOptions, settings}}}.
// Settings hold only the values that differ from the master.
function cycleParts(questionnaire) {
  const frame = {},
    criteria = {}
  for (const [category, entries] of Object.entries(questionnaire || {}))
    for (const [question, { settings, ...rest } = {}] of Object.entries(entries || {})) {
      const kept = settings ? omit(settings, assessmentSettingKeys) : {}
      const entry = { ...rest, ...(Object.keys(kept).length && { settings: kept }) }
      if (Object.keys(entry).length) (frame[category] ??= {})[question] = entry
      // A cycle stores only overrides, so an emptied list or note is still a change.
      const assessed = Object.fromEntries(assessmentSettingKeys
        .filter((k) => settings?.[k] !== undefined).map((k) => [k, settings[k]]))
      if (Object.keys(assessed).length) (criteria[category] ??= {})[question] = assessed
    }
  return [frame, criteria]
}

export function cycleQuestionNeeds(before, after) {
  const needs = new Set()
  const [frameBefore, criteriaBefore] = cycleParts(before)
  const [frameAfter, criteriaAfter] = cycleParts(after)
  if (!same(frameBefore, frameAfter)) needs.add('cycles')
  if (!same(criteriaBefore, criteriaAfter)) needs.add('assessment')
  return needs
}
