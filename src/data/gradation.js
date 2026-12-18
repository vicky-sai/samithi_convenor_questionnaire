// Level 2 (pillar) and Level 3 (overall) gradation: rule shapes, validation, readable
// summaries and evaluation. Shared by the rule builder, its simulator and the server runs.
// No scores or weights: each grade has its own rule, checked in execution priority order.
import { cycleQuestions } from './cycle-questionnaire.js'
import { label } from '../framework.js'

export const levels = { PILLAR: 'Pillar gradation', OVERALL: 'Overall gradation' }
export const grades = ['A', 'B', 'C']
export const gradeOrders = ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA']
// Grades by execution priority. Only grades with a rule have a stored place, so the order
// last chosen is kept while it agrees with those places; otherwise grades without a rule
// fill the free places in A, B, C order.
export function gradeOrder(set, chosen) {
  const fits = (o) => gradeOrders.includes(o) && set.rules.every((r) => r.priority === o.indexOf(r.grade) + 1)
  if (chosen && fits(chosen)) return chosen.split('')
  const slots = [null, null, null]
  for (const r of set.rules) if (r.priority >= 1 && r.priority <= 3 && !slots[r.priority - 1]) slots[r.priority - 1] = r.grade
  const missing = grades.filter((g) => !slots.includes(g))
  return slots.map((g) => g ?? missing.shift())
}
export const fallbacks = { NONE: 'No matching grade · configuration review', C: 'Grade C · explicit fallback' }
export const joins = {
  all: 'All conditions (AND)',
  any: 'Any condition (OR)',
  mixed: 'AND and OR between conditions',
  minimum: 'At least N conditions',
}
// The join before a condition in a rule that mixes AND and OR. AND is read first: conditions
// joined by AND form a group, and the rule is met when every condition of any one group is met.
export const connectors = { and: 'AND', or: 'OR' }
export const emptyGroups = {
  unknown: 'Unknown',
  true: 'Satisfied',
  false: 'Not satisfied',
}
export const operatorSymbols = { eq: '=', ne: '≠', gt: '>', ge: '≥', lt: '<', le: '≤' }
// Indicator outcomes and pillar grades as inputs. UA and UD are unknown values.
export const outcomeNames = {
  F: 'Fulfilled',
  PF: 'Partially fulfilled',
  NF: 'Not fulfilled',
  NA: 'Not applicable',
  UA: 'Unable to assess',
}
export const gradeNames = {
  A: 'Grade A',
  B: 'Grade B',
  C: 'Grade C',
  NA: 'Not applicable',
  UD: 'Unable to determine',
}
export const statuses = {
  GRADED: 'Graded',
  NOT_APPLICABLE: 'Not applicable',
  UNABLE_TO_DETERMINE: 'Unable to determine',
  NO_MATCH: 'No matching grade',
  NOT_GRADED: 'Not graded',
  CONFIGURATION_ERROR: 'Configuration error',
}
// Results a finding can follow, besides a condition being met or not.
export const resultCodes = {
  A: 'Grade A',
  B: 'Grade B',
  C: 'Grade C',
  NA: 'Not applicable',
  UD: 'Unable to determine',
  NM: 'No matching grade',
}
const indicatorMembers = ['F', 'PF', 'NF', 'UA']
const pillarMembers = ['A', 'B', 'C', 'UD']
const both = ['PILLAR', 'OVERALL']
export const parameters = {
  allMeet: { name: 'All indicators in a group meet an outcome', type: 'flag', population: 'indicators', members: indicatorMembers, levels: both },
  countMeet: { name: 'Indicators meeting an outcome (count)', type: 'count', population: 'indicators', members: indicatorMembers, levels: both },
  percentMeet: { name: 'Indicators meeting an outcome (%)', type: 'percent', population: 'indicators', members: indicatorMembers, levels: both },
  completeness: { name: 'Assessment completeness (%)', type: 'percent', population: 'indicators', levels: both },
  indicatorOutcome: { name: 'A specific indicator’s outcome', type: 'outcome', subject: 'indicator', levels: both },
  pillarGrade: { name: 'A specific pillar’s grade', type: 'grade', subject: 'pillar', levels: ['OVERALL'] },
  pillarsAll: { name: 'All pillars graded within a set', type: 'flag', population: 'pillars', members: pillarMembers, levels: ['OVERALL'] },
  pillarsCount: { name: 'Pillars with a grade (count)', type: 'count', population: 'pillars', members: pillarMembers, levels: ['OVERALL'] },
  pillarsPercent: { name: 'Pillars with a grade (%)', type: 'percent', population: 'pillars', members: pillarMembers, levels: ['OVERALL'] },
}
export const indicatorScopes = {
  pillar: 'Indicators of this pillar',
  direct: 'Indicators included directly in the overall grade',
  all: 'All graded indicators',
}
export const parametersFor = (level) =>
  Object.keys(parameters).filter((p) => parameters[p].levels.includes(level))
