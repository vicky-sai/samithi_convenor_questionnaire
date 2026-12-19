// What a downloaded questionnaire shows: the sections, questions, fields and answer
// choices a respondent sees, with no responses, and optionally how each indicator is
// assessed. `text` turns a stored label into the document's language.
import { displayCode } from './definition-codes.js'
import { fields, options } from '../framework.js'
import { limitName } from './answer-limits.js'
import { answerMatrix } from './answer-matrix.js'
import {
  outcomes,
  sections as ruleSections,
  operators,
  measureNames,
  configuredEvidenceInputs,
  conditionInputs,
} from './question-assessment.js'

// Sections and questions follow the respondent form: inactive items, items switched off
// for the category and values kept for the backend are left out.
const listed = (item) =>
  Boolean(item) && item.active !== false && item.categoryEnabled !== false && item.sourceMode !== 'backend'

export function documentSections(catalog) {
  const questions = (catalog?.questions || []).filter(listed)
  const indicators = (catalog?.indicators || []).filter(listed)
  return (catalog?.sections || [])
    .filter((s) => s.active !== false && s.categoryEnabled !== false)
    .map((section) => ({
      section,
      questions: questions.filter((q) => q.section === section.id),
      indicators: indicators.filter((i) => i.section === section.id),
    }))
    .filter((s) => s.questions.length || s.indicators.length)
}

// Consecutive questions that share a subheading.
export function subsectionGroups(questions, text) {
  const groups = []
  for (const q of questions) {
    const name = text(q.subsection) || ''
    if (!groups.length || groups.at(-1).name !== name) groups.push({ name, questions: [] })
    groups.at(-1).questions.push(q)
  }
  return groups
}

export const assessed = (q) => Boolean(q.indicator?.evaluationEnabled)

export function documentCounts(catalog) {
  const parts = documentSections(catalog)
  const questions = parts.flatMap((p) => p.questions)
  return {
    sections: parts.filter((p) => p.questions.length).length,
    questions: questions.length,
    required: questions.filter((q) => q.required).length,
    conditional: questions.filter((q) => q.when).length,
    saiConnect: questions.filter((q) => sourceNote(q, catalog)).length,
    assessed: questions.filter(assessed).length,
  }
}

// How Sai Connect fills an item for the respondent, or '' when the respondent answers it.
// A value linked to a data point is shown read-only; a list linked to one is listed
// row by row from Sai Connect.
export function sourceNote(item, catalog) {
  if (!item || ['manual', 'backend'].includes(item.sourceMode)) return ''
  if (item.dataPoint) {
    const point = (catalog?.dataPoints || []).find((p) => p.id === item.dataPoint)
    if (!point || point.active === false) return ''
    return item.type === 'records' ? 'rows' : 'readOnly'
  }
  if (item.rowSource) return 'readOnly'
  if (!item.source) return ''
  const mode = item.sourceMode || (item.readOnly ? 'readOnly' : 'prefill')
  return ['readOnly', 'prefill', 'parallel'].includes(mode) ? mode : ''
}
export const sourceNotes = {
  readOnly: 'Filled in from Sai Connect',
  rows: 'Records listed from Sai Connect',
  prefill: 'Pre-filled from Sai Connect; the respondent can change it',
  parallel: 'Answered by the respondent; the Sai Connect value is shown alongside',
}

// The fields of a Sai Connect list that read one of its columns. The respondent
// answers the others.
export function listColumns(list, catalog) {
  const points = new Map((catalog?.dataPoints || []).map((p) => [p.id, p]))
  const listPoint = points.get(list?.dataPoint)
  if (sourceNote(list, catalog) !== 'rows' || !listPoint?.path) return new Set()
  const prefix = listPoint.path + '[].'
  return new Set(
    fields(list)
      .filter((f) => {
        const p = !['manual', 'backend'].includes(f.sourceMode) && points.get(f.dataPoint)
        return p && p.active !== false && p.path?.startsWith(prefix)
      })
      .map((f) => f.id),
  )
}

// The name of the Sai Connect list a choice adds its activities from.
export function activityList(item, listNames = {}) {
  if (!item?.optionsSource) return ''
  return listNames[item.optionsSource] || item.optionsSource.replace(/^activityMasters\./, '')
}

