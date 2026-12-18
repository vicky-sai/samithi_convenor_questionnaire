// A new answer option added on an in-progress cycle: which questions can take one, how a
// request is checked, what happens to each working draft, and when the cycle has to keep it
// switched off. Adding one to a cycle is covered with a test database in portal.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import { brokenRules, commonTargets, draftPlan, optionRequest, optionTargets, requestedCategories } from '../server/cycle-options.js'
import { validateCycleQuestions } from '../server/cycle-questionnaire.js'
import { defaultIndicatorSettings } from '../src/data/cycle-questionnaire.js'

const option = { question: 'FV-01a', path: [], option: 'twice-a-month', label: 'Twice a month' }
const added = (catalog, active = true) => {
  const copy = structuredClone(catalog)
  copy.questions.find((x) => x.id === 'FV-01a').options.push({ id: 'twice-a-month', label: { en: 'Twice a month' }, active, categoryEnabled: true })
  return copy
}
// FV-01a with a fulfilment rule that gives each answer an outcome.
function mapped() {
  const catalog = structuredClone(baseline)
  const q = catalog.questions.find((x) => x.id === 'FV-01a')
  q.indicator = { ...defaultIndicatorSettings, questions: [], dataPoints: [], inputLinks: {}, responseInput: { active: true, source: 'confirmed' } }
  q.indicator.assessmentRule = {
    primary: 'self', method: 'direct', gateFailure: 'NF', groups: {}, findings: [],
    mapping: q.options.map((o) => ({ option: o.id, outcome: 'F' })),
  }
  return catalog
}

test('choice questions and parts with options of their own can take a new option, each with its pillar', () => {
  const targets = optionTargets(baseline)
  const plain = targets.find((t) => t.question === 'FV-01a' && !t.path.length)
  assert.ok(plain)
  assert.ok(plain.options.some((o) => o.id === 'daily'))
  // Each names its pillar or section, for finding it by pillar.
  assert.equal(plain.section, baseline.questions.find((x) => x.id === 'FV-01a').section)
  assert.ok(plain.sectionName)
  assert.ok(targets.some((t) => t.path.length && t.field), 'parts of a record or group')
  for (const t of targets) {
    const q = baseline.questions.find((x) => x.id === t.question)
    assert.notEqual(q.sourceMode, 'backend', t.question)
  }
  const listed = structuredClone(baseline)
  const q = listed.questions.find((x) => x.id === 'FV-01a')
  q.optionsSource = 'activityMasters.spiritual'
  assert.ok(!optionTargets(listed).some((t) => t.question === 'FV-01a' && !t.path.length), 'not a Sai Connect list')
  q.active = false
  delete q.optionsSource
  assert.ok(!optionTargets(listed).some((t) => t.question === 'FV-01a'), 'not a switched-off question')
})

test('a request needs a question, a valid code and English wording', () => {
  assert.deepEqual(optionRequest({ ...option, label: '  Twice a month ' }), option)
  assert.deepEqual(optionRequest({ question: 'X', option: 'a', label: 'A', path: ['f'] }).path, ['f'])
  for (const bad of [{}, { ...option, path: [1] }, { ...option, option: '-x' }, { ...option, option: 'a b' }, { ...option, option: '__proto__' },
    { ...option, label: ' ' }, { ...option, label: 'x'.repeat(501) }])
    assert.throws(() => optionRequest(bad), (e) => e.status === 400)
})

test('each working draft gets the option, gets it switched off, or is skipped with a reason', () => {
  assert.deepEqual(draftPlan(baseline, option), { action: 'add' })
  assert.deepEqual(draftPlan(mapped(), option), { action: 'off', reason: 'the fulfilment rule of FV-01a needs an outcome for it' })
  assert.match(draftPlan(baseline, { ...option, question: 'XX-01' }).reason, /does not have XX-01/)
  assert.match(draftPlan(baseline, { ...option, path: ['missing'] }).reason, /does not have that part of FV-01a/)
  assert.match(draftPlan(baseline, { ...option, option: 'daily' }).reason, /already has an answer option with the code daily/)
  const listed = structuredClone(baseline)
  listed.questions.find((x) => x.id === 'FV-01a').optionsSource = 'activityMasters.spiritual'
  assert.match(draftPlan(listed, option).reason, /Sai Connect list/)
  // Only rules the option would break count; one already invalid is the draft's own business.
  assert.deepEqual(brokenRules(mapped(), added(mapped())), ['FV-01a'])
  assert.deepEqual(brokenRules(mapped(), added(mapped(), false)), [])
  assert.deepEqual(brokenRules(added(mapped()), added(mapped())), [])
})

test('a cycle whose rule gives every answer an outcome is valid with the option only when it is switched off', () => {
  const valid = (catalog, rules = {}) => {
    try {
      validateCycleQuestions(catalog, rules, true)
      return ''
    } catch (e) {
      return e.message
    }
  }
  assert.equal(valid(added(baseline)), '')
  assert.equal(valid(mapped()), '')
  assert.match(valid(added(mapped())), /FV-01a · Map every available answer option/)
  assert.equal(valid(added(mapped()), { 'FV-01a': { choices: [{ path: [], disabled: ['twice-a-month'] }] } }), '')
})

test('an option can be added for several unit categories, with the questions they all have', () => {
  assert.deepEqual(requestedCategories({}), [])
  assert.deepEqual(requestedCategories({ category: 'samithi' }), ['samithi'])
  assert.deepEqual(requestedCategories({ categories: ['samithi', 'bhajan-mandali'] }), ['samithi', 'bhajan-mandali'])
  for (const bad of [{ categories: ['samithi', 'samithi'] }, { categories: [1] }, { categories: [''] }, { category: '' }])
    assert.throws(() => requestedCategories(bad), (e) => e.status === 400)
  // One version for both categories: the same questions.
  assert.deepEqual(commonTargets([baseline, baseline]), optionTargets(baseline))
  // Two versions: only questions both have, and a code used in either counts as taken.
  const other = structuredClone(baseline)
  other.questions = other.questions.filter((x) => x.id !== 'FV-01a')
  other.questions.find((x) => x.id === 'FV-02a').options.push({ id: 'extra', label: { en: 'Extra' }, active: true })
  const common = commonTargets([baseline, other])
  assert.ok(!common.some((t) => t.question === 'FV-01a'))
  assert.ok(common.find((t) => t.question === 'FV-02a' && !t.path.length).options.some((o) => o.id === 'extra'))
  assert.equal(common.length, optionTargets(baseline).length - 1)
})
