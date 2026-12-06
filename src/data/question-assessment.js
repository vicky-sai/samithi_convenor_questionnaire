import { calculationError, calculateRecords } from './record-calculation.js'
import {
  fields,
  label,
  matches,
  number,
  options,
  pathValue,
  selected,
  sourceValue,
} from '../framework.js'

export const outcomes = {
  F: 'Fulfilled',
  PF: 'Partially fulfilled',
  NF: 'Not fulfilled',
  NA: 'Not applicable',
  UA: 'Unable to assess',
}
export const sections = {
  applies: 'When this assessment applies',
  conflict: 'Evidence is conflicting when',
  full: 'Fulfilled when',
  partial: 'Partially fulfilled when',
  gate: 'Additional fulfilment conditions',
}
export const operators = {
  eq: 'Equals',
  ne: 'Does not equal',
  gt: 'Greater than',
  ge: 'At least',
  lt: 'Less than',
  le: 'At most',
  between: 'Between (inclusive)',
  any: 'Any selected',
  all: 'All selected',
  none: 'None selected',
  count: 'At least this many selected',
  exact: 'Exactly this many selected',
  na: 'Recorded as not applicable',
}
const comparable = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'between']
export function allowed(type) {
  if (type === 'multi') return ['any', 'all', 'none', 'count', 'exact', 'na']
  if (type === 'choice') return ['any', 'none', 'na']
  return ['number', 'decimal', 'date'].includes(type)
    ? [...comparable, 'na']
    : ['eq', 'ne', 'na']
}

// A link's source selector and optional field come from the existing evidence editor.
export function evidenceInputs(owner, settings, catalog) {
  const result = []
  function add(q, link = {}, key) {
    if (
      !q ||
      q.active === false ||
      q.categoryEnabled === false ||
      link.active === false
    )
      return
    const field = link.field ? fields(q).find((f) => f.id === link.field) : q
    if (
      !field ||
      !['text', 'choice', 'multi', 'number', 'decimal', 'date'].includes(
        field.type,
      ) ||
      (link.field && (q.type === 'records' || q.allowAddRecords))
    )
      return
    result.push({
      key,
      name: label(q.label) + (link.field ? ' · ' + label(field.label) : ''),
      type: field.type,
      options: options(field),
      max: field.max,
      field,
      question: q,
      source: link.source || 'confirmed',
    })
  }
  add(owner, settings.responseInput, 'self')
  for (const id of settings.questions || [])
    add(
      catalog.questions.find((q) => q.id === id),
      settings.inputLinks?.[id],
      'q/' + id,
    )
  for (const id of settings.dataPoints || []) {
    const point = catalog.dataPoints?.find(
      (p) => p.id === id && p.active !== false,
    )
    if (point?.calculation && calculationError(point.calculation, catalog))
      continue
    if (
      point &&
      !['group', 'records', 'multi', 'array', 'object'].includes(point.dataType)
    )
      result.push({
        key: 'p/' + id,
        name: label(point.label),
        type:
          {
            integer: 'number',
            numeric: 'decimal',
            boolean: 'text',
            choice: 'text',
          }[point.dataType] ||
          point.dataType ||
          'text',
        point,
        recordQuestion:
          point.calculation &&
          catalog.questions.find((q) => q.id === point.calculation.question),
      })
  }
  return result
}

export function frozenEvidence(inputs, record) {
  const values = {}
  for (const input of inputs) {
    const { question: q, field, point, source } = input
    if (point?.calculation) {
      values[input.key] = calculateRecords(
        point.calculation,
        input.recordQuestion,
        record,
      )
      continue
    }
    if (point) {
      if (
        !['failed', 'stale', 'unavailable'].includes(
          record.source?.availability?.[point.path],
        )
      )
        values[input.key] = pathValue(record.source?.data, point.path)
      continue
    }
    if (
      !matches(q.when, record.answers, record.source) ||
      record.skipped?.includes(q.id)
    )
      continue
    const answer = record.answers[q.id]
    if (field !== q && !matches(field.when, answer || {}, record.source))
      continue
    if (source === 'derived' && !field.totalOf?.length) continue
    if (
      source === 'manual' &&
      (field.totalOf?.length ||
        field.readOnly ||
        q.readOnly ||
        (!record.edits?.[q.id] && (field.source || q.source)))
    )
      continue
    if (source === 'original' && field !== q && field.source)
      values[input.key] = sourceValue(field, record.source)
    else {
      const value =
        source === 'original' ? sourceValue(q, record.source) : answer
      values[input.key] = field === q ? value : value?.[field.id]
    }
  }
  return values
}

