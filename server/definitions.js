import { options } from '../src/framework.js'
export const validId = (id) =>
  typeof id === 'string' &&
  /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,249}$/.test(id) &&
  ![
    'constructor',
    'prototype',
    '__proto__',
    'toString',
    'valueOf',
    'hasOwnProperty',
  ].includes(id)
export function validateCatalog(c, old, publish = false) {
  const fail = (msg) => {
    throw Object.assign(new Error(msg), { status: 400 })
  }
  if (
    !c ||
    !Array.isArray(c.sections) ||
    !c.sections.length ||
    !Array.isArray(c.questions) ||
    !Array.isArray(c.indicators)
  )
    fail('Supply sections, questions and indicators.')
  if (
    c.period &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(c.period.from) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(c.period.to) ||
      c.period.from > c.period.to)
  )
    fail('Check the reference period dates.')
  function definitions(list, prior = []) {
    if (!Array.isArray(list) || list.length > 2000)
      fail('Invalid definition list.')
    const ids = list.map((o) => o?.id)
    if (ids.some((id) => !validId(id)) || new Set(ids).size !== ids.length)
      fail('Definitions need unique stable IDs.')
    if (prior.some((o) => !ids.includes(o.id)))
      fail('Deactivate previously saved definitions to preserve their IDs.')
    for (const o of list)
      if (typeof o.label?.en !== 'string' || !o.label.en.trim())
        fail('An English label is required for ' + o.id + '.')
  }
  function condition(w, previous, depth = 0) {
    if (!w) return
    if (depth > 10) fail('Display conditions are too deeply nested.')
    if (w.all || w.any) {
      const rows = w.all || w.any
      if (!Array.isArray(rows) || !rows.length)
        fail('A condition group needs a condition.')
      rows.forEach((r) => condition(r, previous, depth + 1))
    } else {
      if (
        typeof w.id !== 'string' ||
        !Array.isArray(w.values) ||
        !w.values.length
      )
        fail('Complete the display condition.')
      if (w.id.startsWith('source.')) return
      const p = previous.find(
        (v) => v.id === w.id && (!publish || v.active !== false),
      )
      if (!p)
        fail(
          'A display condition must reference an earlier available field: ' +
            w.id,
        )
      if (
        p.options &&
        w.values.some(
          (id) => !(publish ? options(p) : p.options).some((o) => o.id === id),
        )
      )
        fail('A display condition refers to an unavailable option.')
    }
  }
  const points = c.dataPoints || []
  definitions(points, old?.dataPoints)
  for (const p of points)
    if (typeof p.path !== 'string' || !p.path.split('.').every(validId))
      fail('Enter a valid response path for ' + p.id + '.')
  function field(q, prior, previous, depth = 0) {
    if (q.dataPoint && !points.some((p) => p.id === q.dataPoint))
      fail('The linked data point is missing.')
    if (q.fields?.length === 0 && publish && q.active !== false)
      fail('Add at least one subfield to ' + q.id + '.')
    if (
      q.sourceMode &&
      !['manual', 'prefill', 'readOnly', 'parallel', 'backend'].includes(
        q.sourceMode,
      )
    )
      fail('Choose a valid source mode.')
    if (
      depth > 8 ||
      ![
        'choice',
        'multi',
        'text',
        'date',
        'number',
        'decimal',
        'records',
        'group',
      ].includes(q.type)
    )
      fail('Unsupported field type.')
    if (!publish || q.active !== false) condition(q.when, previous)
    if (
      (q.min != null && !Number.isFinite(q.min)) ||
      (q.max != null && !Number.isFinite(q.max)) ||
      (q.min != null && q.max != null && q.max < q.min)
    )
      fail('Invalid minimum or maximum.')
    if (
      q.source &&
      (typeof q.source !== 'string' ||
        q.source.split('.').some((k) => !validId(k)))
    )
      fail('Invalid source mapping path.')
    if (q.options) definitions(q.options, prior?.options)
    if (
      ['choice', 'multi'].includes(q.type) &&
      publish &&
      q.active !== false &&
      !options(q).length
    )
      fail('An active selection field needs an available option.')
    if (q.fields || ['group', 'records'].includes(q.type)) {
      definitions(q.fields, prior?.fields)
      q.fields.forEach((f, i) =>
        field(
          f,
          prior?.fields?.find((p) => p.id === f.id),
          q.fields.slice(0, i),
          depth + 1,
        ),
      )
    }
  }
  for (const key of ['sections', 'questions', 'indicators'])
    definitions(c[key], old?.[key])
  const ordered = c.sections.flatMap((s) =>
    c.questions.filter((q) => q.section === s.id),
  )
  if (ordered.length !== c.questions.length)
    fail('Each question needs an existing section.')
  ordered.forEach((q, i) =>
    field(
      q,
      old?.questions?.find((p) => p.id === q.id),
      ordered
        .slice(0, i)
        .filter(
          (p) =>
            !publish ||
            c.sections.find((s) => s.id === p.section)?.active !== false,
        ),
    ),
  )
  for (const i of c.indicators)
    if (
      !c.sections.some((s) => s.id === i.section) ||
      !['E', 'C', 'EN', 'D'].includes(i.classification) ||
      !Array.isArray(i.questions) ||
      i.questions.some((id) => !c.questions.some((q) => q.id === id))
    )
      fail('Check the indicator classification and links.')
  for (const i of c.indicators) {
    if ((i.dataPoints || []).some((id) => !points.some((p) => p.id === id)))
      fail('An indicator refers to a missing source data point.')
    for (const id of i.questions || []) {
      const link = i.inputLinks?.[id],
        q = c.questions.find((q) => q.id === id)
      if (link?.field && !q.fields?.some((f) => f.id === link.field))
        fail('An indicator refers to a missing field.')
    }
  }
  if (
    publish &&
    !ordered.some(
      (q) =>
        q.active !== false &&
        c.sections.some((s) => s.id === q.section && s.active !== false),
    )
  )
    fail('Publish at least one visible question.')
}