export const operatorsFor = (parameter) =>
  ['count', 'percent'].includes(parameters[parameter]?.type)
    ? ['eq', 'ne', 'gt', 'ge', 'lt', 'le']
    : ['eq', 'ne']

// The kinds of section graded as pillars, with whether one starts graded and counted in the
// overall grade. A unit profile section is graded exactly as a pillar, but starts off, so
// existing grades are unchanged until an editor switches it on.
const gradedKinds = { pillar: true, profile: false }

// The pillars, indicators and classifications that rules can use, from the effective
// framework of a version or a cycle's category. Nothing here is hardcoded.
export function gradationScope(catalog, pillarSettings = {}) {
  const questions = cycleQuestions(catalog)
  const indicators = questions
    .filter((q) => q.indicator?.evaluationEnabled)
    .map((q) => ({
      id: q.id,
      name: label(q.label) || q.id,
      pillar: q.section,
      classification: q.indicator.classification || null,
      critical: Boolean(q.indicator.critical),
      inPillar: Boolean(q.indicator.pillarIncluded),
      direct: Boolean(q.indicator.overallIncluded ?? q.indicator.pillarIncluded),
    }))
  const present = new Set(questions.map((q) => q.section))
  const pillars = catalog.sections
    .filter((s) => Object.hasOwn(gradedKinds, s.kind) && s.active !== false && s.categoryEnabled !== false && present.has(s.id))
    .map((s) => ({
      id: s.id,
      name: label(s.label) || s.id,
      kind: s.kind,
      graded: pillarSettings[s.id]?.graded ?? gradedKinds[s.kind],
      includeInOverall: pillarSettings[s.id]?.includeInOverall ?? gradedKinds[s.kind],
      indicators: indicators.filter((i) => i.pillar === s.id && i.inPillar).map((i) => i.id),
    }))
  return {
    pillars,
    indicators,
    classes: (catalog.indicatorClasses || []).map((c) => ({ code: c.code, name: c.name || c.code })),
  }
}

// The rule set a pillar uses: its own, otherwise the default pillar rules.
export const pillarRules = (config, pillar) =>
  config?.sets?.find((s) => s.level === 'PILLAR' && s.pillar === pillar) ||
  config?.sets?.find((s) => s.level === 'PILLAR' && s.pillar == null) ||
  null
export const overallRules = (config) =>
  config?.sets?.find((s) => s.level === 'OVERALL') || null

// ---- Readable summaries -------------------------------------------------------------

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1)
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const memberText = (members = []) =>
  members
    .map((m) => (indicatorMembers.includes(m) ? lower(outcomeNames[m]) : m === 'UD' ? 'unable to determine' : m))
    .join(' or ')
function groupText(c, scope, level) {
  const cls = c.classification
    ? (scope?.classes?.find((x) => x.code === c.classification)?.name || c.classification) + ' '
    : ''
  const where = level === 'OVERALL' && c.scope === 'direct' ? 'directly included ' : ''
  return `${c.critical ? 'critical ' : ''}${where}${cls}indicators`
}
function parameterText(c, scope, level) {
  const group = groupText(c, scope, level)
  switch (c.parameter) {
    case 'allMeet':
      return `All ${group} ${memberText(c.members)}`
    case 'countMeet':
      return upper(`${group} ${memberText(c.members)} (count)`)
    case 'percentMeet':
      return upper(`${group} ${memberText(c.members)} (%)`)
    case 'completeness':
      return `Assessment completeness of ${group} (%)`
    case 'indicatorOutcome': {
      const i = scope?.indicators?.find((x) => x.id === c.subject)
      return `Indicator ${c.subject}${i ? ' · ' + i.name : ''}`
    }
    case 'pillarGrade': {
      const p = scope?.pillars?.find((x) => x.id === c.subject)
      return `Pillar ${p ? p.name : c.subject} grade`
    }
    case 'pillarsAll':
      return `All pillars graded ${memberText(c.members)}`
    case 'pillarsCount':
      return `Pillars graded ${memberText(c.members)} (count)`
    case 'pillarsPercent':
      return `Pillars graded ${memberText(c.members)} (%)`
    default:
      return 'Unknown parameter'
  }
}
function valueText(c) {
  const type = parameters[c.parameter]?.type
  if (type === 'flag') return c.value ? 'Yes' : 'No'
  if (type === 'outcome') return outcomeNames[c.value] || String(c.value)
  if (type === 'grade') return gradeNames[c.value] || String(c.value)
  return String(c.value) + (type === 'percent' ? '%' : '')
}
export const conditionText = (c, scope, level) =>
  `${parameterText(c, scope, level)} ${operatorSymbols[c.operator] || c.operator} ${valueText(c)}`