// "Shown when …": the condition that makes an item appear. `siblings` are the other
// fields of the same group, which a field's condition names first.
export function conditionText(when, { questions = [], siblings = [], dataPoints = [], text }) {
  if (!when) return ''
  // A nested group of several conditions is bracketed.
  const join = (list, word) =>
    list
      .map((c) => {
        const part = conditionText(c, { questions, siblings, dataPoints, text })
        const nested = c?.all || c?.any
        return part && Array.isArray(nested) && nested.length > 1 && list.length > 1 ? '(' + part + ')' : part
      })
      .filter(Boolean)
      .join(word)
  if (Array.isArray(when.all)) return join(when.all, ' and ')
  if (Array.isArray(when.any)) return join(when.any, ' or ')
  if (typeof when.id !== 'string') return ''
  const values = (when.values || []).map(String)
  if (when.id.startsWith('source.')) {
    const path = when.id.slice(7)
    const point = dataPoints.find((p) => p.path === path)
    const name = 'Sai Connect ' + (text(point?.label) || path)
    return name + ' is ' + (values.map((v) => '“' + v + '”').join(' or ') || 'given')
  }
  const field = siblings.find((f) => f.id === when.id)
  const question = !field && questions.find((q) => q.id === when.id)
  const target = field || question
  const name = question
    ? displayCode(question) + ' · ' + text(question.label)
    : field ? text(field.label) : when.id
  const valueName = (v) => {
    const option = target?.options?.find((o) => o.id === v)
    return '“' + (option ? text(option.label) : v) + '”'
  }
  return name + ' is ' + (values.map(valueName).join(' or ') || 'answered')
}

// Limits a respondent sees under a number or date.
export function limitNotes(item, { own = [], questions = [], text }) {
  const notes = []
  if (item.type === 'date') {
    if (item.minDate) notes.push(['Earliest', formatDate(item.minDate)])
    if (item.maxDate) notes.push(['Latest', formatDate(item.maxDate)])
  } else if (['number', 'decimal'].includes(item.type)) {
    if (item.min != null) notes.push(['Minimum', String(item.min)])
    if (item.max != null) notes.push(['Maximum', String(item.max)])
  }
  // A question's own limit names an earlier question by its code; a field's names a
  // sibling field, or part of an earlier question.
  const name = (id) => {
    const earlier = !own.length && questions.find((q) => q.id === id)
    return earlier ? displayCode(earlier) + ' · ' + text(earlier.label) : limitName(id, own, questions, text)
  }
  const caps = [...new Set([item.maxField, ...(item.maxFields || [])].filter(Boolean))]
  if (caps.length) notes.push(['Maximum set by', caps.map(name).join(', ')])
  return notes
}

export function formatDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''))
  return m ? m[3] + '/' + m[2] + '/' + m[1] : String(value || '')
}

// Records a list starts with, by the field that names each one.
export function listedRecords(item, text) {
  if (!item.fixedRowsBy || !Array.isArray(item.initialRows)) return []
  const field = fields(item).find((f) => f.id === item.fixedRowsBy)
  return item.initialRows.map((row) => {
    const value = row?.[item.fixedRowsBy]
    const option = field?.options?.find((o) => o.id === value)
    return option ? text(option.label) : String(value ?? '')
  }).filter(Boolean)
}

export function groupMatrix(item, text) {
  return answerMatrix(fields(item), (f) => text(f.label))
}

// --- Assessment details -------------------------------------------------------------

export const indicatorFlagNames = [
  ['critical', 'Critical indicator'],
  ['pillarIncluded', 'Used in the pillar grade'],
  ['overallIncluded', 'Used directly in the overall grade'],
  ['findingsIncluded', 'Used when identifying support needs'],
  ['inclusionEnabled', 'Included in results'],
]
export const indicatorNoteNames = [
  ['applicability', 'When this applies'],
  ['outcomeRules', 'How to interpret the answer'],
  ['findings', 'Findings'],
  ['responsibility', 'Responsibility'],
  ['requiredFrequency', 'Required frequency'],
  ['formula', 'Formula'],
]
const methodNames = {
  direct: 'Direct response mapping',
  multi: 'Multiple-selection assessment',
  value: 'Value-based assessment',
}
const dateOperators = { ge: 'On or after', le: 'On or before', gt: 'After', lt: 'Before' }
const joinNames = { all: 'All of these', any: 'Any of these' }

