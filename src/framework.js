import { levelOf } from './data/admin-levels.js'

export const unitProfileFields = ['state', 'district', 'samithi']
// A district, state or national questionnaire confirms only the details it has:
// a state has no district or state above it. Pass the form's unit to allow that.
export const unitProfileConfirmed = (confirmations, unit) =>
  unitProfileFields.every(field => confirmations?.[field] === true ||
    (unit != null && levelOf(unit.category) !== 'unit' && !unit[field]))

import { selectionInstruction } from './data/selection-instruction.js'

export function label(value, lang = 'en', dictionary = {}) {
  const english = typeof value === 'string' ? value : value?.en || ''
  const explicit = value?.[lang]
  if (typeof explicit === 'string' && explicit.trim()) return explicit
  return Object.hasOwn(dictionary, english) ? dictionary[english] : english
}
// The English wording behind a translated label, for a convenor who wants to check it.
// Empty when the label already shows English, as while its translation is pending.
export function englishOriginal(value, lang = 'en', dictionary = {}) {
  if (lang === 'en') return ''
  const english = (typeof value === 'string' ? value : value?.en || '').trim()
  return english && String(label(value, lang, dictionary)).trim() !== english ? english : ''
}
export function sectionTitle(section, lang = 'en', dictionary) {
  const name = label(section?.label, lang, dictionary)
  return section?.kind === 'pillar' && section.pillarNumber
    ? 'P' + section.pillarNumber + ': ' + name
    : name
}
export const present = (value) =>
  value !== undefined && value !== null && value !== ''
export const selected = (value) => value?.selection ?? value
export const options = (q) =>
  (q.options || []).filter((o) => o.active !== false)
export const choiceLayout = (q) =>
  q.choiceDisplay || (options(q).length > 8 ? 'dropdown' : 'radio')
export const fields = (q) =>
  (q.fields || []).filter(
    (f) => f.active !== false && f.sourceMode !== 'backend',
  )
// A card keeps its place in the configured order even when earlier conditional fields disappear.
export function fieldPage(ordered, applicable, selectedId) {
  const start = ordered.findIndex(field => field.id === selectedId)
  const next = ordered.slice(Math.max(0, start)).find(field => applicable.includes(field))
  return next ? applicable.indexOf(next) : Math.max(0, applicable.length - 1)
}
export const number = (v) =>
  (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) &&
  Number.isFinite(Number(v))
// Projected list columns are stored by exact path so returning a column never
// requires exposing the other properties of a row.
export function sourcePathKeys(path) {
  return path.includes('[]') ? [path] : path.split('.')
}