export function ruleText(rule, scope, level) {
  const parts = (rule?.conditions || []).map((c) => conditionText(c, scope, level))
  if (!parts.length) return 'No conditions configured'
  if (rule.join === 'minimum') return `At least ${rule.min} of: ${parts.join('; ')}`
  if (rule.join === 'mixed')
    return ruleGroups(rule)
      .map((g) => (g.length > 1 ? '(' + g.map((i) => parts[i]).join(' AND ') + ')' : parts[g[0]]))
      .join(' OR ')
  return parts.join(rule.join === 'any' ? ' OR ' : ' AND ')
}

// The groups of a rule's conditions, by position: conditions joined by AND share a group, and
// OR starts a new one. All is one group and Any a group per condition.
export function ruleGroups(rule) {
  const conditions = rule?.conditions || []
  if (rule?.join === 'any') return conditions.map((_, i) => [i])
  if (rule?.join !== 'mixed') return [conditions.map((_, i) => i)]
  const groups = []
  conditions.forEach((c, i) => {
    if (!i || c?.connector === 'or') groups.push([])
    groups.at(-1).push(i)
  })
  return groups
}

// ---- Validation ---------------------------------------------------------------------

const maxConditions = 20
const maxGuidance = 50
const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const twoDecimals = (v) => Number.isFinite(v) && Math.abs(Math.round(v * 100) - v * 100) < 1e-9

// The indicators an indicator parameter counts. At pillar level, the pillar's own.
function population(c, ctx) {
  return ctx.items.filter(
    (i) =>
      (ctx.level === 'PILLAR' || c.scope === 'all' || i.direct) &&
      (!c.classification || i.classification === c.classification) &&
      (!c.critical || i.critical),
  )
}
// Items a rule set sees, for one pillar or for the overall grade.
function scopeContext(scope, level, pillar) {
  if (level === 'PILLAR') {
    const p = scope.pillars.find((x) => x.id === pillar)
    return {
      level,
      items: scope.indicators.filter((i) => p?.indicators.includes(i.id)),
      pillars: [],
    }
  }
  return {
    level,
    items: scope.indicators.filter((i) => i.inPillar || i.direct),
    pillars: scope.pillars.filter((p) => p.graded && p.includeInOverall),
  }
}

// Structural errors block publishing and runs. Warnings point at rules worth reviewing;
// the sample-case review behind some of them runs only when asked for.
// `pillars` lists the pillars a pillar rule set applies to.
export const setErrors = (set, scope) => checkSet(set, scope, [], false).errors
export const setIssues = (set, scope, pillars = []) => checkSet(set, scope, pillars, true)
function checkSet(set, scope, pillars, review) {
  const errors = [],
    warnings = []
  const fail = (m) => errors.push(m)
  if (!set || !levels[set.level]) return { errors: ['Choose pillar or overall gradation.'], warnings }
  const level = set.level
  if (level === 'OVERALL' && set.pillar != null) fail('Overall rules cannot belong to a pillar.')
  // A pillar outside this framework keeps its rules, unused, so only their shape is checked.
  const unused = level === 'PILLAR' && set.pillar != null && !scope.pillars.some((p) => p.id === set.pillar)
  if (unused) warnings.push(`Pillar ${set.pillar} is not in this framework, so its rules are not used.`)
  if (!Object.hasOwn(fallbacks, set.fallback)) fail('Choose a fallback.')
  const rules = Array.isArray(set.rules) ? set.rules : []
  if (!rules.length) fail('Add a rule for at least one grade.')
  const seenGrades = new Set(),
    seenPriorities = new Set(),
    keys = new Set()
  for (const rule of rules) {
    const where = `Grade ${rule?.grade || '?'}`
    if (!grades.includes(rule?.grade) || seenGrades.has(rule.grade)) {
      fail('Each grade can have one rule.')
      continue
    }
    seenGrades.add(rule.grade)
    if (!Number.isInteger(rule.priority) || rule.priority < 1 || rule.priority > 3 || seenPriorities.has(rule.priority))
      fail('Give each grade its own place in the execution priority.')
    seenPriorities.add(rule.priority)
    if (!Object.hasOwn(joins, rule.join)) fail(`${where}: choose how its conditions are joined.`)
    const conditions = Array.isArray(rule.conditions) ? rule.conditions : []
    if (rule.join === 'mixed') {
      if (conditions[0]?.connector != null || conditions.slice(1).some((c) => !Object.hasOwn(connectors, c?.connector)))
        fail(`${where}: choose AND or OR between each pair of conditions.`)
    } else if (conditions.some((c) => c?.connector != null))
      fail(`${where}: only AND and OR combined use a join between conditions.`)
    if (!conditions.length) fail(`${where}: add at least one condition.`)
    if (conditions.length > maxConditions) fail(`${where}: use at most ${maxConditions} conditions.`)
    if (rule.join === 'minimum' && (!Number.isInteger(rule.min) || rule.min < 1 || rule.min > conditions.length))
      fail(`${where}: choose how many conditions must be met, between 1 and ${conditions.length}.`)
    if (rule.join !== 'minimum' && rule.min != null) fail(`${where}: only “At least N” uses a number of conditions.`)
    for (const c of conditions) {
      const issue = conditionIssue(c, scope, level, set.pillar, unused)
      if (issue) fail(`${where}: ${issue}`)
      if (!isText(c?.key, 64) || keys.has(c.key)) fail(`${where}: each condition needs its own key.`)
      keys.add(c?.key)
    }
  }
  if (Array.isArray(set.guidance) && set.guidance.length > maxGuidance)
    fail(`Use at most ${maxGuidance} findings.`)
  for (const g of Array.isArray(set.guidance) ? set.guidance : []) {
    const byResult = g?.result != null
    if (byResult ? !Object.hasOwn(resultCodes, g.result) || g.condition != null || g.expected != null
      : !keys.has(g?.condition) || typeof g.expected !== 'boolean')
      fail('Each finding follows a result, or a listed condition being met or not.')
    if (!isText(g?.finding, 2000) || typeof g.recommendation !== 'string' || g.recommendation.length > 2000 ||
      typeof g.responsibility !== 'string' || g.responsibility.length > 160)
      fail('Enter each finding, with a recommendation and responsibility within the length limits.')
  }
  if (!Array.isArray(set.guidance) && set.guidance != null) fail('Check the findings.')
  if (review && !unused && !errors.length) warnings.push(...coverageWarnings(set, scope, pillars))
  return { errors, warnings }
}

