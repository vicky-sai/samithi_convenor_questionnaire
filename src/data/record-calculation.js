import { fields, matches, number, options, selected } from '../framework.js'

export const aggregateLabels = {
  count: 'Count records',
  sum: 'Sum a field',
  average: 'Average a field',
  percentage: 'Percentage of matching submitted records',
  rosterPercentage: 'Percentage of required positions or entries matching',
}
// Use the question definition from the assessment's own category and version.
function requiredKeys(question) {
  const field = fields(question).find((f) => f.id === question.fixedRowsBy)
  if (!field || field.categoryEnabled === false) return []
  const configured = (question.initialRows || []).map((row) => row[field.id])
  if (
    configured.some((key) => typeof key !== 'string' || !key) ||
    new Set(configured).size !== configured.length
  )
    return []
  if (field.type !== 'choice') return configured
  const allowed = new Set(
    options(field)
      .filter((o) => o.categoryEnabled !== false)
      .map((o) => o.id),
  )
  return configured.filter((key) => allowed.has(key))
}
export function hasRequiredRoster(question) {
  return Boolean(question?.fixedRowsBy && requiredKeys(question).length)
}
export function recordsQuestions(catalog) {
  return catalog.questions.filter(
    (q) =>
      q.active !== false &&
      q.categoryEnabled !== false &&
      catalog.sections.some(
        (s) =>
          s.id === q.section &&
          s.active !== false &&
          s.categoryEnabled !== false,
      ) &&
      (q.type === 'records' || (q.type === 'group' && q.allowAddRecords)),
  )
}
export function calculationError(spec, catalog) {
  if (
    !spec ||
    ['question', 'field', 'filter', 'option'].some(
      (k) => typeof spec[k] !== 'string',
    )
  )
    return 'Check the record calculation fields.'
  const q = recordsQuestions(catalog).find((q) => q.id === spec.question)
  if (!q || !Object.hasOwn(aggregateLabels, spec.operation))
    return 'Choose an available repeatable question and a calculation.'
  if (
    ['sum', 'average'].includes(spec.operation) &&
    !fields(q).some(
      (f) => f.id === spec.field && ['number', 'decimal'].includes(f.type),
    )
  )
    return 'Choose an available numeric field.'
  if (spec.operation === 'rosterPercentage' && !hasRequiredRoster(q))
    return 'Choose a question with a configured list of required entries.'
  if (
    spec.filter ||
    ['percentage', 'rosterPercentage'].includes(spec.operation)
  ) {
    const field = fields(q).find(
      (f) => f.id === spec.filter && ['choice', 'multi'].includes(f.type),
    )
    if (!field || !options(field).some((o) => o.id === spec.option))
      return 'Choose an available filter field and option.'
  }
  return ''
}
export function calculateRecords(spec, question, record) {
  if (
    !question ||
    record.skipped?.includes(question.id) ||
    !matches(question.when, record.answers, record.source)
  )
    return undefined
  let rows = record.answers[question.id]
  if (!Array.isArray(rows)) return undefined
  if (spec.operation === 'rosterPercentage') {
    const roster = new Map(requiredKeys(question).map((key) => [key, null]))
    if (!roster.size) return undefined
    for (const row of rows) {
      const key = selected(row?.[question.fixedRowsBy])
      if (!roster.has(key)) continue
      if (roster.get(key)) return undefined
      roster.set(key, row)
    }
    rows = [...roster.values()]
  }
  const filterField = fields(question).find((f) => f.id === spec.filter)
  const valueField = fields(question).find((f) => f.id === spec.field)
  const included = []
  for (const row of rows) {
    if (
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row) ||
      row.conflict ||
      row.unknown ||
      row.notApplicable
    )
      return undefined
    if (spec.filter) {
      if (filterField && !matches(filterField.when, row, record.source))
        return undefined
      const raw = row[spec.filter]
      if (raw?.unknown || raw?.conflict || raw?.notApplicable) return undefined
      const value = selected(raw)
      if (filterField) {
        const ids = filterField.type === 'multi' ? value : [value]
        if (
          !Array.isArray(ids) ||
          ids.some((id) => !options(filterField).some((o) => o.id === id))
        )
          return undefined
      }
      if (
        value == null ||
        value === '' ||
        (Array.isArray(value) && !value.length) ||
        (typeof value === 'object' && !Array.isArray(value))
      )
        return undefined
      if (
        !(Array.isArray(value)
          ? value.includes(spec.option)
          : value === spec.option)
      )
        continue
    }
    included.push(row)
  }
  if (spec.operation === 'count') return included.length
  if (['percentage', 'rosterPercentage'].includes(spec.operation))
    return rows.length ? (included.length * 100) / rows.length : undefined
  if (
    included.some(
      (row) =>
        (valueField && !matches(valueField.when, row, record.source)) ||
        !number(row[spec.field]),
    )
  )
    return undefined
  const sum = included.reduce((s, row) => s + Number(row[spec.field]), 0)
  return spec.operation === 'sum'
    ? sum
    : included.length
      ? sum / included.length
      : undefined
}