export function pathValue(object, path) {
  if (!path || object == null) return undefined
  if (Object.hasOwn(object, path)) return object[path]
  const keys = path.split('.')
  function read(value, index) {
    if (index === keys.length) return value
    if (value == null || typeof value !== 'object') return undefined
    const segment = keys[index]
    if (segment.endsWith('[]')) {
      const key = segment.slice(0, -2)
      if (!Object.hasOwn(value, key) || !Array.isArray(value[key]))
        return undefined
      const rows = value[key]
      const values = rows
        .map((row) => read(row, index + 1))
        .filter((v) => v !== undefined)
      return rows.length && !values.length ? undefined : values.flat()
    }
    return Object.hasOwn(value, segment)
      ? read(value[segment], index + 1)
      : undefined
  }
  return read(object, 0)
}
// A column of a Sai Connect list is read by its own name within each row. Rows
// that were already projected, and preview samples, are keyed by field id. A field
// the convenor answers (see bindSources) reads nothing.
function rowSourceValue(f, row) {
  if (f.ownAnswer) return undefined
  const value =
    f.rowSource && row && typeof row === 'object'
      ? pathValue(row, f.rowSource)
      : undefined
  return value === undefined ? row?.[f.id] : value
}
// Only fields declared in this answer may leave the server as respondent data.
export function projectSourceValue(q, value) {
  if (value == null) return undefined
  if (q.type === 'group' || q.type === 'records') {
    const row = (v) =>
      Object.fromEntries(
        fields(q).flatMap((f) => {
          const child = projectSourceValue(f, rowSourceValue(f, v))
          return child === undefined ? [] : [[f.id, child]]
        }),
      )
    if (q.type === 'records' || (q.allowAddRecords && Array.isArray(value)))
      return Array.isArray(value)
        ? value
            .filter((v) => v && typeof v === 'object' && !Array.isArray(v))
            .map(row)
        : undefined
    return typeof value === 'object' && !Array.isArray(value)
      ? row(value)
      : undefined
  }
  if (q.type === 'text' && (q.source || q.rowSource)?.includes('[]') && Array.isArray(value)) {
    const values = value.filter((v) =>
      ['string', 'number', 'boolean'].includes(typeof v),
    )
    return values.length ? values.join(', ') : undefined
  }
  if (q.type === 'multi')
    return Array.isArray(value)
      ? value
          .filter((v) => ['string', 'number', 'boolean'].includes(typeof v))
          .map(String)
      : undefined
  if (
    typeof value !== 'string' &&
    typeof value !== 'number' &&
    typeof value !== 'boolean'
  )
    return undefined
  if (q.type === 'number' || q.type === 'decimal') {
    if (typeof value === 'boolean' || String(value).trim() === '')
      return undefined
    const n = Number(value)
    return Number.isFinite(n) && (q.type === 'decimal' || Number.isInteger(n))
      ? n
      : undefined
  }
  return String(value)
}
export function sourceValue(q, source) {
  if (
    ['stale', 'failed', 'unavailable'].includes(
      source?.availability?.[q.source],
    )
  )
    return undefined
  const raw = pathValue(source?.data, q.source)
  const v =
    source?.provider === 'Sai Connect' ? projectSourceValue(q, raw) : raw
  if (v == null) return v
  // Imported defaults must respect the same option status as a manual selection.
  const disabled = new Set(
    (q.options || []).filter((o) => o.active === false).map((o) => o.id),
  )
  if (!q.optionMap && !disabled.size) return v
  const map = (v) =>
    q.optionMap && Object.hasOwn(q.optionMap, v) ? q.optionMap[v] : v
  if (Array.isArray(v)) return v.map(map).filter((id) => !disabled.has(id))
  const id = map(v)
  return disabled.has(id) ? undefined : id
}
export function matches(w, values, source) {
  if (!w) return true
  if (
    w.id?.startsWith('source.') &&
    source?.checks &&
    Object.hasOwn(source.checks, JSON.stringify(w))
  )
    return source.checks[JSON.stringify(w)]
  if (w.all) return w.all.every((c) => matches(c, values, source))
  if (w.any) return w.any.some((c) => matches(c, values, source))
  const value = selected(
    w.id?.startsWith('source.')
      ? pathValue(source?.data, w.id.slice(7))
      : values[w.id],
  )
  return (Array.isArray(value) ? value : [value]).some(
    (v) => present(v) && w.values?.includes(String(v)),
  )
}
export function visible(catalog, answers, source) {
  return catalog.sections
    .filter((s) => s.active !== false)
    .flatMap((s) =>
      catalog.questions.filter(
        (q) =>
          q.section === s.id &&
          q.active !== false &&
          q.sourceMode !== 'backend' &&
          matches(q.when, answers, source),
      ),
    )
}
// In a list supplied by Sai Connect, the rows, the fields linked to its columns
// and any other value it gives are read-only. The convenor answers the rest.
const suppliedIn = (q, row) =>
  new Set(
    fields(q)
      .filter((f) => f.rowSource || hasAnswer(row?.[f.id]))
      .map((f) => f.id),
  )