// What one condition needs fixing, or '' when it is complete: the editor flags it in place.
export function conditionProblem(c, scope, level, setPillar = null) {
  const unused = level === 'PILLAR' && setPillar != null && !scope.pillars.some((p) => p.id === setPillar)
  return conditionIssue(c, scope, level, setPillar, unused)
}

function conditionIssue(c, scope, level, setPillar, unused) {
  const p = parameters[c?.parameter]
  if (!p || !p.levels.includes(level)) return 'choose an evaluation parameter for this level.'
  if (!operatorsFor(c.parameter).includes(c.operator)) return 'choose an operator for this parameter.'
  if (!Object.hasOwn(emptyGroups, String(c.empty))) return 'choose how an empty group counts.'
  const indicatorParameter = p.population === 'indicators' || p.subject === 'indicator'
  if (indicatorParameter) {
    const scopes = level === 'PILLAR' ? ['pillar'] : ['direct', 'all']
    if (!scopes.includes(c.scope)) return 'choose which indicators the condition counts.'
  } else if (c.scope != null) return 'pillar parameters do not choose indicators.'
  if (p.population === 'indicators') {
    if (c.classification != null && !scope.classes.some((x) => x.code === c.classification))
      return `classification ${c.classification} is not a listed classification.`
    if (typeof c.critical !== 'boolean') return 'choose whether only critical indicators count.'
  } else if (c.classification != null || c.critical) return 'this parameter has no indicator group.'
  if (p.members) {
    if (!Array.isArray(c.members) || !c.members.length || new Set(c.members).size !== c.members.length ||
      c.members.some((m) => !p.members.includes(m)))
      return 'choose the qualifying outcomes or grades.'
  } else if (c.members?.length) return 'this parameter has no qualifying set.'
  if (p.subject === 'indicator') {
    if (level === 'PILLAR' && setPillar == null)
      return 'a specific indicator can only be used in a pillar’s own rules.'
    const ctx = scopeContext(scope, level, setPillar)
    if (!unused && !population({ ...c, classification: null, critical: false }, ctx).some((i) => i.id === c.subject))
      return `indicator ${c.subject} is not assessed and included here.`
  } else if (p.subject === 'pillar') {
    if (!scopeContext(scope, level).pillars.some((x) => x.id === c.subject))
      return `pillar ${c.subject} is not graded and included in the overall grade.`
  } else if (c.subject != null) return 'this parameter has no specific indicator or pillar.'
  switch (p.type) {
    case 'flag':
      return typeof c.value === 'boolean' ? '' : 'choose Yes or No.'
    case 'outcome':
      return Object.hasOwn(outcomeNames, c.value) ? '' : 'choose an outcome.'
    case 'grade':
      return Object.hasOwn(gradeNames, c.value) ? '' : 'choose a grade.'
    case 'count':
      return Number.isInteger(c.value) && c.value >= 0 && c.value <= 100000 ? '' : 'enter a whole number of at least 0.'
    case 'percent':
      return twoDecimals(c.value) && c.value >= 0 && c.value <= 100 ? '' : 'enter a percentage from 0 to 100.'
  }
  return ''
}