function rowText(row, inputs, text) {
  const input = inputs.find((i) => i.key === row.input)
  const name = input?.name || row.input
  const op = (input?.type === 'date' && dateOperators[row.op]) || operators[row.op] || row.op
  const values = (row.values || []).map((v) => {
    const option = input?.options?.find((o) => o.id === v)
    return option ? text(option.label) : input?.type === 'date' ? formatDate(v) : String(v)
  })
  if (['na', 'applicable'].includes(row.op)) return name + ' · ' + op
  if (row.op === 'between') return name + ' · Between ' + (values[0] ?? '') + ' and ' + (values[1] ?? '') + ' (inclusive)'
  if (row.op === 'countRange')
    return name + ' · Between ' + row.count + ' and ' + (row.upper ?? '') + ' qualifying options: ' + values.join(', ')
  if (['count', 'exact', 'atMost'].includes(row.op))
    return name + ' · ' + op.replace('N', row.count) + ': ' + values.join(', ')
  if (['choice', 'multi'].includes(input?.type)) return name + ' · ' + op + ': ' + values.join(', ')
  return name + ' · ' + op + ' ' + values.join(', ')
}

// A readable account of an indicator's assessment rule, in the admin's terms.
export function ruleSummary(owner, settings, catalog, text) {
  const rule = settings?.assessmentRule
  if (!rule) return null
  const evidence = configuredEvidenceInputs(owner, settings, catalog)
  const inputs = conditionInputs(rule, evidence)
  const primary = evidence.find((i) => i.key === rule.primary)
  const summary = {
    method: rule.measure?.kind ? measureNames[rule.measure.kind] || rule.measure.kind : methodNames[rule.method] || rule.method,
    primary: primary?.name || rule.primary || '',
    evidence: [...new Set(evidence.map((i) => i.name))],
    mapping: [],
    groups: [],
    notes: [],
    findings: [],
  }
  if (rule.method === 'direct')
    summary.mapping = (primary?.options || []).map((o) => ({
      option: text(o.label),
      outcome: outcomes[rule.mapping?.find((m) => m.option === o.id)?.outcome] || 'Not set',
    }))
  const names = rule.method === 'direct'
    ? ['applies', 'conflict', 'gate']
    : ['full', 'partial', 'fail', 'applies', 'conflict', 'gate']
  for (const name of names) {
    const group = rule.groups?.[name]
    if (!group?.rows?.length) continue
    summary.groups.push({
      name: ruleSections[name],
      join: group.rows.length > 1
        ? group.join === 'minimum' ? 'At least ' + (group.min ?? 1) + ' of these' : joinNames[group.join] || joinNames.all
        : '',
      rows: group.rows.map((r) => rowText(r, inputs, text)),
    })
  }
  if (rule.method !== 'direct') {
    if (!rule.groups?.fail) summary.notes.push('Not fulfilled when no higher outcome matches known evidence.')
    summary.notes.push(rule.resolution === 'unique'
      ? 'If outcome conditions overlap, a configuration error is flagged.'
      : 'If outcome conditions overlap, the first match is used: Fulfilled, then Partially fulfilled, then Not fulfilled.')
  }
  if (rule.groups?.gate) summary.notes.push('If the additional conditions fail: ' + (outcomes[rule.gateFailure] || outcomes.NF) + '.')
  const conditionNames = new Map(
    Object.entries(rule.groups || {}).flatMap(([name, g]) =>
      (g?.rows || []).map((r, i) => [r.key, ruleSections[name] + ' · condition ' + (i + 1)]),
    ),
  )
  summary.findings = (rule.findings || [])
    .filter((f) => f && (f.text || f.action || f.owner))
    .map((f) => ({
      trigger: f.condition
        ? (conditionNames.get(f.condition) || 'A condition') + (f.matched === false ? ' is not satisfied' : ' is satisfied')
        : outcomes[f.outcome] || f.outcome || '',
      text: f.text || '',
      action: f.action || '',
      owner: f.owner || '',
    }))
  return summary
}

export function documentFileName(meta) {
  const parts = [
    meta.framework?.name || 'Questionnaire',
    meta.version?.status === 'DRAFT' ? meta.version.name || 'Working draft' : 'v' + (meta.version?.number ?? ''),
    meta.cycle?.name,
    meta.category?.name,
    meta.language && meta.language !== 'en' ? meta.language : '',
  ]
  return parts.filter(Boolean).join(' ').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
}