export function suppliedFields(q, source, index) {
  return q.sourceRows
    ? suppliedIn(q, sourceValue(q, source)?.[index])
    : new Set()
}
export function sourceLocked(q, source) {
  if (q.totalOf?.length) return true
  // With no rows from Sai Connect, or nothing left to answer, the list is read-only.
  if (q.sourceRows) {
    const rows = sourceValue(q, source)
    return (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.every((row) => {
        const supplied = suppliedIn(q, row)
        return fields(q).every(
          (f) => supplied.has(f.id) || !matches(f.when, row, source),
        )
      })
    )
  }
  if (q.sourceMode === 'manual' || (!q.source && !q.dataPoint && !q.sourceUnavailable))
    return false
  if (q.sourceMode === 'readOnly' && q.fallback === 'unavailable') return true
  if (q.sourceUnavailable)
    return (
      q.fallback === 'unavailable' || (q.readOnly && q.fallback !== 'manual')
    )
  if (
    q.readOnly &&
    !q.sourceMode &&
    !(q.fallback === 'manual' && !present(sourceValue(q, source)))
  )
    return true
  if (q.sourceMode === 'readOnly' && present(sourceValue(q, source)))
    return true
  return Boolean(
    q.source &&
    q.sourceMode !== 'manual' &&
    (q.fallback === 'unavailable' || (q.readOnly && !q.fallback)) &&
    !present(sourceValue(q, source)),
  )
}
// A group's total adds its fields, so it can be offered when every field is a number.
export function totalAvailable(q) {
  const parts = fields(q)
  return parts.length > 0 && parts.every((f) => ['number', 'decimal'].includes(f.type))
}
// A value in a row by code. A code with slashes, such as gents-senior/gents-senior-actual,
// reads a field of a single-record group in that row, at any depth. Each leading ../ reads
// the row around it instead: `outer` lists those rows, the nearest first, so a total in an
// inner group can add counts of the groups beside it (../gents-senior/gents-senior-actual).
// Codes never contain a slash or start with a dot, so a plain code reads the row's own
// field as before.
function valueAt(values, id, outer = []) {
  let code = String(id), up = 0
  while (code.startsWith('../')) {
    code = code.slice(3)
    up++
  }
  let value = up ? outer[up - 1] : values
  for (const step of code.split('/')) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
    value = value[step]
  }
  return value
}
export function total(values, ids, outer = []) {
  const parts = Array.isArray(ids) ? ids.map((id) => valueAt(values, id, outer)) : []
  return parts.length && parts.every((value) => number(value))
    ? parts.reduce((s, value) => s + Number(value), 0)
    : null
}
// A limit names a response in its own scope by code: an earlier question, or another
// field of the same group. A code with a slash names part of an earlier question:
// Q/#answer (its whole answer), Q/<field> (a field of a single-record group) or
// Q/#total (that group's total). A field or total inside an inner single-record group
// adds the inner groups' codes, as in PR-03/gents-youth/gents-youth-actual. Codes never
// contain a slash, so the forms cannot clash; limitPath gives the steps after the question.
export function limitReference(id) {
  if (typeof id !== 'string' || !id) return null
  const at = id.indexOf('/')
  return at < 0 ? { id } : { question: id.slice(0, at), part: id.slice(at + 1) }
}
export const limitPath = (ref) => (ref?.part ? ref.part.split('/') : [])
// The part of a single-record group that a limit path names: a field, reached through
// inner single-record groups, or the total of the last group. `groups` lists the inner
// groups passed through and `owner` the group holding the part. Null when the path does
// not fit, such as a step into a list of records.
export function limitPart(group, path) {
  let owner = group
  const groups = []
  for (const [i, step] of (path || []).entries()) {
    if (!singleGroup(owner)) return null
    const last = i === path.length - 1
    if (step === '#total') return last ? { owner, groups, total: true } : null
    const field = fields(owner).find((f) => f.id === step)
    if (!field) return null
    if (last) return { owner, groups, field }
    groups.push(field)
    owner = field
  }
  return null
}
export const singleGroup = (q) => q?.type === 'group' && q.allowAddRecords !== true
// `context` holds the form's answers and question definitions. Answers to hidden
// questions are removed from a form, so hidden, unanswered and "I don't know"
// responses give no value and set no limit.
export function limitValue(id, siblings, context) {
  const ref = limitReference(id)
  if (!ref) return undefined
  if (!ref.question) return siblings?.[ref.id]
  const answer = context?.answers?.[ref.question]
  if (ref.part === '#answer') return answer
  const group = context?.questions?.find((q) => q.id === ref.question)
  if (!singleGroup(group) || !answer || typeof answer !== 'object' || Array.isArray(answer))
    return undefined
  const part = limitPart(group, limitPath(ref))
  if (!part) return undefined
  // The answers of the group holding the part, through any inner groups.
  let row = answer
  for (const inner of part.groups) {
    row = row[inner.id]
    if (!row || typeof row !== 'object' || Array.isArray(row)) return undefined
  }
  if (part.total)
    return totalAvailable(part.owner) ? total(row, fields(part.owner).map((f) => f.id)) ?? undefined : undefined
  return row[part.field.id]
}
// Whether a record is one of the listed records of a list with fixed rows: the first record
// holding a listed value. A record added later with the same value is not, so it stays
// editable and removable, and the duplicate can be corrected.
export function listedRecord(q, records, index) {
  const key = q?.fixedRowsBy
  if (!key || !Array.isArray(records)) return false
  const value = records[index]?.[key]
  return Boolean(q.initialRows?.some((r) => r[key] === value)) &&
    records.findIndex((r) => r?.[key] === value) === index
}
// Fixed lists expose their supplied rows, with enough empty slots to enter the minimum.
export function startingRecords(q, source) {
  const original = q.sourceMode !== 'manual' && q.sourceMode !== 'parallel' && sourceValue(q, source)
  const rows = Array.isArray(original) ? original : q.initialRows || []
  if (q.allowAddRecords !== false) return rows
  const minimum = Math.min(500, Math.max(1, q.minRows || 0))
  return rows.length >= minimum ? rows : [...rows, ...Array.from({ length: minimum - rows.length }, () => ({}))]
}