// ---- Evaluation ---------------------------------------------------------------------

// Sign of (num / den) × 100 − b, without floating-point drift; b has two decimals.
const percentSign = (num, den, b) => Math.sign(num * 10000 - Math.round(b * 100) * den)
const countSign = (n, b) => Math.sign(n - b)
// An unknown value lies in [low, high]. True or false only when every value agrees.
function compareRange(op, low, high) {
  switch (op) {
    case 'ge': return low >= 0 ? true : high < 0 ? false : null
    case 'gt': return low > 0 ? true : high <= 0 ? false : null
    case 'le': return high <= 0 ? true : low > 0 ? false : null
    case 'lt': return high < 0 ? true : low >= 0 ? false : null
    case 'eq': return low === 0 && high === 0 ? true : low > 0 || high < 0 ? false : null
    case 'ne': {
      const eq = compareRange('eq', low, high)
      return eq === null ? null : !eq
    }
  }
  return null
}
const flagCompare = (op, truth, value) =>
  truth === null ? null : op === 'eq' ? truth === value : truth !== value
const percentText = (num, den) => {
  const v = Math.round((num * 1000) / den) / 10
  return (Number.isInteger(v) ? v : v.toFixed(1)) + '%'
}
const emptyTruth = (c) => (c.empty === 'true' ? true : c.empty === 'false' ? false : null)

// One condition against the items in context. Unknown outcomes widen counts and
// percentages into a range; not applicable items leave the denominator.
export function observeCondition(c, ctx) {
  const p = parameters[c.parameter]
  if (p.subject) {
    const pool = p.subject === 'indicator' ? population({ ...c, classification: null, critical: false }, ctx) : ctx.pillars
    const item = pool.find((i) => i.id === c.subject)
    const unknown = p.subject === 'indicator' ? 'UA' : 'UD'
    const v = item?.value ?? null
    const names = p.subject === 'indicator' ? outcomeNames : gradeNames
    const observed = v == null ? 'No result' : names[v] || v
    if (v == null || (v === unknown && c.value !== unknown)) return { truth: null, observed }
    const same = v === c.value
    return { truth: c.operator === 'eq' ? same : !same, observed }
  }
  const items = p.population === 'pillars' ? ctx.pillars : population(c, ctx)
  const unknownCode = p.population === 'pillars' ? 'UD' : 'UA'
  const applicable = items.filter((i) => i.value !== 'NA')
  const n = applicable.length
  if (!n) return { truth: emptyTruth(c), observed: p.population === 'pillars' ? 'No applicable pillars' : 'No applicable indicators' }
  if (c.parameter === 'completeness') {
    const done = applicable.filter((i) => ['F', 'PF', 'NF'].includes(i.value)).length
    const s = percentSign(done, n, c.value)
    return { truth: compareRange(c.operator, s, s), observed: `${percentText(done, n)} (${done} of ${n})`, low: (100 * done) / n, high: (100 * done) / n }
  }
  let k = 0,
    u = 0,
    miss = 0
  for (const i of applicable) {
    if (i.value != null && c.members.includes(i.value)) k++
    else if (i.value == null || i.value === unknownCode) u++
    else miss++
  }
  if (p.type === 'flag') {
    const truth = miss ? false : u ? null : true
    return { truth: flagCompare(c.operator, truth, c.value), observed: u ? `${k} of ${n}, ${u} unknown` : `${k} of ${n}` }
  }
  if (p.type === 'count') {
    const observed = u ? `${k}–${k + u} of ${n}` : `${k} of ${n}`
    return { truth: compareRange(c.operator, countSign(k, c.value), countSign(k + u, c.value)), observed, low: k, high: k + u }
  }
  const observed = u ? `${percentText(k, n)}–${percentText(k + u, n)}` : `${percentText(k, n)} (${k} of ${n})`
  return {
    truth: compareRange(c.operator, percentSign(k, n, c.value), percentSign(k + u, n, c.value)),
    observed,
    low: (100 * k) / n,
    high: (100 * (k + u)) / n,
  }
}

// Three-valued joins: a known result only when the unknown conditions could not change it.
const allOf = (truths) => (truths.includes(false) ? false : truths.includes(null) ? null : true)
const anyOf = (truths) => (truths.includes(true) ? true : truths.includes(null) ? null : false)
function joinTruth(rule, truths) {
  if (rule.join === 'minimum') {
    const yes = truths.filter((t) => t === true).length
    if (yes >= rule.min) return true
    return yes + truths.filter((t) => t === null).length < rule.min ? false : null
  }
  // All, Any, or AND and OR combined: any group whose conditions are all met.
  return anyOf(ruleGroups(rule).map((g) => allOf(g.map((i) => truths[i]))))
}

