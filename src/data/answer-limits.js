// Limits that read an earlier question: the codes are described with limitReference
// in framework.js. These helpers list, name and check them for the editor, the form
// and the server.
import { fields, limitReference, singleGroup, totalAvailable } from '../framework.js'
import { displayCode } from './definition-codes.js'

const numeric = (item) => ['number', 'decimal'].includes(item?.type)

// Every limit code in a question and in its fields, at any depth.
export function limitCodes(item) {
  return [item?.maxField, ...(item?.maxFields || []),
    ...(Array.isArray(item?.fields) ? item.fields.flatMap(limitCodes) : [])].filter(Boolean)
}

// The questions whose answers a question's limits read, at any depth. Plain codes on
// the question itself name earlier questions; codes on its fields name sibling fields.
export function limitQuestions(item) {
  const own = [item?.maxField, ...(item?.maxFields || [])].filter(Boolean)
  return new Set([
    ...own.map((id) => limitReference(id)?.question ?? id),
    ...limitCodes(item).map((id) => limitReference(id)?.question).filter(Boolean),
  ])
}

// Parts of earlier questions that can limit an answer of `type`. Repeatable records
// have one value per row, so neither they nor their fields are offered. A whole
// question is named by its code at the top level and by Q/#answer inside a group.
export function earlierLimits(type, earlier, nested) {
  const fits = (item) => type === 'date' ? item.type === 'date' : numeric(item)
  const choices = []
  for (const q of earlier || []) {
    if (fits(q)) choices.push({ id: nested ? q.id + '/#answer' : q.id, question: q })
    if (!singleGroup(q)) continue
    for (const f of fields(q))
      if (fits(f)) choices.push({ id: q.id + '/' + f.id, question: q, field: f })
    if (type !== 'date' && q.totalLabel && totalAvailable(q))
      choices.push({ id: q.id + '/#total', question: q, total: true })
  }
  return choices
}

// A readable name for a limit. `own` lists the definitions in the limit's own scope,
// `questions` the form's questions and `text` turns a label into the reader's language.
export function limitName(id, own, questions, text) {
  const ref = limitReference(id)
  if (!ref) return ''
  if (!ref.question) return text(own?.find((f) => f.id === ref.id)?.label) || ref.id
  const q = questions?.find((p) => p.id === ref.question)
  if (!q) return id
  if (ref.part === '#answer') return text(q.label) || displayCode(q)
  const part = ref.part === '#total'
    ? text(q.totalLabel) || text('Total')
    : text(q.fields?.find((f) => f.id === ref.part)?.label) || ref.part
  return displayCode(q) + ' · ' + part
}

// Why a limit on `item` cannot read part of an earlier question, or '' when it can.
// `earlier` lists the questions before the one that holds `item`; `owner` names
// `item` in messages, such as "Q · field" for a field of a group.
export function earlierLimitError(item, id, earlier, owner = item.id) {
  const ref = limitReference(id)
  const q = (earlier || []).find((p) => p.id === ref?.question)
  if (!ref?.question || !ref.part)
    return 'Choose a compatible limiting response for ' + owner + '.'
  if (!q)
    return owner + ' can be limited only by an earlier question. Move ' + ref.question +
      ' before it, or choose another limit.'
  const name = displayCode(q)
  const fits = (part) => item.type === 'date' ? part?.type === 'date'
    : numeric(item) && numeric(part)
  if (ref.part === '#answer')
    return fits(q) ? ''
      : 'Choose a compatible limiting response for ' + owner + '. ' + name + ' does not give a single ' +
        (item.type === 'date' ? 'date.' : 'number.')
  if (!singleGroup(q))
    return owner + ' cannot be limited by ' + name + '. Use a single-record group, not a list of records.'
  if (ref.part === '#total')
    return numeric(item) && q.totalLabel && totalAvailable(q) ? ''
      : owner + ' is limited by the total of ' + name + '. Show that total, or choose another limit.'
  const part = (q.fields || []).find((f) => f.id === ref.part)
  if (!part)
    return owner + ' is limited by ' + name + ' · ' + ref.part + ', which is not one of its fields. Choose another limit.'
  return fits(part) ? ''
    : 'Choose a compatible limiting response for ' + owner + '. ' + name + ' · ' + part.id + ' is not a ' +
      (item.type === 'date' ? 'date.' : 'number.')
}