// Materialize only current, visible fields. Calculations and immutable source values
// are reconstructed on the server for every write regardless of client contents.
// `siblings` is the row holding q and `outer` the rows around that one, the nearest first.
export function materialize(q, raw, source, siblings = {}, outer = []) {
  const original = sourceValue(q, source)
  if (q.totalOf?.length) return total(siblings, q.totalOf, outer)
  if (sourceLocked(q, source)) return original ?? null
  if (q.type === 'records' && q.allowAddRecords === false && raw == null)
    raw = startingRecords(q, source)
  if (
    raw === undefined &&
    q.sourceMode !== 'manual' &&
    q.sourceMode !== 'parallel'
  )
    raw = original
  if (raw?.unknown && q.unknown) return { unknown: true }
  if (raw?.notApplicable && q.applicable) return { notApplicable: true }
  if (q.type === 'group') {
    if (Array.isArray(raw))
      return q.allowAddRecords ? raw.map((row) => rowValues(q, row, source)) : raw
    return rowValues(q, raw, source, [siblings, ...outer])
  }
  if (q.type === 'records') {
    // Rows supplied by Sai Connect keep their order and their supplied values.
    if (q.sourceRows && Array.isArray(original)) {
      const given = Array.isArray(raw) ? raw : []
      return original.map((row, i) => {
        const own = given[i] && typeof given[i] === 'object' && !Array.isArray(given[i])
          ? given[i] : {}
        const supplied = suppliedIn(q, row)
        return rowValues(q, {
          ...own,
          ...Object.fromEntries([...supplied].map((id) => [id, row[id]])),
        }, source)
      })
    }
    const rows = raw ?? q.initialRows
    if (!Array.isArray(rows)) return raw
    return rows.map((r) => rowValues(q, r, source))
  }
  return raw
}
function rowValues(q, row, source, outer = []) {
  const values = {}
  for (const f of fields(q)) {
    if (!matches(f.when, values, source)) continue
    const v = materialize(f, row?.[f.id], source, values, outer)
    if (v !== undefined) values[f.id] = v
  }
  return values
}
// Computed blanks and empty nested groups do not count as answers. Zero does.
export function hasAnswer(value) {
  if (!present(value)) return false
  return typeof value === 'object' ? Object.values(value).some(hasAnswer) : true
}

