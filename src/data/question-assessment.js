import { responseSources } from './evidence-source.js'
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
  fail: 'Not fulfilled when',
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
  any: 'Contains any qualifying option',
  all: 'Contains all qualifying options',
  none: 'Contains none of the qualifying options',
  count: 'At least N qualifying options',
  exact: 'Exactly N qualifying options',
  atMost: 'At most N qualifying options',
  countRange: 'Between N and M qualifying options',
  sameSet: 'Matches exactly this option set',
  na: 'Recorded as not applicable',
  applicable: 'Has an applicable response',
}
const comparable = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'between']
export function allowed(type) {
  if (type === 'multi')
    return [
      'any',
      'all',
      'none',
      'count',
      'atMost',
      'exact',
      'countRange',
      'sameSet',
      'na',
      'applicable',
    ]
  if (type === 'choice') return ['any', 'none', 'na', 'applicable']
  return ['number', 'decimal', 'date'].includes(type)
    ? [...comparable, 'na', 'applicable']
    : ['eq', 'ne', 'na', 'applicable']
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
    function include(selectedField, reference) {
      result.push({
        key: reference,
        name:
          label(q.label) +
          (selectedField !== q ? ' · ' + label(selectedField.label) : ''),
        type: selectedField.type,
        options: options(selectedField),
        min:
          selectedField.min ??
          (['number', 'decimal'].includes(selectedField.type) ? 0 : undefined),
        max: selectedField.max,
        field: selectedField,
        question: q,
        source: link.source || 'confirmed',
      })
    }
    include(field, key)
    if (link.field && q.type === 'group')
      for (const sibling of fields(q))
        if (
          sibling !== field &&
          ['text', 'choice', 'multi', 'number', 'decimal', 'date'].includes(
            sibling.type,
          )
        )
          include(sibling, 'f/' + q.id + '/' + sibling.id)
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
    if (!point || (point.path?.includes('[]') && point.dataType !== 'multi'))
      continue
    const pointOptions =
      point.dataType === 'boolean'
        ? [
            { id: 'true', label: 'Yes' },
            { id: 'false', label: 'No' },
          ]
        : options(point)
    // Older scalar rules used literal comparisons for boolean and uncatalogued choice values.
    const prior = settings.assessmentRule
    const pointKey = 'p/' + id
    const scalarRule =
      prior &&
      !prior.measure &&
      ((prior.method === 'value' && prior.primary === pointKey) ||
        Object.values(prior.groups || {}).some((g) =>
          g?.rows?.some(
            (r) => r.input === pointKey && ['eq', 'ne'].includes(r.op),
          ),
        ))
    const type =
      scalarRule && ['boolean', 'choice'].includes(point.dataType)
        ? 'text'
        : {
            integer: 'number',
            numeric: 'decimal',
            percentage: 'decimal',
            boolean: 'choice',
            datetime: 'text',
          }[point.dataType] ||
          point.dataType ||
          'text'
    if (
      ['text', 'number', 'decimal', 'date', 'choice', 'multi'].includes(type) &&
      (!['choice', 'multi'].includes(type) || pointOptions.length)
    )
      result.push({
        key: 'p/' + id,
        name: label(point.label),
        type,
        options: pointOptions,
        ...(['percentage', 'rosterPercentage'].includes(point.calculation?.operation) && {
          min: 0,
          max: 100,
        }),
        ...(point.calculation?.operation === 'count' && { min: 0 }),
        point,
        recordQuestion:
          point.calculation &&
          catalog.questions.find((q) => q.id === point.calculation.question),
      })
  }
  return result
}

// Grouped sibling inputs inherit the selected source. Offer only siblings that
// can supply it when authoring rules; frozen runs retain their published inputs.
export function configuredEvidenceInputs(owner, settings, catalog) {
  return evidenceInputs(owner, settings, catalog).filter(input =>
    !input.key.startsWith('f/') || responseSources(input.question, input.field.id, catalog).includes(input.source))
}