function scalar(value, type) {
  if (type === 'date') {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      return null
    const date = new Date(value + 'T00:00:00Z')
    return Number.isFinite(+date) && date.toISOString().startsWith(value)
      ? value
      : null
  }
  if (['number', 'decimal'].includes(type))
    return number(value) ? Number(value) : null
  return ['string', 'boolean', 'number'].includes(typeof value) &&
    String(value).trim()
    ? String(value)
    : null
}
function compare(condition, input, raw) {
  if (raw == null || raw?.unknown || raw?.conflict || raw === '') return null
  if (condition.op === 'na') return raw?.notApplicable === true
  if (raw?.notApplicable) return null
  const value = selected(raw),
    vals = condition.values
  if (['any', 'all', 'none', 'count', 'exact'].includes(condition.op)) {
    const choices = input.type === 'multi' ? value : [value]
    if (
      !Array.isArray(choices) ||
      !choices.length ||
      choices.some((v) => !input.options?.some((o) => o.id === v))
    )
      return null
    const n = vals.filter((v) => choices.includes(v)).length
    return {
      any: n > 0,
      all: n === vals.length,
      none: n === 0,
      count: n >= condition.count,
      exact: n === condition.count,
    }[condition.op]
  }
  const left = scalar(value, input.type),
    right = scalar(vals[0], input.type)
  if (left === null || right === null) return null
  return {
    eq: left === right,
    ne: left !== right,
    gt: left > right,
    ge: left >= right,
    lt: left < right,
    le: left <= right,
    between: left >= right && left <= scalar(vals[1], input.type),
  }[condition.op]
}

export function ruleError(rule, inputs) {
  if (!rule || !['direct', 'multi', 'value'].includes(rule.method))
    return 'Choose an assessment method.'
  const primary = inputs.find((i) => i.key === rule.primary)
  if (
    !primary ||
    (primary.type === 'choice'
      ? 'direct'
      : primary.type === 'multi'
        ? 'multi'
        : 'value') !== rule.method
  )
    return 'Choose a compatible primary evidence input.'
  if (!['NF', 'PF'].includes(rule.gateFailure))
    return 'Choose the outcome when an additional condition fails.'
  if (
    !Array.isArray(rule.mapping) ||
    !Array.isArray(rule.findings) ||
    !rule.groups ||
    typeof rule.groups !== 'object'
  )
    return 'Check the assessment settings.'
  if (
    rule.mapping.some(
      (m) =>
        !m ||
        typeof m.option !== 'string' ||
        !['F', 'PF', 'NF'].includes(m.outcome),
    )
  )
    return 'Choose an outcome for each mapped option.'
  if (rule.method !== 'direct' && rule.mapping.length)
    return 'Option mappings require a direct response.'
  if (
    rule.method === 'direct' &&
    (!primary.options?.length ||
      rule.mapping.length !== primary.options.length ||
      primary.options.some(
        (o) =>
          !rule.mapping.some(
            (m) => m.option === o.id && ['F', 'PF', 'NF'].includes(m.outcome),
          ),
      ))
  )
    return 'Map every available answer option to an outcome.'
  if (rule.method !== 'direct' && !rule.groups.full?.rows?.length)
    return 'Define the fulfilled expectation.'
  if (rule.findings.length > 40) return 'Configure up to 40 findings.'
  const keys = new Set()
  for (const [name, group] of Object.entries(rule.groups)) {
    if (
      !Object.hasOwn(sections, name) ||
      (rule.method === 'direct' && ['full', 'partial'].includes(name)) ||
      !group ||
      !Array.isArray(group.rows) ||
      !group.rows.length ||
      group.rows.length > 40 ||
      !['all', 'any', 'minimum'].includes(group.join) ||
      (group.join === 'minimum' &&
        (!Number.isInteger(group.min) ||
          group.min < 1 ||
          group.min > group.rows.length))
    )
      return 'Check the condition group and its minimum count.'
    for (const row of group.rows) {
      if (row?.key) {
        if (
          typeof row.key !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,64}$/.test(row.key) ||
          keys.has(row.key)
        )
          return 'Each condition needs its own reference.'
        keys.add(row.key)
      }
      const i = inputs.find((i) => i.key === row?.input)
      if (!i || !allowed(i.type).includes(row.op) || !Array.isArray(row.values))
        return 'A condition refers to unavailable evidence or an incompatible comparison.'
      if (row.op === 'na') {
        if (row.values.length)
          return 'Not applicable checks take no qualifying values.'
        continue
      }
      if (
        !row.values.length ||
        Array.from(row.values).some(
          (v) => typeof v !== 'string' || !v.trim() || v.length > 500,
        )
      )
        return 'Enter a qualifying value for each condition.'
      if (['choice', 'multi'].includes(i.type)) {
        if (
          new Set(row.values).size !== row.values.length ||
          row.values.some((v) => !i.options.some((o) => o.id === v))
        )
          return 'Select eligible answer options.'
        if (
          ['exact', 'count'].includes(row.op) &&
          (!Number.isInteger(row.count) ||
            row.count < (row.op === 'exact' ? 0 : 1) ||
            row.count > Math.min(row.values.length, i.max ?? Infinity))
        )
          return 'The qualifying selection count is unreachable.'
        if (
          row.op === 'all' &&
          (row.values.length > (i.max ?? Infinity) ||
            (row.values.length > 1 &&
              i.options.some((o) => o.exclusive && row.values.includes(o.id))))
        )
          return 'These options cannot all be selected together.'
      } else if (
        row.values.length !== (row.op === 'between' ? 2 : 1) ||
        row.values.some((v) => scalar(v, i.type) === null) ||
        (row.op === 'between' &&
          scalar(row.values[0], i.type) > scalar(row.values[1], i.type))
      )
        return 'Enter valid ordered values for the comparison.'
    }
  }
  if (
    rule.method !== 'direct' &&
    !rule.groups.full.rows.some((row) => row.input === primary.key)
  )
    return 'Include the primary input in the fulfilled expectation.'
  const full = rule.groups.full?.rows,
    partial = rule.groups.partial?.rows
  if (
    full?.length === 1 &&
    partial?.length === 1 &&
    full[0].input === partial[0].input &&
    full[0].op === partial[0].op
  ) {
    const a = full[0],
      b = partial[0],
      type = inputs.find((i) => i.key === a.input).type
    const av = scalar(a.values[0], type),
      bv = scalar(b.values[0], type)
    if (
      (['ge', 'gt'].includes(a.op) && av <= bv) ||
      (['le', 'lt'].includes(a.op) && av >= bv) ||
      (['eq', 'ne'].includes(a.op) && av === bv) ||
      (a.op === 'between' &&
        av <= bv &&
        scalar(a.values[1], type) >= scalar(b.values[1], type)) ||
      (a.op === 'count' &&
        a.count <= b.count &&
        b.values.every((v) => a.values.includes(v)))
    )
      return 'The fulfilled condition covers every partial match. Adjust the intermediate expectation.'
  }
  if (
    rule.findings.length > 40 ||
    rule.findings.some(
      (f) =>
        !f ||
        (f.condition
          ? !keys.has(f.condition) ||
            typeof f.matched !== 'boolean' ||
            f.outcome != null
          : !Object.hasOwn(outcomes, f.outcome)) ||
        typeof f.text !== 'string' ||
        !f.text.trim() ||
        [f.text, f.action, f.owner].some(
          (v) => typeof v !== 'string' || v.length > 2000,
        ),
    )
  )
    return 'Choose a finding outcome and enter its wording.'
  return ''
}

