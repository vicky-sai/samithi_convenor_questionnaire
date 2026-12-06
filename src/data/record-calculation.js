import { fields, matches, number, options, selected } from '../framework.js'

export const aggregateLabels = {
  count: 'Count records',
  sum: 'Sum a field',
  average: 'Average a field',
  percentage: 'Percentage of matching records',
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
  if (spec.filter || spec.operation === 'percentage') {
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
  const rows = record.answers[question.id]
  if (!Array.isArray(rows)) return undefined
  const included = []
  for (const row of rows) {
    if (!row || typeof row !== 'object' || row.unknown || row.notApplicable)
      return undefined
    if (spec.filter) {
      const value = selected(row[spec.filter])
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
  if (spec.operation === 'percentage')
    return rows.length ? (included.length * 100) / rows.length : undefined
  if (included.some((row) => !number(row[spec.field]))) return undefined
  const sum = included.reduce((s, row) => s + Number(row[spec.field]), 0)
  return spec.operation === 'sum'
    ? sum
    : included.length
      ? sum / included.length
      : undefined
}