export function frozenEvidence(inputs, record, referenceEnd = record.source?.period?.to) {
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
        !['failed', 'unavailable', 'stale'].includes(record.source?.status) &&
        !['failed', 'stale', 'unavailable'].includes(
          record.source?.availability?.[point.path],
        )
      ) {
        const raw = pathValue(record.source?.data, point.path)
        if (input.type === 'multi' && Array.isArray(raw))
          values[input.key] = raw.map((v) =>
            typeof v === 'number' ? String(v) : v,
          )
        else if (
          (input.type === 'choice' && typeof raw === 'number') ||
          (point.dataType === 'boolean' && typeof raw === 'boolean')
        )
          values[input.key] = String(raw)
        else values[input.key] = raw
      }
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
    if (
      source === 'original' &&
      ['failed', 'stale', 'unavailable'].includes(record.source?.status)
    )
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
  if (referenceEnd) values.referenceEnd = referenceEnd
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
function knownChoices(value, input) {
  const choices = input.type === 'multi' ? value : [value]
  if (
    !Array.isArray(choices) ||
    !choices.length ||
    new Set(choices).size !== choices.length ||
    choices.some((v) => !input.options?.some((o) => o.id === v))
  )
    return null
  const exclusive = input.options.some(
    (o) => o.exclusive && choices.includes(o.id),
  )
  if (
    (exclusive && choices.length !== 1) ||
    (!exclusive && choices.length < (input.min ?? 0)) ||
    choices.length > (input.max ?? Infinity)
  )
    return null
  return choices
}

export const measureNames = {
  percentage: 'Percentage of a linked total',
  elapsed: 'Days to the end of the reference period',
  optionValue: 'Numeric value assigned to each option',
  selections: 'Number of selected options',
}
export function measureKinds(type) {
  return (
    {
      number: ['percentage'],
      decimal: ['percentage'],
      date: ['elapsed'],
      choice: ['optionValue'],
      multi: ['selections'],
    }[type] || []
  )
}

export function conditionInputs(rule, inputs) {
  if (!rule?.measure) return inputs
  const primary = inputs.find((i) => i.key === rule.primary)
  const m = rule.measure.kind
  const bounds =
    m === 'percentage'
      ? { min: 0, max: 100 }
      : m === 'selections'
        ? {
            min: 1,
            max: Math.min(
              primary?.options?.length ?? Infinity,
              primary?.max ?? Infinity,
            ),
          }
        : m === 'elapsed'
          ? { min: 0 }
          : {}
  return [
    ...inputs,
    {
      key: 'measure',
      type: ['percentage', 'optionValue'].includes(m) ? 'decimal' : 'number',
      name: measureNames[m],
      ...bounds,
    },
  ]
}

function numericEvidence(input, raw) {
  const value = scalar(selected(raw), input.type)
  if (
    raw?.unknown ||
    raw?.conflict ||
    raw?.notApplicable ||
    value === null ||
    (input.type === 'number' && !Number.isSafeInteger(value)) ||
    value < (input.min ?? -Infinity) ||
    value > (input.max ?? Infinity)
  )
    return null
  return value
}
function validEvidence(input, raw) {
  if (raw == null || raw.unknown || raw.conflict || raw.notApplicable)
    return null
  if (['choice', 'multi'].includes(input.type))
    return knownChoices(selected(raw), input)
  if (['number', 'decimal'].includes(input.type))
    return numericEvidence(input, raw)
  return scalar(selected(raw), input.type)
}
function measuredValue(rule, inputs, evidence) {
  const input = inputs.find((i) => i.key === rule.primary)
  const raw = evidence[input.key],
    v = selected(raw),
    m = rule.measure
  if (raw == null || raw.unknown || raw.notApplicable || raw.conflict)
    return null
  if (m.kind === 'elapsed') {
    const reference = scalar(evidence.referenceEnd, 'date'),
      date = scalar(v, 'date')
    return date && reference && date <= reference
      ? (Date.parse(reference) - Date.parse(date)) / 86400000
      : null
  }
  if (m.kind === 'percentage') {
    const a = numericEvidence(input, raw)
    const b = numericEvidence(
      inputs.find((i) => i.key === m.denominator),
      evidence[m.denominator],
    )
    return a !== null && b > 0 && a >= 0 && a <= b ? (a / b) * 100 : null
  }
  const choices = knownChoices(v, input)
  if (!choices) return null
  return m.kind === 'selections'
    ? choices.length
    : Number(m.values.find((v) => v.option === choices[0]).value)
}

