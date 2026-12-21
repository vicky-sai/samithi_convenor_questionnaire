// Answer limits changed on an in-progress cycle: which answers have limits, what can set a
// maximum, how a request and new limits are checked, which saved answers the new limits
// refuse, and what happens to each working draft.
import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import { validateCatalog } from '../server/definitions.js'
import {
  brokenAnswer,
  changedLimits,
  draftLimitPlan,
  limitChoices,
  limitRequest,
  limitSettingsError,
  limitTargets,
  nextLimits,
  withLimits,
} from '../server/cycle-limits.js'
import { limitKeys, limitSettings } from '../src/data/limit-settings.js'
import { bindSources } from '../src/framework.js'

const form = (answers) => ({ answers, source: null })
const bound = (catalog) => bindSources(catalog, null)
const multi = () => {
  const target = limitTargets(baseline).find((t) => t.type === 'multi' && !t.path.length)
  const q = baseline.questions.find((x) => x.id === target.question)
  return { id: q.id, choices: q.options.filter((o) => o.active !== false && !o.exclusive).map((o) => o.id) }
}

test('numbers, decimals, dates and multi-select answers have limits, also inside groups and records', () => {
  const targets = limitTargets(baseline)
  assert.ok(targets.some((t) => t.question === 'PR-ESTABLISHED' && !t.path.length && t.type === 'number'))
  const field = targets.find((t) => t.question === 'PR-SEVADAL' && t.path.join('/') === 'trainedActive')
  assert.equal(field.type, 'number')
  assert.ok(field.field && field.sectionName)
  assert.ok(targets.some((t) => t.question === 'PR-MULTIPLE' && t.path.join('/') === 'positions' && t.type === 'multi'))
  for (const t of targets) assert.ok(limitKeys(t.type).length, t.question)
  const off = structuredClone(baseline)
  off.questions.find((x) => x.id === 'PR-ESTABLISHED').active = false
  off.questions.find((x) => x.id === 'PR-SEVADAL').fields.find((f) => f.id === 'trainedActive').active = false
  const left = limitTargets(off)
  assert.ok(!left.some((t) => t.question === 'PR-ESTABLISHED'), 'not a switched-off question')
  assert.ok(!left.some((t) => t.question === 'PR-SEVADAL' && t.path.join('/') === 'trainedActive'), 'not a switched-off field')
})

test('only earlier answers can set a maximum, as the question editor offers them', () => {
  const inGroup = limitChoices(baseline, 'PR-SEVADAL', ['trainedActive']).map((c) => c.id)
  assert.ok(inGroup.includes('trainedActual') && inGroup.includes('totalActive'), 'fields of the same group')
  assert.ok(!inGroup.includes('trainedActive'), 'not itself')
  assert.ok(inGroup.includes('PR-MEMBERSHIP/gentsSeniorActual'), 'a field of an earlier single-record group')
  const top = limitChoices(baseline, 'PR-BV-NONDEVOTEE', []).map((c) => c.id)
  assert.ok(top.includes('PR-BV-DISTINCT') && top.includes('PR-ESTABLISHED'), 'earlier questions')
  assert.ok(!top.includes('PR-BV-NONDEVOTEE'))
  assert.ok(!limitChoices(baseline, 'PR-ESTABLISHED', []).some((c) => c.id === 'PR-BV-DISTINCT'), 'not a later question')
  assert.ok(!top.some((c) => c.startsWith('PR-BV-COUNTS/')), 'not a list of records')
  assert.deepEqual(limitChoices(baseline, multi().id, []), [], 'a multi-select answer has no maximum answer')
})