export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}
// The first field of one row that still needs an answer or is invalid.
function rowIssue(q, row, source, complete, given, context) {
  for (const f of fields(q)) {
    if (!matches(f.when, row, source)) continue
    if (given?.has(f.id)) continue
    const error = issue(f, row[f.id], source, row, complete, context)
    if (error) return label(f.label) + ' — ' + error
  }
  return ''
}
// One record of a list, checked as the whole list checks it.
export function recordIssue(q, row, index, source, complete = true, context) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return 'Enter the record details.'
  return rowIssue(q, row, source, complete, suppliedFields(q, source, index), context)
}
// `context` ({answers, questions}) lets limits read earlier questions; see limitValue.
export function issue(q, value, source, siblings = {}, complete = true, context) {
  if (sourceLocked(q, source)) return ''
  if ((value?.unknown && !q.unknown) || (value?.notApplicable && !q.applicable))
    return 'Choose an available response.'
  if ((value?.unknown && q.unknown) || (value?.notApplicable && q.applicable))
    return ''
  if (!present(value))
    return complete && q.required ? 'Please enter a response.' : ''
  if (q.type === 'records' || q.type === 'group') {
    if (q.type === 'group' && q.allowAddRecords && Array.isArray(value)) {
      if (!value.length || value.length > 500) return 'Choose a valid set of records.'
      for (const [i, row] of value.entries()) {
        const error = issue({ ...q, allowAddRecords: false }, row, source, siblings, complete, context)
        if (error) return 'Record ' + (i + 1) + ' · ' + error
      }
      return ''
    }
    if (
      q.type === 'group' &&
      (typeof value !== 'object' || Array.isArray(value))
    )
      return 'Enter the record details.'
    if (q.type === 'group' && !hasAnswer(value)) {
      const canAnswer = fields(q).some(
        (f) => matches(f.when, value, source) && !sourceLocked(f, source),
      )
      return complete && q.required && canAnswer
        ? 'Please enter a response.'
        : ''
    }
    if (q.type === 'records' && (!Array.isArray(value) || value.length > 500))
      return 'Choose a valid set of records.'
    const rows = q.type === 'records' ? value : [value]
    if (q.type === 'records' && q.allowAddRecords === false &&
        rows.length !== startingRecords(q, source).length)
      return 'Keep the configured number of records.'
    if (!q.required && !rows.length) return ''
    if (complete && rows.length < (q.minRows || 0))
      return 'Some required records are missing.'
    if (
      q.fixedRowsBy &&
      !(q.initialRows || []).every((r) =>
        rows.some((v) => v?.[q.fixedRowsBy] === r[q.fixedRowsBy]),
      )
    )
      return 'Keep each listed record.'
    if (q.type === 'records' && q.allowAddRecords === false && !hasAnswer(rows)) {
      if (!q.required || !complete) return ''
      return 'Please enter a response.'
    }
    const seen = new Set()
    // Values supplied by Sai Connect are kept as given, even when they are not a listed option.
    const supplied = q.type === 'records' && q.sourceRows ? sourceValue(q, source) : null
    for (const [i, row] of rows.entries()) {
      if (!row || typeof row !== 'object' || Array.isArray(row))
        return 'Enter the record details.'
      if (q.uniqueBy?.every((k) => present(row[k]))) {
        const key = JSON.stringify(q.uniqueBy.map((k) => selected(row[k])))
        if (seen.has(key)) return 'Each listed entry must be unique.'
        seen.add(key)
      }
      const error = rowIssue(q, row, source, complete, supplied ? suppliedIn(q, supplied[i]) : null, context)
      if (error) return (q.type === 'records' ? 'Record ' + (i + 1) + ' · ' : '') + error
    }
    return ''
  }
  if (q.type === 'number' || q.type === 'decimal') {
    if (
      !number(value) ||
      (q.type === 'number' && !Number.isSafeInteger(Number(value)))
    )
      return (
        'Enter a valid ' + (q.type === 'number' ? 'whole number.' : 'number.')
      )
    const n = Number(value)
    if (n < (q.min ?? 0) || n > (q.max ?? Infinity))
      return 'Enter a value within the allowed range.'
    for (const id of [...(q.maxFields || []), q.maxField].filter(Boolean)) {
      const limit = limitValue(id, siblings, context)
      if (number(limit) && n > Number(limit))
        return 'This count exceeds its corresponding total.'
    }
    return ''
  }
  if (q.type === 'choice' || q.type === 'multi') {
    const v = selected(value),
      ids = q.type === 'multi' ? v : [v]
    if (
      !Array.isArray(ids) ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !options(q).some((o) => o.id === id))
    )
      return 'Choose an available option.'
    const chosen = options(q).filter((o) => ids.includes(o.id)),
      exclusive = chosen.some((o) => o.exclusive)
    if (exclusive && ids.length > 1)
      return 'Choose the exclusive option on its own.'
    if (q.type === 'multi' && !ids.length && !q.required) return ''
    if (complete && q.required && !ids.length) return 'Please enter a response.'
    if (
      (complete && !exclusive && ids.length < (q.min ?? 0)) ||
      ids.length > (q.max ?? Infinity)
    )
      return q.type === 'multi'
        ? selectionInstruction(q)
        : 'Check the number of selections.'
    if (
      chosen.some((o) => o.detail) &&
      (complete || present(value?.detail)) &&
      (typeof value?.detail !== 'string' ||
        !value.detail.trim() ||
        value.detail.length > 4000)
    )
      return 'Add the requested detail.'
    return ''
  }
  if (
    typeof value !== 'string' ||
    value.length > 6000 ||
    (complete && q.required && !value.trim())
  )
    return 'Enter a valid response.'
  if (q.type === 'date' && !validDate(value))
    return 'Choose a valid date.'
  if (q.type === 'date') {
    if ((q.minDate && value < q.minDate) || (q.maxDate && value > q.maxDate))
      return 'Choose a date within the allowed range.'
    if ([q.maxField, ...(q.maxFields || [])].some(id => {
      const limit = limitValue(id, siblings, context)
      return validDate(limit) && value > limit
    }))
      return 'This date exceeds its corresponding limit.'
  }
  return ''
}
export function progress(catalog, answers, source) {
  const items = visible(catalog, answers, source)
  const context = { answers, questions: catalog.questions }
  const done = items.filter((q) => !issue(q, answers[q.id], source, answers, true, context))
  return {
    items,
    done,
    percent: items.length ? Math.round((100 * done.length) / items.length) : 0,
  }
}

