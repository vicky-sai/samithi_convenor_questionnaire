import {
  fields,
  matches,
  pathValue,
  sourcePathKeys,
  projectSourceValue,
} from '../src/framework.js'

// Keep the frozen source on the server. A browser receives only displayed mappings
// and the truth value of source-based display conditions it needs to render.
export function formView(form, catalog) {
  const { audit, history, ...record } = form
  const data = {},
    checks = {},
    availability = {}
  const scrubRow = (q, row) =>
    row && typeof row === 'object'
      ? Object.fromEntries(
          fields(q)
            .filter((f) => Object.hasOwn(row, f.id))
            .map((f) => [f.id, scrubValue(f, row[f.id])]),
        )
      : row
  const scrubValue = (q, v) =>
    (q.type === 'records' || (q.type === 'group' && q.allowAddRecords)) && Array.isArray(v)
      ? v.map((r) => scrubRow(q, r))
      : q.type === 'group' && !v?.unknown && !v?.notApplicable
        ? scrubRow(q, v)
        : v
  // Answers that read the same Sai Connect data each add their own declared fields.
  const merge = (before, next) => {
    if (Array.isArray(before) && Array.isArray(next) && before.length === next.length)
      return before.map((row, i) => merge(row, next[i]))
    if (
      before && next && typeof before === 'object' && typeof next === 'object' &&
      !Array.isArray(before) && !Array.isArray(next)
    ) {
      const merged = { ...before }
      for (const [key, value] of Object.entries(next))
        merged[key] = Object.hasOwn(before, key) ? merge(before[key], value) : value
      return merged
    }
    return next === undefined ? before : next
  }
  function addCheck(w) {
    if (w?.id?.startsWith('source.'))
      checks[JSON.stringify(w)] = matches(w, {}, form.source)
    for (const child of w?.all || w?.any || []) addCheck(child)
  }
  function include(q) {
    addCheck(q.when)
    const raw = pathValue(form.source.data, q.source)
    if (q.source && form.source.availability?.[q.source])
      availability[q.source] = form.source.availability[q.source]
    if (q.source && q.sourceMode !== 'manual' && raw !== undefined) {
      const keys = sourcePathKeys(q.source),
        last = keys.pop()
      let cursor = data
      for (const k of keys) cursor = cursor[k] ??= {}
      const value =
        form.source.provider === 'Sai Connect'
          ? projectSourceValue(q, raw)
          : scrubValue(q, raw)
      cursor[last] = Object.hasOwn(cursor, last) ? merge(cursor[last], value) : value
    }
    fields(q).forEach(include)
  }
  const questions = catalog.questions.filter(
    (q) =>
      q.active !== false &&
      q.sourceMode !== 'backend' &&
      catalog.sections.some((s) => s.id === q.section && s.active !== false),
  )
  questions.forEach(include)
  const answers = Object.fromEntries(
    questions
      .filter((q) => Object.hasOwn(form.answers, q.id))
      .map((q) => [q.id, scrubValue(q, form.answers[q.id])]),
  )
  return {
    ...record,
    answers,
    source: { ...form.source, data, checks, availability },
  }
}
export function formCatalog(catalog) {
  const strip = (q) => {
    const {
      inputLinks,
      indicator,
      reviewByPhrase,
      translationStatus,
      categoryOverride,
      ...result
    } = q
    if (q.fields) result.fields = fields(q).map(strip)
    return result
  }
  return {
    translationReleaseId: catalog.translationReleaseId,
    sections: catalog.sections.filter((s) => s.active !== false).map(strip),
    questions: catalog.questions
      .filter(
        (q) =>
          q.active !== false &&
          q.sourceMode !== 'backend' &&
          catalog.sections.some(
            (s) => s.id === q.section && s.active !== false,
          ),
      )
      .map(strip),
  }
}
