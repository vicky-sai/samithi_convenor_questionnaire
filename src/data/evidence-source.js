import { fields } from '../framework.js'

// Confirmed is also the stored default for links awaiting a grouped field or a record calculation.
export const sourceNames = {
  confirmed: 'Confirmed response',
  original: 'Original source',
  manual: 'Manual response',
  derived: 'Calculated field',
}

export function evidenceFields(question) {
  if (question.type !== 'group' || question.allowAddRecords) return []
  return fields(question).filter(
    (field) => !['group', 'records'].includes(field.type),
  )
}

export function responseSources(question, fieldId, catalog) {
  const field = fieldId
    ? evidenceFields(question).find((f) => f.id === fieldId)
    : question
  const sources = ['confirmed']
  if (
    !field ||
    field.active === false ||
    ['group', 'records'].includes(field.type) ||
    question.type === 'records' ||
    question.allowAddRecords
  )
    return sources

  // A mapped field takes precedence over the corresponding property of a mapped group.
  const mapping = field.dataPoint || field.source ? field : question
  const point =
    mapping.dataPoint &&
    catalog.dataPoints?.find((p) => p.id === mapping.dataPoint)
  const mapped =
    mapping.sourceMode !== 'manual' &&
    (mapping.dataPoint
      ? Boolean(point?.path && point.active !== false && !point.calculation)
      : Boolean(mapping.source) && !mapping.sourceUnavailable)
  if (mapped) sources.push('original')
  if (field.totalOf?.length) sources.push('derived')
  else if (
    !field.readOnly &&
    !question.readOnly &&
    ![field, question].some((f) =>
      ['readOnly', 'backend'].includes(f.sourceMode),
    ) &&
    // Sai Connect data-point bindings are read-only at submission. For editable
    // legacy prefills, edit provenance exists at question level only.
    !(mapping.dataPoint && mapping.sourceMode !== 'manual') &&
    !(fieldId && mapped)
  )
    sources.push('manual')
  return sources
}

export function responseSourceError(question, link, catalog) {
  if (
    !question ||
    link?.active === false ||
    !link?.source ||
    link.source === 'confirmed'
  )
    return ''
  if (responseSources(question, link.field, catalog).includes(link.source))
    return ''
  const reason = {
    original: 'Original source requires an active Sai Connect mapping.',
    derived: 'Calculated field requires a configured total.',
    manual: 'Manual response requires an editable answer with identifiable manual input.',
  }[link.source]
  return (
    [question.id, link.field].filter(Boolean).join(' / ') +
    ' · ' +
    (sourceNames[link.source] || 'This evidence source') +
    ' is unavailable for this response. ' +
    (reason ? reason + ' ' : '') + 'Choose a compatible source in Response evidence settings.'
  )
}