const result = (status, grade, code, reason, traces = []) => ({ status, grade, code, reason, traces })

// Grade one pillar or the overall assessment. ctx.items carry indicator outcomes
// (F, PF, NF, NA, UA or null) and ctx.pillars carry pillar grades (A, B, C, NA, UD).
export function evaluateSet(set, ctx, scope) {
  const items = ctx.level === 'PILLAR' ? ctx.items : [...ctx.pillars, ...ctx.items.filter((i) => i.direct)]
  if (!items.some((i) => i.value !== 'NA'))
    return withFindings(set, result('NOT_APPLICABLE', null, 'NA',
      ctx.level === 'PILLAR' ? 'No applicable indicators contribute to this pillar.' : 'No applicable pillars or directly included indicators contribute.'))
  const traces = []
  let unknown = false
  for (const rule of [...set.rules].sort((a, b) => a.priority - b.priority)) {
    const conditions = rule.conditions.map((c, position) => ({
      key: c.key,
      position,
      summary: conditionText(c, scope, ctx.level),
      ...observeCondition(c, ctx),
    }))
    const truth = joinTruth(rule, conditions.map((c) => c.truth))
    traces.push({ grade: rule.grade, priority: rule.priority, truth, conditions })
    if (truth === true)
      return withFindings(set, unknown
        ? result('UNABLE_TO_DETERMINE', null, 'UD', 'A rule earlier in the execution priority could not be decided with the available outcomes.', traces)
        : result('GRADED', rule.grade, rule.grade, `The Grade ${rule.grade} rule is the first satisfied rule in the execution priority.`, traces))
    if (truth === null) unknown = true
  }
  if (unknown)
    return withFindings(set, result('UNABLE_TO_DETERMINE', null, 'UD', 'Outcomes that could not be assessed could change the grade.', traces))
  if (set.fallback === 'C')
    return withFindings(set, result('GRADED', 'C', 'C', 'No rule was satisfied, so the configured Grade C fallback applies.', traces))
  return withFindings(set, result('NO_MATCH', null, 'NM', 'No rule was satisfied and no fallback is configured. Review the rules.', traces))
}

// Findings follow the result, or a condition being met or not, independently of the grade.
function withFindings(set, r) {
  const truths = new Map(r.traces.flatMap((t) => t.conditions.map((c) => [c.key, c.truth])))
  r.findings = (set.guidance || []).filter((g) =>
    g.result != null ? g.result === r.code : truths.has(g.condition) && truths.get(g.condition) === g.expected,
  ).map(({ finding, recommendation, responsibility }) => ({ finding, recommendation, responsibility }))
  return r
}

// Context for one pillar from indicator outcomes (Map of indicator id to outcome).
export function pillarContext(scope, pillar, outcomes) {
  const ctx = scopeContext(scope, 'PILLAR', pillar)
  ctx.items = ctx.items.map((i) => ({ ...i, value: outcomes.get(i.id) ?? null }))
  return ctx
}
// Context for the overall grade from pillar grades and indicator outcomes.
export function overallContext(scope, pillarGrades, outcomes) {
  const ctx = scopeContext(scope, 'OVERALL')
  ctx.items = ctx.items.map((i) => ({ ...i, value: outcomes.get(i.id) ?? null }))
  ctx.pillars = ctx.pillars.map((p) => ({ ...p, value: pillarGrades.get(p.id) ?? 'UD' }))
  return ctx
}

// Grade a pillar with its effective rules, or report why it is not graded.
export function gradePillar(config, scope, pillar, outcomes) {
  const p = scope.pillars.find((x) => x.id === pillar)
  const set = pillarRules(config, pillar)
  if (!p?.graded) return { ...result('NOT_GRADED', null, null, 'This pillar is not graded.'), findings: [], set }
  if (!set) return { ...result('NOT_GRADED', null, null, 'No pillar grade rules are configured.'), findings: [], set }
  const issues = setErrors(set, scope)
  if (issues.length) return { ...result('CONFIGURATION_ERROR', null, null, issues[0]), findings: [], set }
  return { ...evaluateSet(set, pillarContext(scope, pillar, outcomes), scope), set }
}
export function gradeOverall(config, scope, pillarGrades, outcomes) {
  const set = overallRules(config)
  if (!set) return { ...result('NOT_GRADED', null, null, 'No overall grade rules are configured.'), findings: [], set }
  const issues = setErrors(set, scope)
  if (issues.length) return { ...result('CONFIGURATION_ERROR', null, null, issues[0]), findings: [], set }
  return { ...evaluateSet(set, overallContext(scope, pillarGrades, outcomes), scope), set }
}
// The value a pillar result passes to the overall grade.
export const pillarValue = (status, grade) =>
  status === 'GRADED' ? grade : status === 'NOT_APPLICABLE' ? 'NA' : status === 'NOT_GRADED' ? null : 'UD'