function compare(condition, input, raw) {
  if (raw == null || raw?.unknown || raw?.conflict || raw === '') return null
  if (condition.op === 'na') return raw?.notApplicable === true
  if (condition.op === 'applicable') {
    if (raw?.notApplicable) return false
    const value = validEvidence(input, raw)
    return value === null ? null : true
  }
  if (raw?.notApplicable) return null
  const value = selected(raw),
    vals = condition.values
  if (['choice', 'multi'].includes(input.type)) {
    const choices = knownChoices(value, input)
    if (!choices) return null
    const n = vals.filter((v) => choices.includes(v)).length
    return {
      atMost: n <= condition.count,
      countRange: n >= condition.count && n <= condition.upper,
      sameSet: n === vals.length && choices.length === n,
      any: n > 0,
      all: n === vals.length,
      none: n === 0,
      count: n >= condition.count,
      exact: n === condition.count,
    }[condition.op]
  }
  const left = ['number', 'decimal'].includes(input.type)
      ? numericEvidence(input, raw)
      : scalar(value, input.type),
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

function groupTruth(group, checks) {
  const needed =
    group.join === 'all' ? checks.length : group.join === 'any' ? 1 : group.min
  const yes = checks.filter((v) => v === true).length
  if (yes >= needed) return true
  return yes + checks.filter((v) => v === null).length < needed ? false : null
}

// For one-input rules, check the intervals separated by configured thresholds or
// enumerate a bounded option set. Compound rules are also checked on each execution.
function coverageError(rule, primary, input) {
  if (!rule.resolution || rule.method === 'direct') return ''
  const groups = Object.entries(rule.groups).filter(([name]) => name !== 'gate')
  if (groups.some(([, g]) => g.rows.some((r) => r.input !== input.key)))
    return ''
  const values = groups.flatMap(([, g]) => g.rows.flatMap((r) => r.values))
  let samples
  if (rule.measure?.kind === 'optionValue')
    samples = rule.measure.values.map((v) => Number(v.value))
  else if (rule.measure?.kind === 'selections') {
    const max = Math.min(
      primary.options.filter((o) => !o.exclusive).length,
      primary.max ?? Infinity,
    )
    samples = Array.from({ length: max }, (_, n) => n + 1).filter(
      (n) => n >= (primary.min ?? 1),
    )
    if (primary.options.some((o) => o.exclusive)) samples.push(1)
  } else if (input.type === 'multi') {
    if (input.options.length > 10) return ''
    samples = [[]]
    for (const option of input.options)
      samples.push(...samples.map((s) => [...s, option.id]))
    samples = samples.filter((s) => knownChoices(s, input))
  } else if (['number', 'decimal', 'date'].includes(input.type)) {
    const date = input.type === 'date'
    const unit = date ? 86400000 : 1
    const min = input.min ?? (date ? Date.parse('0001-01-01') : -Infinity)
    const max = input.max ?? (date ? Date.parse('9999-12-31') : Infinity)
    const bounds = [
      ...new Set([
        min,
        max,
        ...values.map((v) => (date ? Date.parse(v) : Number(v))),
      ]),
    ]
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    if (!bounds.length) return ''
    samples = [bounds[0] - unit, bounds.at(-1) + unit, ...bounds]
    for (let i = 1; i < bounds.length; i++) {
      const middle = (bounds[i - 1] + bounds[i]) / 2
      samples.push(
        input.type === 'decimal' ? middle : Math.floor(middle / unit) * unit,
      )
    }
    if (input.type === 'number')
      samples = samples.flatMap((v) => [Math.floor(v), Math.ceil(v)])
    samples = samples.filter(
      (v) =>
        v >= min &&
        v <= max &&
        (input.type !== 'number' || Number.isSafeInteger(v)),
    )
    if (date)
      samples = samples.map((v) => new Date(v).toISOString().slice(0, 10))
  } else if (input.type === 'text') {
    let other = 'Other text'
    while (values.includes(other)) other += '.'
    samples = [...values, other]
  } else return ''
  const reachable = new Set()
  let applicableSamples = 0
  for (const value of samples) {
    const matches = Object.fromEntries(
      groups.map(([name, g]) => [
        name,
        groupTruth(
          g,
          g.rows.map((r) => compare(r, input, value)),
        ),
      ]),
    )
    if (matches.applies === false || matches.conflict === true) continue
    applicableSamples++
    const selectedGroups = ['full', 'partial', 'fail'].filter((k) => matches[k])
    if (selectedGroups.length) reachable.add(selectedGroups[0])
    const count = selectedGroups.length
    if (
      (!count && rule.groups.fail) ||
      (count > 1 && rule.resolution === 'unique')
    ) {
      const example = Array.isArray(value)
        ? value
            .map(
              (v) => label(primary.options.find((o) => o.id === v)?.label) || v,
            )
            .join(', ')
        : String(value)
      return (
        (count
          ? 'Outcome conditions overlap for this example: '
          : 'No outcome covers this example: ') + example
      )
    }
  }
  if (applicableSamples) {
    for (const name of ['full', 'partial', 'fail'])
      if (rule.groups[name] && !reachable.has(name))
        return sections[name] + ' has no reachable match.'
  }
  return ''
}

export function ruleError(rule, inputs, checkCoverage = true) {
  if (!rule || !['direct', 'multi', 'value'].includes(rule.method))
    return 'Choose an assessment method.'
  const primary = inputs.find((i) => i.key === rule.primary)
  if (
    rule.resolution !== undefined &&
    !['unique', 'first'].includes(rule.resolution)
  )
    return 'Choose how to resolve matching outcomes.'
  if (rule.measure) {
    const m = rule.measure
    if (!rule.resolution)
      return 'Choose how to resolve calculated outcome conditions.'
    if (
      Object.keys(m).some(
        (k) =>
          ![
            'kind',
            ...(m.kind === 'percentage' ? ['denominator'] : []),
            ...(m.kind === 'optionValue' ? ['values'] : []),
          ].includes(k),
      )
    )
      return 'Check the calculation settings.'
    if (
      !primary ||
      !measureKinds(primary.type).includes(m.kind) ||
      rule.method !== 'value'
    )
      return 'Choose a calculation compatible with the primary evidence.'
    if (
      m.kind === 'percentage' &&
      !inputs.some(
        (i) =>
          i.key !== primary.key &&
          i.key === m.denominator &&
          ['number', 'decimal'].includes(i.type),
      )
    )
      return 'Choose a different numeric input for the total.'
    if (
      m.kind === 'optionValue' &&
      (!Array.isArray(m.values) ||
        m.values.length !== primary.options.length ||
        !primary.options.every((o) =>
          m.values.some(
            (v) =>
              v?.option === o.id &&
              number(v.value) &&
              String(v.value).length <= 100,
          ),
        ))
    )
      return 'Assign a numeric value to each active option.'
    inputs = conditionInputs(rule, inputs)
  }
  if (
    !primary ||
    (rule.measure
      ? 'value'
      : primary.type === 'choice'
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
      (rule.method === 'direct' &&
        ['full', 'partial', 'fail'].includes(name)) ||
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
      if (['na', 'applicable'].includes(row.op)) {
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
          ['exact', 'count', 'atMost', 'countRange'].includes(row.op) &&
          (!Number.isInteger(row.count) ||
            row.count < (row.op === 'count' ? 1 : 0) ||
            row.count > Math.min(row.values.length, i.max ?? Infinity))
        )
          return 'The qualifying selection count is unreachable.'
        if (
          row.op === 'countRange' &&
          (!Number.isInteger(row.upper) ||
            row.upper < row.count ||
            row.upper > Math.min(row.values.length, i.max ?? Infinity))
        )
          return 'Choose an attainable upper count at or above the lower count.'
        if (
          ['all', 'sameSet'].includes(row.op) &&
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
    !rule.groups.full.rows.some(
      (row) => row.input === (rule.measure ? 'measure' : primary.key),
    )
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
  return checkCoverage
    ? coverageError(rule, primary, rule.measure ? inputs.at(-1) : primary)
    : ''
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
  const invalid = ruleError(rule, inputs, false)
  if (invalid) return result('CONFIGURATION_ERROR', invalid)
  if (rule.measure) {
    for (const k of [
      rule.primary,
      rule.measure.denominator,
      rule.measure.kind === 'elapsed' && 'referenceEnd',
    ].filter(Boolean)) {
      const value = selected(evidence[k])
      trace.push({
        group: 'calculation',
        index: trace.length,
        input: k,
        value,
        truth: value == null ? null : true,
      })
    }
    evidence = { ...evidence, measure: measuredValue(rule, inputs, evidence) }
    inputs = conditionInputs(rule, inputs)
  }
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
    return groupTruth(group, checks)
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
  } else if (rule.resolution || rule.groups.fail) {
    const primaryKey = rule.measure ? 'measure' : rule.primary
    const primary = inputs.find((i) => i.key === primaryKey)
    const raw = evidence[primaryKey]
    if (validEvidence(primary, raw) === null)
      return result(
        'UA',
        rule.measure?.kind === 'percentage'
          ? 'A percentage needs a known part and a positive total. The part must be between zero and the total.'
          : rule.measure?.kind === 'elapsed'
            ? 'Elapsed days need a valid date on or before the fixed reference period end.'
            : 'Primary evidence is missing, invalid or inconsistent.',
      )
    const matches = []
    let unknown = false
    for (const [name, grade] of [
      ['full', 'F'],
      ['partial', 'PF'],
      ['fail', 'NF'],
    ]) {
      if (!rule.groups[name]) continue
      const truth = check(name)
      if (truth === null) unknown = true
      if (truth === true) {
        matches.push(grade)
        if (rule.resolution === 'first') break
      }
    }
    if (matches.length > 1)
      return result(
        'CONFIGURATION_ERROR',
        'Multiple outcome conditions match this evidence.',
      )
    if (unknown)
      return result(
        'UA',
        'Evidence is insufficient to determine a single outcome.',
      )
    outcome = matches[0] || (!rule.groups.fail ? 'NF' : null)
    if (!outcome)
      return result(
        'CONFIGURATION_ERROR',
        'No outcome condition matches this known evidence.',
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