// The editor may keep blank row slots on screen. A saved clear uses only the configured roster.
export function clearedValue(q, source, previous) {
  if (sourceLocked(q, source)) return materialize(q, undefined, source)
  if (!['group','records'].includes(q.type)) return null
  const roster = q.type === 'records' ? startingRecords(q,source) : []
  function emptyRow(row) {
    const listed = q.fixedRowsBy && roster.some(r => r[q.fixedRowsBy] === row?.[q.fixedRowsBy])
    return Object.fromEntries(fields(q).map(f => [
      f.id, listed && f.id === q.fixedRowsBy ? row?.[f.id] : clearedValue(f, source, row?.[f.id]),
    ]))
  }
  let rows
  if (q.type === 'records') rows = (Array.isArray(previous) ? previous : roster).map(emptyRow)
  else if (q.allowAddRecords && Array.isArray(previous)) rows = previous.map(emptyRow)
  else rows = emptyRow(previous)
  return materialize(q,rows,source)
}

// Apply queued edits in the same order in the browser and in the saved revision.
export function applyCardEdit(record, catalog, question, operation, provenance) {
  const skipped = new Set(record.skipped || [])
  record.cursor = question.id
  if (operation.action === 'skip') {
    skipped.add(question.id)
  } else {
    skipped.delete(question.id)
    if (operation.action === 'clear') {
      delete record.edits[question.id]
      record.answers[question.id] = clearedValue(question, record.source)
    } else {
      record.answers[question.id] = materialize(question, operation.value, record.source) ?? null
      record.edits[question.id] = provenance
    }
    for (const section of catalog.sections) {
      for (const item of catalog.questions.filter((q) => q.section === section.id)) {
        if (section.active === false || item.active === false || item.sourceMode === 'backend' ||
            !matches(item.when, record.answers, record.source)) {
          delete record.answers[item.id]
          delete record.edits[item.id]
          skipped.delete(item.id)
        } else if (!Object.hasOwn(record.answers, item.id)) {
          const initial = materialize(item, undefined, record.source)
          if (initial != null) record.answers[item.id] = initial
        }
      }
    }
  }
  record.skipped = [...skipped]
}