// ---- Whole configurations -----------------------------------------------------------

// Only the properties a configuration stores, so saved and edited copies compare equal.
// Values are kept as given: validation, not cleaning, decides whether they are usable.
export function cleanConfig(raw) {
  const pillars = {}
  const given = raw?.pillars && typeof raw.pillars === 'object' && !Array.isArray(raw.pillars) ? raw.pillars : {}
  for (const id of Object.keys(given).sort())
    pillars[id] = { graded: given[id]?.graded, includeInOverall: given[id]?.includeInOverall }
  const list = (v) => (Array.isArray(v) ? v : [])
  return {
    pillars,
    sets: list(raw?.sets).map((s) => ({
      level: s?.level,
      pillar: s?.level === 'PILLAR' ? s?.pillar ?? null : null,
      fallback: s?.fallback,
      rules: list(s?.rules).map(cleanRule),
      guidance: list(s?.guidance).map((g) => ({
        result: g?.result ?? null,
        condition: g?.result != null ? null : g?.condition ?? null,
        expected: g?.result != null ? null : g?.expected ?? null,
        finding: g?.finding,
        recommendation: g?.recommendation ?? '',
        responsibility: g?.responsibility ?? '',
      })),
    })),
  }
}
// AND and OR combined keeps a join before each condition after the first. When those joins
// are all AND or all OR, the rule is stored as All or Any; other joins carry none.
function cleanRule(r) {
  const conditions = Array.isArray(r?.conditions) ? r.conditions : []
  const links = conditions.slice(1).map((c) => c?.connector ?? null)
  let join = r?.join
  if (join === 'mixed' && links.every((l) => l === links[0]) && (!links.length || Object.hasOwn(connectors, links[0])))
    join = links[0] === 'or' ? 'any' : 'all'
  return {
    grade: r?.grade,
    priority: r?.priority,
    join,
    min: join === 'minimum' ? r?.min ?? null : null,
    conditions: conditions.map((c, i) => {
      const clean = cleanCondition(c)
      return join === 'mixed' ? { ...clean, connector: i ? c?.connector ?? null : null } : clean
    }),
  }
}
function cleanCondition(c) {
  const p = parameters[c?.parameter]
  const group = p?.population === 'indicators'
  const order = p?.members || []
  return {
    key: c?.key,
    parameter: c?.parameter,
    scope: group || p?.subject === 'indicator' ? c?.scope ?? null : null,
    classification: group ? c?.classification ?? null : null,
    critical: group ? c?.critical ?? false : false,
    subject: p?.subject ? c?.subject ?? null : null,
    members: !p?.members ? [] : Array.isArray(c?.members)
      ? [...c.members].sort((a, b) => order.indexOf(a) - order.indexOf(b)) : c?.members,
    operator: c?.operator,
    value: c?.value,
    empty: c?.empty ?? 'unknown',
  }
}

// What a rule set is called in messages.
export function setName(set, scope) {
  if (set?.level === 'OVERALL') return 'Overall rules'
  if (set?.pillar == null) return 'Default pillar rules'
  return 'Rules for ' + (scope.pillars.find((p) => p.id === set.pillar)?.name || 'pillar ' + set.pillar)
}
// The pillars that use the default pillar rules.
export const defaultRulePillars = (config, scope) =>
  scope.pillars
    .filter((p) => p.graded && !config.sets.some((s) => s.level === 'PILLAR' && s.pillar === p.id))
    .map((p) => p.id)

