// Pillar and overall gradation rules, without a database.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cleanConfig,
  conditionProblem,
  configIssues,
  criteriaText,
  evaluateSet,
  gradationScope,
  gradeOrder,
  gradeOverall,
  gradePillar,
  observeCondition,
  overallContext,
  pillarContext,
  pillarRules,
  pillarValue,
  ruleGroups,
  ruleText,
  setErrors,
  setIssues,
} from '../src/data/gradation.js'

const indicator = (classification, extra = {}) => ({
  evaluationEnabled: true,
  pillarIncluded: true,
  overallIncluded: false,
  critical: false,
  classification,
  ...extra,
})
const catalog = {
  sections: [
    { id: 'P1', kind: 'pillar', label: { en: 'Pillar one' } },
    { id: 'P2', kind: 'pillar', label: { en: 'Pillar two' } },
    { id: 'P3', kind: 'pillar', label: { en: 'Pillar three' } },
    { id: 'P4', kind: 'pillar', label: { en: 'Pillar four' }, active: false },
  ],
  questions: [
    { id: 'Q1', section: 'P1', label: { en: 'One' }, indicator: indicator('E', { critical: true }) },
    { id: 'Q2', section: 'P1', label: { en: 'Two' }, indicator: indicator('C') },
    { id: 'Q3', section: 'P1', label: { en: 'Three' }, indicator: indicator('D') },
    { id: 'Q4', section: 'P2', label: { en: 'Four' }, indicator: indicator('E') },
    { id: 'Q5', section: 'P2', label: { en: 'Five' }, indicator: indicator('C', { pillarIncluded: false, overallIncluded: true }) },
    { id: 'Q6', section: 'P3', label: { en: 'Six' }, indicator: indicator('C', { evaluationEnabled: false }) },
    { id: 'Q7', section: 'P3', label: { en: 'Seven' }, indicator: indicator('E', { overallIncluded: true }) },
    { id: 'Q8', section: 'P4', label: { en: 'Eight' }, indicator: indicator('E') },
  ],
  indicatorClasses: [
    { code: 'E', name: 'Essential' },
    { code: 'C', name: 'Core' },
    { code: 'EN', name: 'Enabling' },
    { code: 'D', name: 'Developmental' },
  ],
}
const scope = gradationScope(catalog, { P3: { graded: false } })

let next = 0
const indicatorCondition = (parameter, extra = {}) => ({
  key: `k${++next}`,
  parameter,
  scope: 'pillar',
  classification: null,
  critical: false,
  members: ['F'],
  operator: 'ge',
  value: 1,
  empty: 'unknown',
  ...extra,
})
const pillarCondition = (parameter, extra = {}) => ({
  key: `k${++next}`,
  parameter,
  operator: 'ge',
  value: 1,
  members: ['A'],
  empty: 'unknown',
  ...extra,
})
const rule = (grade, priority, conditions, join = 'all', min = null) => ({ grade, priority, join, min, conditions })
const set = (level, rules, extra = {}) => ({ level, pillar: null, fallback: 'NONE', rules, guidance: [], ...extra })
const outcomes = (o) => new Map(Object.entries(o))
const p1 = (o) => pillarContext(scope, 'P1', outcomes(o))
const truth = (c, ctx) => observeCondition(c, ctx).truth