export function evaluateQuestion(rule, inputs, evidence) {
  const trace = []
  const result = (outcome, reason) => ({
    outcome,
    reason,
    trace,
    findings: (Array.isArray(rule?.findings) ? rule.findings : []).filter(
      (f) =>
        f &&
        (f.condition
          ? trace.some((t) => t.key === f.condition && t.truth === f.matched)
          : f.outcome === outcome),
    ),
  })
  const invalid = ruleError(rule, inputs)
  if (invalid) return result('CONFIGURATION_ERROR', invalid)
  function check(name) {
    const group = rule.groups[name]
    if (!group) return true
    const checks = group.rows.map((row, index) => {
      const raw = evidence[row.input]
      const truth = compare(
        row,
        inputs.find((i) => i.key === row.input),
        raw,
      )
      trace.push({
        group: name,
        key: row.key,
        index,
        input: row.input,
        value: selected(raw),
        truth,
      })
      return truth
    })
    const needed =
      group.join === 'all'
        ? checks.length
        : group.join === 'any'
          ? 1
          : group.min
    const yes = checks.filter((v) => v === true).length
    return yes >= needed
      ? true
      : yes + checks.filter((v) => v === null).length < needed
        ? false
        : null
  }
  const applies = check('applies')
  if (applies === false)
    return result(
      'NA',
      'The configured applicability condition excludes this question.',
    )
  if (applies === null)
    return result(
      'UA',
      'Applicability could not be established from the evidence.',
    )
  if (rule.groups.conflict) {
    const conflict = check('conflict')
    if (conflict !== false)
      return result(
        'UA',
        conflict
          ? 'The configured evidence conflict was found.'
          : 'Evidence is insufficient to resolve a possible conflict.',
      )
  }
  let outcome
  if (rule.method === 'direct') {
    const raw = evidence[rule.primary]
    if (!raw?.unknown && !raw?.conflict && !raw?.notApplicable)
      outcome = rule.mapping.find((m) => m.option === selected(raw))?.outcome
    trace.push({
      group: 'mapping',
      index: 0,
      input: rule.primary,
      value: selected(raw),
      truth: outcome ? true : null,
    })
    if (!outcome)
      return result(
        'UA',
        'The recorded choice is missing, conflicting or unmapped.',
      )
  } else {
    const full = check('full')
    if (full === null)
      return result(
        'UA',
        'Missing or conflicting evidence could change the fulfilled outcome.',
      )
    if (full) outcome = 'F'
    else {
      const partial = rule.groups.partial ? check('partial') : false
      if (partial === null)
        return result('UA', 'Evidence for partial fulfilment is insufficient.')
      outcome = partial ? 'PF' : 'NF'
    }
  }
  if (outcome === 'F' && rule.groups.gate) {
    const sufficient = check('gate')
    if (sufficient === null)
      return result('UA', 'Additional evidence is insufficient.')
    if (!sufficient) outcome = rule.gateFailure
  }
  return result(
    outcome,
    {
      F: 'The configured expectation was satisfied.',
      PF: 'The configured intermediate expectation was met.',
      NF: 'Known evidence failed the configured expectation.',
    }[outcome],
  )
}