export function assessmentSummary(catalog, record) {
  const { items, done } = progress(catalog, record.answers, record.source)
  const valid = new Set(done.map((q) => q.id))
  const skipped = new Set(record.skipped || [])
  const completed = new Set()
  const filled = new Set()
  const remaining = []
  for (const q of items) {
    if (!valid.has(q.id) || (q.required && skipped.has(q.id))) remaining.push(q)
    if (!valid.has(q.id) || skipped.has(q.id)) continue
    completed.add(q.id)
    const value = record.answers[q.id]
    const confirmedEmptyList = q.type === 'records' && Array.isArray(value) && !value.length &&
      record.edits?.[q.id]
    if (hasAnswer(value) || confirmedEmptyList)
      filled.add(q.id)
  }
  return {
    items, completed, filled, remaining,
    skipped: items.filter((q) => skipped.has(q.id)),
    percent: items.length ? Math.round(100 * completed.size / items.length) : 0,
  }
}

// Admin previews read sample data exactly as a live form reads Sai Connect data.
export const sampleSource = () => ({ provider: 'Sai Connect', sample: true, data: {} })

// Values the portal adds to a Sai Connect list under its own names (server/sai-connect.js),
// with the column each comes from: a vacant office-bearer post gets status "vacant".
const derivedColumns = { officeBearers: { status: 'isVacant' } }

// Resolve the versioned data-point catalogue once, before rendering or accepting a write.
export function bindSources(catalog, source) {
  const points = new Map((catalog.dataPoints || []).map((p) => [p.id, p]))
  const linkedTo = (f) =>
    !['manual', 'backend'].includes(f.sourceMode) && points.get(f.dataPoint)
  // A list from Sai Connect keeps the rows it supplies. Each field linked to a
  // column of the same list reads that column of its row.
  function suppliedRows(list, path) {
    const prefix = path + '[].'
    const columnOf = (f) => {
      const column = linkedTo(f)
      return column && column.active !== false && column.path?.startsWith(prefix)
        ? column.path.slice(prefix.length)
        : undefined
    }
    const linkedColumns = new Set(list.fields?.map(columnOf).filter(Boolean))
    return {
      sourceRows: true,
      allowAddRecords: false,
      fixedRowsBy: undefined,
      initialRows: undefined,
      minRows: undefined,
      uniqueBy: undefined,
      fields: list.fields?.map((f) => {
        const column = columnOf(f)
        if (!column) {
          // A value the portal derives from a column the list already shows in a field
          // of its own is not filled in again: the convenor answers that field.
          const from = derivedColumns[path]?.[f.id]
          return from && linkedColumns.has(from) ? { ...f, ownAnswer: true } : f
        }
        const field = { ...f, rowSource: column }
        for (const key of ['source', 'dataPoint', 'sourceMode', 'readOnly', 'fallback'])
          delete field[key]
        return field
      }),
    }
  }
  function bind(f) {
    const p = points.get(f.dataPoint)
    const live = source?.provider === 'Sai Connect' && linkedTo(f)
    let linked = p
      ? {
          ...f,
          source: p.active === false ? undefined : p.path,
          sourceUnavailable: p.active === false,
          ...(live && {
            sourceMode: 'readOnly',
            readOnly: true,
            fallback: 'unavailable',
          }),
          ...(live && p.active !== false && f.type === 'records' &&
            suppliedRows(f, p.path)),
        }
      : f
    const supplied = pathValue(source?.data, f.optionsSource)
    if (Array.isArray(supplied) && f.options) {
      const ids = new Set(f.options.map((o) => o.id))
      linked = {
        ...linked,
        options: [
          ...f.options,
          ...supplied.filter(
            (o) =>
              o &&
              typeof o.id === 'string' &&
              typeof o.label?.en === 'string' && o.label.en.trim() &&
              !ids.has(o.id),
          ),
        ],
      }
    }
    return linked.fields
      ? { ...linked, fields: linked.fields.map(bind) }
      : linked
  }
  const sections = catalog.sections.filter((s) => s.categoryEnabled !== false)
  const ids = new Set(sections.map((s) => s.id))
  return {
    ...catalog,
    sections,
    questions: catalog.questions
      .filter((q) => q.categoryEnabled !== false && ids.has(q.section))
      .map(bind),
  }
}