test('scope comes from the framework: assessed indicators, active pillars and pillar settings', () => {
  assert.deepEqual(scope.pillars.map((p) => [p.id, p.graded, p.includeInOverall, p.indicators]), [
    ['P1', true, true, ['Q1', 'Q2', 'Q3']],
    ['P2', true, true, ['Q4']],
    ['P3', false, true, ['Q7']],
  ])
  assert.deepEqual(scope.indicators.map((i) => i.id), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q7'])
  const q5 = scope.indicators.find((i) => i.id === 'Q5')
  assert.equal(q5.inPillar, false)
  assert.equal(q5.direct, true)
  assert.equal(scope.indicators.find((i) => i.id === 'Q1').critical, true)
  assert.deepEqual(scope.classes.map((c) => c.code), ['E', 'C', 'EN', 'D'])
})

test('structural errors block a rule set', () => {
  const valid = set('PILLAR', [
    rule('A', 1, [indicatorCondition('percentMeet', { value: 80 })]),
    rule('B', 2, [indicatorCondition('countMeet', { members: ['F', 'PF'], value: 2 })]),
    rule('C', 3, [indicatorCondition('allMeet', { operator: 'eq', value: false })]),
  ])
  assert.deepEqual(setErrors(valid, scope), [])
  const broken = (change) => {
    const s = structuredClone(valid)
    change(s)
    return setErrors(s, scope)
  }
  assert.match(broken((s) => (s.rules[1].priority = 1)).join(), /execution priority/)
  assert.match(broken((s) => (s.rules[1].grade = 'A')).join(), /one rule/)
  assert.match(broken((s) => (s.rules[0].conditions = [])).join(), /at least one condition/)
  assert.match(broken((s) => Object.assign(s.rules[0], { join: 'minimum', min: 2 })).join(), /between 1 and 1/)
  assert.match(broken((s) => (s.rules[0].min = 1)).join(), /only “At least N”/)
  assert.match(broken((s) => (s.rules[0].conditions[0].value = 101)).join(), /0 to 100/)
  assert.match(broken((s) => (s.rules[0].conditions[0].value = 33.333)).join(), /0 to 100/)
  assert.match(broken((s) => (s.rules[1].conditions[0].value = 1.5)).join(), /whole number/)
  assert.match(broken((s) => (s.rules[0].conditions[0].classification = 'ZZ')).join(), /not a listed classification/)
  assert.match(broken((s) => (s.rules[0].conditions[0].members = ['A'])).join(), /qualifying outcomes/)
  assert.match(broken((s) => (s.rules[0].conditions[0].scope = 'all')).join(), /which indicators/)
  assert.match(broken((s) => (s.rules[0].conditions[0].empty = undefined)).join(), /empty group/)
  assert.match(broken((s) => (s.rules[1].conditions[0].key = s.rules[0].conditions[0].key)).join(), /own key/)
  assert.match(broken((s) => (s.rules[0].conditions[0] = pillarCondition('pillarsCount'))).join(), /parameter for this level/)
  assert.match(broken((s) => (s.fallback = 'B')).join(), /fallback/)
  assert.match(
    broken((s) => (s.rules[0].conditions[0] = indicatorCondition('indicatorOutcome', { subject: 'Q1', operator: 'eq', value: 'F', members: [] }))).join(),
    /pillar’s own rules/,
  )
  assert.match(
    broken((s) => (s.guidance = [{ result: null, condition: 'missing', expected: true, finding: 'x', recommendation: '', responsibility: '' }])).join(),
    /Each finding follows/,
  )
  assert.match(
    broken((s) => (s.guidance = [{ result: 'A', condition: null, expected: null, finding: ' ', recommendation: '', responsibility: '' }])).join(),
    /Enter each finding/,
  )
})

test('a specific indicator or pillar must be graded and included where it is used', () => {
  const own = (pillar, c) => set('PILLAR', [rule('A', 1, [c])], { pillar })
  const outcome = (subject, extra) => indicatorCondition('indicatorOutcome', { subject, operator: 'eq', value: 'F', members: [], ...extra })
  assert.deepEqual(setErrors(own('P1', outcome('Q2')), scope), [])
  assert.match(setErrors(own('P1', outcome('Q4')), scope).join(), /Q4 is not assessed/)
  // A pillar outside the framework keeps its rules unused, with a warning only.
  const unused = setIssues(own('P9', outcome('Q4')), scope)
  assert.deepEqual(unused.errors, [])
  assert.match(unused.warnings.join(), /P9 is not in this framework/)
  const overall = (c) => set('OVERALL', [rule('A', 1, [c])])
  assert.deepEqual(setErrors(overall(outcome('Q5', { scope: 'direct' })), scope), [])
  assert.match(setErrors(overall(outcome('Q1', { scope: 'direct' })), scope).join(), /Q1 is not assessed/)
  assert.deepEqual(setErrors(overall(outcome('Q1', { scope: 'all' })), scope), [])
  const grade = (subject) => pillarCondition('pillarGrade', { subject, operator: 'eq', value: 'A', members: [] })
  assert.deepEqual(setErrors(overall(grade('P2')), scope), [])
  assert.match(setErrors(overall(grade('P3')), scope).join(), /P3 is not graded/)
  // The editor flags the same problems on the condition itself.
  assert.equal(conditionProblem(outcome('Q2'), scope, 'PILLAR', 'P1'), '')
  assert.match(conditionProblem(outcome('Q4'), scope, 'PILLAR', 'P1'), /Q4 is not assessed/)
  assert.match(conditionProblem(outcome(null), scope, 'PILLAR', 'P1'), /is not assessed/)
  assert.equal(conditionProblem(outcome('Q4'), scope, 'PILLAR', 'P9'), '')
  assert.match(conditionProblem(grade('P3'), scope, 'OVERALL'), /P3 is not graded/)
})

test('unknown outcomes widen counts and percentages; not applicable leaves the denominator', () => {
  const ctx = p1({ Q1: 'F', Q2: 'UA', Q3: 'F' })
  assert.equal(truth(indicatorCondition('countMeet', { value: 2 }), ctx), true)
  assert.equal(truth(indicatorCondition('countMeet', { value: 3 }), ctx), null)
  assert.equal(truth(indicatorCondition('countMeet', { value: 4 }), ctx), false)
  assert.equal(truth(indicatorCondition('countMeet', { operator: 'lt', value: 2 }), ctx), false)
  assert.equal(truth(indicatorCondition('percentMeet', { value: 60 }), ctx), true)
  assert.equal(truth(indicatorCondition('percentMeet', { operator: 'eq', value: 100 }), ctx), null)
  assert.equal(truth(indicatorCondition('allMeet', { operator: 'eq', value: true }), ctx), null)
  assert.equal(observeCondition(indicatorCondition('countMeet'), ctx).observed, '2–3 of 3')
  // No result yet counts as unknown too.
  assert.equal(truth(indicatorCondition('countMeet', { value: 3 }), p1({ Q1: 'F', Q3: 'F' })), null)
  // A miss decides "all" whatever the unknowns.
  assert.equal(truth(indicatorCondition('allMeet', { operator: 'eq', value: true }), p1({ Q1: 'NF', Q2: 'UA', Q3: 'F' })), false)
  const na = p1({ Q1: 'F', Q2: 'NA', Q3: 'F' })
  assert.equal(truth(indicatorCondition('percentMeet', { operator: 'eq', value: 100 }), na), true)
  assert.equal(observeCondition(indicatorCondition('percentMeet', { value: 100 }), na).observed, '100% (2 of 2)')
  const ua = indicatorCondition('countMeet', { members: ['UA'], value: 1 })
  assert.equal(truth(ua, ctx), true)
  const complete = indicatorCondition('completeness', { members: undefined, value: 66.66 })
  assert.equal(truth(complete, ctx), true)
  assert.equal(truth({ ...complete, value: 66.67 }, ctx), false)
  assert.equal(observeCondition(complete, ctx).observed, '66.7% (2 of 3)')
})

test('percentages compare exactly at two decimals', () => {
  const ctx = p1({ Q1: 'F', Q2: 'NF', Q3: 'NF' })
  assert.equal(truth(indicatorCondition('percentMeet', { value: 33.33 }), ctx), true)
  assert.equal(truth(indicatorCondition('percentMeet', { value: 33.34 }), ctx), false)
  assert.equal(truth(indicatorCondition('percentMeet', { operator: 'le', value: 33.33 }), ctx), false)
  assert.equal(truth(indicatorCondition('percentMeet', { operator: 'ne', value: 33.33 }), ctx), true)
})

test('groups filter by classification and criticality; an empty group follows its setting', () => {
  const ctx = p1({ Q1: 'F', Q2: 'NF', Q3: 'NF' })
  assert.equal(truth(indicatorCondition('allMeet', { critical: true, operator: 'eq', value: true }), ctx), true)
  assert.equal(truth(indicatorCondition('countMeet', { classification: 'D', value: 1 }), ctx), false)
  const empty = (setting) => truth(indicatorCondition('allMeet', { classification: 'EN', operator: 'eq', value: true, empty: setting }), ctx)
  assert.equal(empty('unknown'), null)
  assert.equal(empty('true'), true)
  assert.equal(empty('false'), false)
  // All not applicable is an empty group too.
  assert.equal(truth(indicatorCondition('countMeet', { classification: 'D', empty: 'false' }), p1({ Q1: 'F', Q2: 'F', Q3: 'NA' })), false)
})

test('the first satisfied rule wins unless an earlier rule is undecided', () => {
  const s = set('PILLAR', [
    rule('C', 1, [indicatorCondition('countMeet', { members: ['NF'], value: 2 })]),
    rule('A', 2, [indicatorCondition('countMeet', { value: 2 })]),
    rule('B', 3, [indicatorCondition('countMeet', { value: 1 })]),
  ])
  const run = (o) => evaluateSet(s, p1(o), scope)
  const a = run({ Q1: 'F', Q2: 'F', Q3: 'NF' })
  assert.deepEqual([a.status, a.grade, a.code], ['GRADED', 'A', 'A'])
  assert.deepEqual(a.traces.map((t) => [t.grade, t.truth]), [['C', false], ['A', true]])
  const c = run({ Q1: 'NF', Q2: 'F', Q3: 'NF' })
  assert.deepEqual([c.status, c.grade], ['GRADED', 'C'])
  // Q2 unknown: Grade C might apply, so A cannot be given yet.
  const ud = run({ Q1: 'F', Q2: 'UA', Q3: 'NF' })
  assert.deepEqual([ud.status, ud.grade, ud.code], ['UNABLE_TO_DETERMINE', null, 'UD'])
  assert.match(ud.reason, /earlier in the execution priority/)
})

test('without a satisfied rule: fallback C, no match, or not applicable', () => {
  const rules = [rule('A', 1, [indicatorCondition('countMeet', { value: 3 })])]
  const none = evaluateSet(set('PILLAR', rules), p1({ Q1: 'F', Q2: 'NF', Q3: 'NF' }), scope)
  assert.deepEqual([none.status, none.grade, none.code], ['NO_MATCH', null, 'NM'])
  const c = evaluateSet(set('PILLAR', rules, { fallback: 'C' }), p1({ Q1: 'F', Q2: 'NF', Q3: 'NF' }), scope)
  assert.deepEqual([c.status, c.grade, c.code], ['GRADED', 'C', 'C'])
  const ud = evaluateSet(set('PILLAR', rules, { fallback: 'C' }), p1({ Q1: 'F', Q2: 'F', Q3: 'UA' }), scope)
  assert.equal(ud.status, 'UNABLE_TO_DETERMINE')
  const na = evaluateSet(set('PILLAR', rules, { fallback: 'C' }), p1({ Q1: 'NA', Q2: 'NA', Q3: 'NA' }), scope)
  assert.deepEqual([na.status, na.code], ['NOT_APPLICABLE', 'NA'])
})

test('AND and OR combine, AND first: a rule is met when every condition of any one group is met', () => {
  const e = indicatorCondition('allMeet', { classification: 'E', operator: 'eq', value: true })
  const core = indicatorCondition('allMeet', { classification: 'C', operator: 'eq', value: true, connector: 'or' })
  const d = indicatorCondition('allMeet', { classification: 'D', operator: 'eq', value: true, connector: 'and' })
  const mixed = rule('A', 1, [{ ...e, connector: null }, core, d], 'mixed')
  const s = set('PILLAR', [mixed])
  assert.deepEqual(setErrors(s, scope), [])
  assert.deepEqual(ruleGroups(mixed), [[0], [1, 2]])
  assert.match(ruleText(mixed, scope, 'PILLAR'), /^All Essential indicators fulfilled = Yes OR \(All Core .* AND All Developmental .*\)$/)
  const status = (o) => evaluateSet(s, p1(o), scope).status
  // E OR (C AND D). Read left to right, ((E OR C) AND D), the first case would not be met.
  assert.equal(status({ Q1: 'F', Q2: 'F', Q3: 'NF' }), 'GRADED')
  assert.equal(status({ Q1: 'NF', Q2: 'F', Q3: 'NF' }), 'NO_MATCH')
  assert.equal(status({ Q1: 'NF', Q2: 'F', Q3: 'F' }), 'GRADED')
  assert.equal(status({ Q1: 'NF', Q2: 'F', Q3: 'UA' }), 'UNABLE_TO_DETERMINE')
  assert.equal(status({ Q1: 'UA', Q2: 'F', Q3: 'F' }), 'GRADED')
  // Each join must be chosen, and only combined rules carry joins.
  const broken = (change) => {
    const copy = structuredClone(s)
    change(copy.rules[0])
    return setErrors(copy, scope).join()
  }
  assert.match(broken((r) => (r.conditions[2].connector = null)), /choose AND or OR/)
  assert.match(broken((r) => (r.conditions[0].connector = 'and')), /choose AND or OR/)
  assert.match(broken((r) => (r.join = 'all')), /only AND and OR combined/)
  // Stored canonically: joins that are all the same become All or Any.
  const clean = (r) => cleanConfig({ pillars: {}, sets: [set('PILLAR', [r])] }).sets[0].rules[0]
  assert.deepEqual(clean(mixed).conditions.map((c) => c.connector), [null, 'or', 'and'])
  assert.equal(clean(mixed).join, 'mixed')
  const sameJoins = { ...mixed, conditions: mixed.conditions.map((c, i) => ({ ...c, connector: i ? 'or' : null })) }
  assert.equal(clean(sameJoins).join, 'any')
  assert.ok(clean(sameJoins).conditions.every((c) => !('connector' in c)))
  assert.ok(clean({ ...mixed, join: 'all' }).conditions.every((c) => !('connector' in c)))
  assert.notEqual(criteriaText(s, scope, 'P1'), criteriaText(set('PILLAR', [clean({ ...mixed, join: 'all' })]), scope, 'P1'))
})

test('“At least N” needs N conditions met', () => {
  const conditions = [
    indicatorCondition('allMeet', { classification: 'E', operator: 'eq', value: true }),
    indicatorCondition('allMeet', { classification: 'C', operator: 'eq', value: true }),
    indicatorCondition('allMeet', { classification: 'D', operator: 'eq', value: true }),
  ]
  const s = set('PILLAR', [rule('A', 1, conditions, 'minimum', 2)])
  assert.deepEqual(setErrors(s, scope), [])
  const status = (o) => evaluateSet(s, p1(o), scope).status
  assert.equal(status({ Q1: 'F', Q2: 'F', Q3: 'NF' }), 'GRADED')
  assert.equal(status({ Q1: 'F', Q2: 'UA', Q3: 'NF' }), 'UNABLE_TO_DETERMINE')
  assert.equal(status({ Q1: 'F', Q2: 'NF', Q3: 'NF' }), 'NO_MATCH')
  assert.match(ruleText(s.rules[0], scope, 'PILLAR'), /^At least 2 of: All Essential indicators fulfilled = Yes; /)
})

test('overall grades use graded pillars included in the overall grade and direct indicators', () => {
  const s = set('OVERALL', [
    rule('A', 1, [
      pillarCondition('pillarsAll', { members: ['A', 'B'], operator: 'eq', value: true }),
      indicatorCondition('indicatorOutcome', { scope: 'direct', subject: 'Q5', operator: 'eq', value: 'F', members: [] }),
    ]),
    rule('B', 2, [pillarCondition('pillarsCount', { members: ['A', 'B'], value: 1 })]),
  ])
  assert.deepEqual(setErrors(s, scope), [])
  const run = (grades, o) => evaluateSet(s, overallContext(scope, new Map(Object.entries(grades)), outcomes(o)), scope)
  // P3 is not graded, so it does not count.
  assert.equal(run({ P1: 'A', P2: 'B', P3: 'C' }, { Q5: 'F' }).grade, 'A')
  assert.equal(run({ P1: 'A', P2: 'B' }, { Q5: 'NF' }).grade, 'B')
  // A missing pillar grade is unknown.
  assert.equal(run({ P1: 'A' }, { Q5: 'F' }).status, 'UNABLE_TO_DETERMINE')
  assert.equal(run({ P1: 'NA', P2: 'NA' }, { Q5: 'NA', Q7: 'NA' }).status, 'NOT_APPLICABLE')
  const scopeAll = gradationScope(catalog, { P2: { includeInOverall: false } })
  const ctx = overallContext(scopeAll, new Map([['P1', 'C'], ['P2', 'A'], ['P3', 'A']]), outcomes({}))
  assert.deepEqual(ctx.pillars.map((p) => p.id), ['P1', 'P3'])
  // The "all" scope reaches indicators used only through their pillar.
  assert.deepEqual(ctx.items.map((i) => i.id), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q7'])
  const direct = indicatorCondition('countMeet', { scope: 'direct', value: 0 })
  assert.equal(observeCondition(direct, ctx).observed, '0–2 of 2')
})

test('findings follow the result or a condition being met or not', () => {
  const failing = indicatorCondition('allMeet', { critical: true, operator: 'eq', value: true })
  const s = set('PILLAR', [rule('A', 1, [failing]), rule('B', 2, [indicatorCondition('countMeet', { value: 1 })])], {
    guidance: [
      { result: 'B', condition: null, expected: null, finding: 'Grade B finding', recommendation: 'Do more', responsibility: 'Convenor' },
      { result: null, condition: failing.key, expected: false, finding: 'Critical gap', recommendation: '', responsibility: '' },
      { result: 'A', condition: null, expected: null, finding: 'Grade A finding', recommendation: '', responsibility: '' },
    ],
  })
  assert.deepEqual(setErrors(s, scope), [])
  const r = evaluateSet(s, p1({ Q1: 'NF', Q2: 'F', Q3: 'F' }), scope)
  assert.equal(r.grade, 'B')
  assert.deepEqual(r.findings.map((f) => f.finding), ['Grade B finding', 'Critical gap'])
  assert.deepEqual(r.findings[0], { finding: 'Grade B finding', recommendation: 'Do more', responsibility: 'Convenor' })
})

test('pillars use their own rules, else the defaults, and report why they are not graded', () => {
  const defaults = set('PILLAR', [rule('B', 1, [indicatorCondition('countMeet', { value: 0 })])])
  const own = set('PILLAR', [rule('A', 1, [indicatorCondition('countMeet', { value: 0 })])], { pillar: 'P2' })
  const config = { sets: [defaults, own] }
  assert.equal(pillarRules(config, 'P1'), defaults)
  assert.equal(pillarRules(config, 'P2'), own)
  const known = outcomes({ Q1: 'F', Q2: 'F', Q3: 'F', Q4: 'F' })
  assert.equal(gradePillar(config, scope, 'P1', known).grade, 'B')
  assert.equal(gradePillar(config, scope, 'P2', known).grade, 'A')
  assert.equal(gradePillar(config, scope, 'P3', known).status, 'NOT_GRADED')
  assert.equal(gradePillar({ sets: [] }, scope, 'P1', known).status, 'NOT_GRADED')
  const broken = { sets: [set('PILLAR', [rule('A', 4, [indicatorCondition('countMeet')])])] }
  assert.equal(gradePillar(broken, scope, 'P1', known).status, 'CONFIGURATION_ERROR')
  assert.equal(gradeOverall(config, scope, new Map(), known).status, 'NOT_GRADED')
  assert.deepEqual(
    [['GRADED', 'B'], ['NOT_APPLICABLE', null], ['NOT_GRADED', null], ['NO_MATCH', null], ['UNABLE_TO_DETERMINE', null]].map(
      ([status, grade]) => pillarValue(status, grade),
    ),
    ['B', 'NA', null, 'UD', 'UD'],
  )
})

test('sample cases warn about rules never satisfied and cases no rule covers', () => {
  const s = set('PILLAR', [
    rule('A', 1, [indicatorCondition('countMeet', { value: 4 })]),
    rule('B', 2, [indicatorCondition('allMeet', { operator: 'eq', value: true })]),
  ])
  const { errors, warnings } = setIssues(s, scope, ['P1', 'P2'])
  assert.deepEqual(errors, [])
  assert.match(warnings.join('\n'), /Grade A rule was not satisfied/)
  assert.match(warnings.join('\n'), /matched no grade/)
  assert.doesNotMatch(warnings.join('\n'), /Grade B rule/)
  assert.deepEqual(setIssues({ ...s, fallback: 'C', rules: [s.rules[1]] }, scope, ['P1']).warnings, [])
  // The same rules always give the same warnings.
  assert.deepEqual(setIssues(s, scope, ['P1', 'P2']).warnings, warnings)
})

test('criteria text changes with the rules and with the indicators they read', () => {
  const s = set('PILLAR', [rule('A', 1, [indicatorCondition('countMeet', { value: 2, key: 'fixed' })])])
  const base = criteriaText(s, scope, 'P1')
  assert.equal(criteriaText(structuredClone(s), scope, 'P1'), base)
  assert.notEqual(criteriaText({ ...s, fallback: 'C' }, scope, 'P1'), base)
  const changed = structuredClone(catalog)
  changed.questions[1].indicator.classification = 'D'
  assert.notEqual(criteriaText(s, gradationScope(changed, { P3: { graded: false } }), 'P1'), base)
  // Indicators of another pillar do not change this pillar's criteria.
  const other = structuredClone(catalog)
  other.questions[3].indicator.critical = true
  assert.equal(criteriaText(s, gradationScope(other, { P3: { graded: false } }), 'P1'), base)
})

test('a configuration keeps only what it stores, and is checked as a whole', () => {
  const raw = {
    extra: true,
    pillars: { P2: { graded: true, includeInOverall: false, note: 'x' }, P1: { graded: false, includeInOverall: true } },
    sets: [
      {
        level: 'OVERALL', pillar: 'P1', fallback: 'NONE', id: 7,
        rules: [rule('A', 1, [pillarCondition('pillarsCount', { members: ['B', 'A'], scope: 'direct', classification: 'E', empty: undefined })], 'all', 3)],
      },
    ],
  }
  const clean = cleanConfig(raw)
  assert.deepEqual(Object.keys(clean.pillars), ['P1', 'P2'])
  assert.deepEqual(clean.pillars.P2, { graded: true, includeInOverall: false })
  const [overall] = clean.sets
  assert.equal(overall.pillar, null)
  assert.equal(overall.id, undefined)
  assert.deepEqual(overall.guidance, [])
  assert.equal(overall.rules[0].min, null)
  const [c] = overall.rules[0].conditions
  assert.deepEqual([c.members, c.scope, c.classification, c.critical, c.empty], [['A', 'B'], null, null, false, 'unknown'])
  assert.deepEqual(cleanConfig(clean), clean)

  const pillarSet = (pillar) => set('PILLAR', [rule('A', 1, [indicatorCondition('countMeet')])], { pillar })
  const config = cleanConfig({
    pillars: { P2: { graded: false, includeInOverall: true } },
    sets: [pillarSet('P1'), pillarSet('P2'), pillarSet('P1')],
  })
  const { errors, warnings } = configIssues(config, catalog, false)
  assert.match(errors.join(), /Rules for Pillar one: there can be only one/)
  assert.match(warnings.join('\n'), /Rules for Pillar two: the pillar is not graded/)
  assert.match(warnings.join('\n'), /Pillar Pillar three is graded but has no rules/)
  assert.match(warnings.join('\n'), /No overall rules/)
  assert.match(configIssues(cleanConfig({ pillars: { P1: { graded: 'yes' } }, sets: [] }), catalog).errors.join(), /Pillar P1: choose/)
  assert.deepEqual(configIssues(cleanConfig({}), catalog), { errors: [], warnings: [], scope: configIssues(cleanConfig({}), catalog).scope })
})

test('the chosen execution priority stays while it agrees with the rules', () => {
  const set = (...rules) => ({ rules: rules.map(([grade, priority]) => ({ grade, priority })) })
  assert.deepEqual(gradeOrder(set()), ['A', 'B', 'C'])
  // No rules yet: any order can be chosen.
  assert.deepEqual(gradeOrder(set(), 'CBA'), ['C', 'B', 'A'])
  // One rule: the free places follow the choice, not A, B, C order.
  assert.deepEqual(gradeOrder(set(['A', 2]), 'CAB'), ['C', 'A', 'B'])
  assert.deepEqual(gradeOrder(set(['A', 2])), ['B', 'A', 'C'])
  // A choice that no longer agrees with the stored places is not used.
  assert.deepEqual(gradeOrder(set(['A', 1]), 'CAB'), ['A', 'B', 'C'])
  assert.deepEqual(gradeOrder(set(['A', 3], ['B', 1], ['C', 2]), 'ABC'), ['B', 'C', 'A'])
  assert.deepEqual(gradeOrder(set(), 'XYZ'), ['A', 'B', 'C'])
})

test('a unit profile section is graded as a pillar, starting not graded and not counted in the overall grade', () => {
  const withProfile = {
    ...catalog,
    sections: [{ id: 'PR', kind: 'profile', label: { en: 'Unit profile' } }, ...catalog.sections, { id: 'R', kind: 'reflections', label: { en: 'Reflections' } }],
    questions: [
      { id: 'U1', section: 'PR', label: { en: 'Profile one' }, indicator: indicator('E') },
      { id: 'U2', section: 'PR', label: { en: 'Profile two' }, indicator: indicator('C', { pillarIncluded: false, overallIncluded: true }) },
      { id: 'R1', section: 'R', label: { en: 'Reflection' } },
      ...catalog.questions,
    ],
  }
  const off = gradationScope(withProfile, { P3: { graded: false } })
  // Existing pillars are unchanged; reflections are never graded.
  assert.deepEqual(off.pillars.map((p) => [p.id, p.kind, p.graded, p.includeInOverall, p.indicators]), [
    ['PR', 'profile', false, false, ['U1']],
    ['P1', 'pillar', true, true, ['Q1', 'Q2', 'Q3']],
    ['P2', 'pillar', true, true, ['Q4']],
    ['P3', 'pillar', false, true, ['Q7']],
  ])
  const base = set('PILLAR', [rule('A', 1, [indicatorCondition('countMeet')])], { fallback: 'C' })
  const overall = set('OVERALL', [rule('A', 1, [pillarCondition('pillarsCount', { members: ['A'], value: 3 })])], { fallback: 'C' })
  const config = { pillars: { P3: { graded: false } }, sets: [base, overall] }
  // Not graded: the profile has no grade and the overall grade counts the same pillars as before.
  assert.equal(gradePillar(config, off, 'PR', outcomes({ U1: 'F' })).status, 'NOT_GRADED')
  assert.deepEqual(overallContext(off, new Map(), new Map()).pillars.map((p) => p.id), ['P1', 'P2'])
  // Switched on, it is graded like any pillar and counts in the overall grade's pillar conditions.
  const on = gradationScope(withProfile, { P3: { graded: false }, PR: { graded: true, includeInOverall: true } })
  const profile = gradePillar({ ...config, pillars: { ...config.pillars, PR: { graded: true, includeInOverall: true } } }, on, 'PR', outcomes({ U1: 'F' }))
  assert.equal(profile.status, 'GRADED')
  assert.equal(profile.grade, 'A')
  const ctx = overallContext(on, new Map([['PR', 'A'], ['P1', 'A'], ['P2', 'A']]), new Map())
  assert.deepEqual(ctx.pillars.map((p) => p.id), ['PR', 'P1', 'P2'])
  assert.equal(gradeOverall(config, on, new Map([['PR', 'A'], ['P1', 'A'], ['P2', 'A']]), new Map()).grade, 'A')
  assert.equal(gradeOverall(config, off, new Map([['P1', 'A'], ['P2', 'A']]), new Map()).grade, 'C')
  // Graded but not counted in the overall grade.
  const alone = gradationScope(withProfile, { PR: { graded: true } })
  assert.deepEqual([alone.pillars[0].graded, alone.pillars[0].includeInOverall], [true, false])
})