// Every issue of a cleaned configuration against a framework catalogue. The server
// checks errors only; the editor also runs the sample-case review.
export function configIssues(config, catalog, review = true) {
  const scope = gradationScope(catalog, config.pillars)
  const errors = [],
    warnings = []
  for (const [id, s] of Object.entries(config.pillars))
    if (typeof s.graded !== 'boolean' || typeof s.includeInOverall !== 'boolean')
      errors.push(`Pillar ${id}: choose whether it is graded and counted in the overall grade.`)
  if (config.sets.length > 200) errors.push('Use at most 200 rule sets.')
  const seen = new Set()
  for (const set of config.sets) {
    const name = setName(set, scope)
    if (set.pillar != null && (typeof set.pillar !== 'string' || set.pillar.length > 120)) {
      errors.push(`${name}: choose a pillar.`)
      continue
    }
    const key = set.level + ':' + (set.pillar ?? '')
    if (seen.has(key)) errors.push(`${name}: there can be only one.`)
    seen.add(key)
    const own = set.level === 'PILLAR' && set.pillar != null
    const pillar = own && scope.pillars.find((p) => p.id === set.pillar)
    if (pillar && !pillar.graded) warnings.push(`${name}: the pillar is not graded, so these rules are not used.`)
    const pillars = set.level === 'PILLAR' && set.pillar == null ? defaultRulePillars(config, scope) : []
    const issues = review ? setIssues(set, scope, pillars) : { errors: setErrors(set, scope), warnings: [] }
    errors.push(...issues.errors.map((m) => `${name}: ${m}`))
    warnings.push(...issues.warnings.map((m) => `${name}: ${m}`))
  }
  if (config.sets.length) {
    for (const p of scope.pillars)
      if (p.graded && !pillarRules(config, p.id))
        warnings.push(`Pillar ${p.name} is graded but has no rules, so it is reported as not graded.`)
    if (!overallRules(config)) warnings.push('No overall rules are configured, so no overall grade is given.')
  }
  return { errors, warnings, scope }
}

// ---- Sample-case review -------------------------------------------------------------

// A small deterministic generator, so the same rules always give the same warnings.
function generator(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// Sample cases with known outcomes only, so a rule that is never satisfied, or a case
// no rule covers, is visible. This cannot prove coverage, so it only warns.
function samples(ctx) {
  const known = ['F', 'PF', 'NF']
  const random = generator(ctx.items.length * 31 + ctx.pillars.length * 7 + 1)
  const pick = (list) => list[Math.floor(random() * list.length)]
  const cases = []
  const make = (item, pillar) => ({
    ...ctx,
    items: ctx.items.map(item),
    pillars: ctx.pillars.map(pillar),
  })
  for (const v of known)
    for (const g of grades) cases.push(make((i) => ({ ...i, value: v }), (p) => ({ ...p, value: g })))
  const classes = [...new Set(ctx.items.map((i) => i.classification))]
  if (classes.length <= 4) {
    const combos = (n) => (n ? combos(n - 1).flatMap((c) => known.map((v) => [...c, v])) : [[]])
    for (const combo of combos(classes.length))
      cases.push(make((i) => ({ ...i, value: combo[classes.indexOf(i.classification)] }), (p) => ({ ...p, value: pick(grades) })))
  }
  for (let n = 0; n < 240; n++)
    cases.push(make((i) => ({ ...i, value: random() < 0.08 ? 'NA' : pick(known) }), (p) => ({ ...p, value: pick(grades) })))
  return cases
}
function coverageWarnings(set, scope, pillars) {
  const contexts = set.level === 'PILLAR'
    ? (set.pillar != null ? [set.pillar] : pillars).map((p) => scopeContext(scope, 'PILLAR', p)).filter((c) => c.items.length)
    : [scopeContext(scope, 'OVERALL')]
  if (!contexts.length) return []
  const satisfied = new Set()
  let uncovered = 0,
    total = 0
  for (const ctx of contexts)
    for (const sample of samples(ctx)) {
      total++
      const r = evaluateSet(set, sample, scope)
      for (const t of r.traces) if (t.truth === true) satisfied.add(t.grade)
      if (r.status === 'NO_MATCH') uncovered++
    }
  const warnings = set.rules
    .filter((r) => !satisfied.has(r.grade))
    .map((r) => `The Grade ${r.grade} rule was not satisfied in any sample case. Check that its conditions can be met together.`)
  if (uncovered)
    warnings.push(`${uncovered} of ${total} sample cases matched no grade. Widen the rules or configure a fallback; until then such cases are reported as “No matching grade”.`)
  return warnings
}

// The text that identifies a rule set's effective criteria, hashed with each result so
// grades produced under different criteria can be told apart.
export function criteriaText(set, scope, pillar = null) {
  const p = pillar == null ? null : scope.pillars.find((x) => x.id === pillar)
  const ctx = scopeContext(scope, set?.level === 'OVERALL' ? 'OVERALL' : 'PILLAR', pillar)
  const item = (i) => `${i.id}/${i.classification ?? ''}/${i.critical ? 1 : 0}/${i.direct ? 1 : 0}`
  return [
    set?.level,
    pillar,
    p ? `graded=${p.graded};overall=${p.includeInOverall}` : '',
    'indicators=' + ctx.items.map(item).join(','),
    'pillars=' + ctx.pillars.map((x) => x.id).join(','),
    set?.fallback,
    ...[...(set?.rules || [])]
      .sort((a, b) => a.priority - b.priority)
      .map((r) => `${r.priority}:${r.grade}:${r.join}:${r.min ?? ''}:${ruleText(r, scope, set.level)}`),
  ].join('\n')
}