test('a request names a question and only limit settings, and blank values remove a limit', () => {
  assert.deepEqual(limitRequest({ question: 'Q', settings: { max: 2 } }), { question: 'Q', path: [], settings: { max: 2 } })
  assert.deepEqual(limitRequest({ question: 'Q', path: ['f'] }, false), { question: 'Q', path: ['f'] })
  for (const bad of [{}, { question: 'Q' }, { question: 'Q', settings: {} }, { question: 'Q', settings: { label: 'x' } },
    { question: 'Q', path: [1], settings: { max: 1 } }, { question: '', settings: { max: 1 } }])
    assert.throws(() => limitRequest(bad), (e) => e.status === 400)
  assert.deepEqual(nextLimits('number', { min: 0, maxField: 'a' }, { maxField: null, max: 5 }), { min: 0, max: 5 })
  assert.deepEqual(nextLimits('number', { maxFields: ['a'] }, { maxFields: [] }), {})
  assert.throws(() => nextLimits('multi', {}, { maxField: 'a' }), (e) => e.status === 400)
  assert.throws(() => nextLimits('date', {}, { min: 1 }), (e) => e.status === 400)
  assert.deepEqual(changedLimits('number', { min: 0, max: 5 }, { min: 0, maxField: 'a' }), { max: undefined, maxField: 'a' })
})

test('new limits are checked as saving a draft checks them', () => {
  const cases = [
    ['PR-SEVADAL', ['trainedActive'], { min: 0, maxField: 'trainedActual', maxFields: ['totalActive'] }],
    ['PR-SEVADAL', ['trainedActive'], { min: 0, maxField: 'totalSai' }],
    ['PR-SEVADAL', ['trainedActive'], { min: 0, maxField: 'missing' }],
    ['PR-BV-NONDEVOTEE', [], { min: 0, maxField: 'PR-BV-DISTINCT' }],
    ['PR-BV-NONDEVOTEE', [], { min: 0, maxFields: ['PR-MEMBERSHIP/totalActual'] }],
    ['PR-ESTABLISHED', [], { min: 1, maxField: 'PR-BV-DISTINCT' }],
    ['PR-BV-DISTINCT', [], { min: 5, max: 2 }],
    ['PR-BV-DISTINCT', [], { min: 0, max: 40 }],
    ['PR-BV-DISTINCT', [], { maxField: 'PR-BV-COUNTS/boys' }],
    ['PR-MULTIPLE', ['positions'], { min: 3, max: 2 }],
    ['PR-MULTIPLE', ['positions'], { min: 1, max: 2 }],
    [multi().id, [], { min: 1.5 }],
    [multi().id, [], { max: 0 }],
  ]
  for (const [question, path, settings] of cases) {
    const error = limitSettingsError(baseline, question, path, settings)
    let saved = ''
    try {
      validateCatalog(withLimits(baseline, question, path, settings), baseline)
    } catch (e) {
      saved = e.message
    }
    assert.equal(Boolean(error), Boolean(saved), question + ' ' + JSON.stringify(settings) + ': ' + (error || saved))
  }
  // Publishing's check too: a multi-select answer cannot need more choices than it has.
  const { id, choices } = multi()
  assert.match(limitSettingsError(baseline, id, [], { min: choices.length + 1 }), /lower the minimum selections/)
  assert.equal(limitSettingsError(baseline, id, [], { min: choices.length }), '')
})

test('only answers the old limits accepted and the new ones refuse are affected', () => {
  const before = bound(baseline)
  const max40 = bound(withLimits(baseline, 'PR-BV-DISTINCT', [], { min: 0, max: 40 }))
  assert.equal(brokenAnswer(before, max40, 'PR-BV-DISTINCT', form({ 'PR-BV-DISTINCT': 50 })), true)
  assert.equal(brokenAnswer(before, max40, 'PR-BV-DISTINCT', form({ 'PR-BV-DISTINCT': 40 })), false)
  assert.equal(brokenAnswer(before, max40, 'PR-BV-DISTINCT', form({ 'PR-BV-DISTINCT': { unknown: true } })), false, 'I don’t know')
  assert.equal(brokenAnswer(before, max40, 'PR-BV-DISTINCT', form({})), false, 'unanswered')
  // A field of a group limited by another field of the group, even before the group is complete.
  const sevadal = bound(withLimits(baseline, 'PR-SEVADAL', ['totalActual'], { min: 0, maxField: 'totalSai' }))
  assert.equal(brokenAnswer(before, sevadal, 'PR-SEVADAL', form({ 'PR-SEVADAL': { totalSai: 5, totalActual: 9 } })), true)
  assert.equal(brokenAnswer(before, sevadal, 'PR-SEVADAL', form({ 'PR-SEVADAL': { totalSai: 10, totalActual: 9 } })), false)
  // A maximum read from an earlier answer applies only when that answer is given.
  const earlier = bound(withLimits(baseline, 'PR-BV-NONDEVOTEE', [], { min: 0, maxField: 'PR-BV-DISTINCT' }))
  assert.equal(brokenAnswer(before, earlier, 'PR-BV-NONDEVOTEE', form({ 'PR-BV-DISTINCT': 4, 'PR-BV-NONDEVOTEE': 6 })), true)
  assert.equal(brokenAnswer(before, earlier, 'PR-BV-NONDEVOTEE', form({ 'PR-BV-NONDEVOTEE': 6 })), false)
  // Multi-select: too few for a new minimum, or too many for a new maximum.
  const { id, choices } = multi()
  const min2 = bound(withLimits(baseline, id, [], { min: 2 }))
  const max2 = bound(withLimits(baseline, id, [], { max: 2 }))
  assert.equal(brokenAnswer(before, min2, id, form({ [id]: choices.slice(0, 1) })), true)
  assert.equal(brokenAnswer(before, min2, id, form({ [id]: choices.slice(0, 2) })), false)
  assert.equal(brokenAnswer(before, max2, id, form({ [id]: choices.slice(0, 3) })), true)
  assert.equal(brokenAnswer(before, max2, id, form({ [id]: choices.slice(0, 2) })), false)
  // Looser limits refuse nothing.
  assert.equal(brokenAnswer(max40, before, 'PR-BV-DISTINCT', form({ 'PR-BV-DISTINCT': 30 })), false)
})

test('each working draft gets the changed limits, already has them, keeps its own, or is skipped', () => {
  const before = { min: 0 }
  const next = { min: 0, max: 40 }
  assert.deepEqual(draftLimitPlan(baseline, 'PR-BV-DISTINCT', [], 'number', before, next), { action: 'copy', set: { max: 40 } })
  const has = withLimits(baseline, 'PR-BV-DISTINCT', [], next)
  assert.equal(draftLimitPlan(has, 'PR-BV-DISTINCT', [], 'number', before, next).action, 'same')
  const own = withLimits(baseline, 'PR-BV-DISTINCT', [], { min: 0, max: 30 })
  assert.deepEqual(draftLimitPlan(own, 'PR-BV-DISTINCT', [], 'number', before, next),
    { action: 'skip', reason: 'it keeps its own Maximum value' })
  // Only the changed limits are copied: the draft's own other limits stay.
  const mixed = withLimits(baseline, 'PR-BV-DISTINCT', [], { min: 3 })
  assert.deepEqual(draftLimitPlan(mixed, 'PR-BV-DISTINCT', [], 'number', before, next), { action: 'copy', set: { max: 40 } })
  const removed = structuredClone(baseline)
  removed.questions = removed.questions.filter((x) => x.id !== 'PR-BV-DISTINCT')
  assert.equal(draftLimitPlan(removed, 'PR-BV-DISTINCT', [], 'number', before, next).action, 'skip')
  // A maximum the draft cannot read is not copied.
  const moved = structuredClone(baseline)
  moved.questions = moved.questions.filter((x) => x.id !== 'PR-BV-DISTINCT')
  const plan = draftLimitPlan(moved, 'PR-BV-NONDEVOTEE', [], 'number', { min: 0 }, { min: 0, maxField: 'PR-BV-DISTINCT' })
  assert.equal(plan.action, 'skip')
  assert.ok(plan.reason)
  assert.deepEqual(limitSettings(baseline.questions.find((x) => x.id === 'PR-BV-DISTINCT')), { min: 0 })
})
