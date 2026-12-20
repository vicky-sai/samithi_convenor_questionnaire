import test from 'node:test'
import assert from 'node:assert/strict'
import { issue, limitPart, limitValue, materialize, total } from '../src/framework.js'
import { earlierLimitError, earlierLimits, limitName } from '../src/data/answer-limits.js'
import { itemUses } from '../src/data/dependencies.js'
import { validateCatalog } from '../server/definitions.js'

const en = (text) => ({ en: text })
const number = (id, extra) => ({ id, label: en(id), type: 'number', ...extra })
const counts = (g) => ({
  id: g, label: en(g), type: 'group', totalLabel: en(g + ' total'),
  fields: [number(g + '-actual'), number(g + '-active', { maxField: g + '-actual' })],
})
const groups = ['gents-senior', 'ladies-senior', 'gents-youth', 'ladies-youth']
// A membership question shaped like PR-03: inner single-record groups of counts, and a
// calculated field that adds the four Actual counts.
const membership = (extra = []) => ({
  id: 'members', label: en('Membership'), type: 'group', section: 'p',
  fields: [
    ...groups.map(counts),
    number('total-actual', { label: en('Total membership'), totalOf: groups.map((g) => g + '/' + g + '-actual') }),
    ...extra,
  ],
})
const catalog = (later = {}) => ({
  sections: [{ id: 'p', kind: 'pillar', label: en('Pillar') }],
  indicators: [],
  questions: [
    membership(),
    { id: 'rep', label: en('Repeat'), type: 'group', allowAddRecords: true, section: 'p',
      fields: [{ ...counts('inner') }] },
    {
      id: 'seva', label: en('Narayan Seva'), type: 'group', section: 'p',
      fields: [number('gents-senior', { maxField: 'members/total-actual', maxFields: ['members/gents-senior/gents-senior-actual'] })],
      ...later,
    },
  ],
})
const answers = {
  members: {
    'gents-senior': { 'gents-senior-actual': 10, 'gents-senior-active': 6 },
    'ladies-senior': { 'ladies-senior-actual': 20, 'ladies-senior-active': 9 },
    'gents-youth': { 'gents-youth-actual': 5, 'gents-youth-active': 2 },
    'ladies-youth': { 'ladies-youth-actual': 7, 'ladies-youth-active': 3 },
  },
}
const exceeds = 'This count exceeds its corresponding total.'

test('a total adds fields of the groups beside it by path', () => {
  assert.equal(total({ a: { b: 2 }, c: 3 }, ['a/b', 'c']), 5)
  assert.equal(total({ a: { b: 2 } }, ['a/b', 'a/x']), null)
  assert.equal(total({ a: [{ b: 2 }] }, ['a/b']), null)
  // Plain codes add as before.
  assert.equal(total({ a: 1, b: 2 }, ['a', 'b']), 3)
  assert.equal(total({}, []), null)
  const values = materialize(membership(), answers.members, {})
  assert.equal(values['total-actual'], 42)
  const partial = structuredClone(answers.members)
  delete partial['ladies-youth']['ladies-youth-actual']
  assert.equal(materialize(membership(), partial, {})['total-actual'], null)
})

test('limits read fields and totals inside inner groups of an earlier question', () => {
  const context = { answers: { members: materialize(membership(), answers.members, {}) }, questions: catalog().questions }
  assert.equal(limitValue('members/total-actual', {}, context), 42)
  assert.equal(limitValue('members/gents-youth/gents-youth-actual', {}, context), 5)
  assert.equal(limitValue('members/gents-youth/#total', {}, context), 7)
  assert.equal(limitValue('members/gents-youth/missing', {}, context), undefined)
  assert.equal(limitValue('members/gents-youth/gents-youth-actual/x', {}, context), undefined)
  assert.equal(limitValue('rep/inner/inner-actual', {}, { answers: { rep: [{}] }, questions: context.questions }), undefined)
  assert.equal(limitPart(catalog().questions[1], ['inner', 'inner-actual']), null)
})

test('an answer above a nested limit is refused', () => {
  const seva = catalog().questions[2]
  const context = { answers: { members: materialize(membership(), answers.members, {}) }, questions: catalog().questions }
  const check = (value) => issue(seva, { 'gents-senior': value }, {}, context.answers, true, context)
  assert.equal(check(10), '')
  assert.equal(check(11), 'gents-senior — ' + exceeds)
  // A total of 42 alone would allow 30.
  const loose = { ...seva, fields: [number('gents-senior', { maxField: 'members/total-actual' })] }
  assert.equal(issue(loose, { 'gents-senior': 30 }, {}, context.answers, true, context), '')
  assert.equal(issue(loose, { 'gents-senior': 43 }, {}, context.answers, true, context), 'gents-senior — ' + exceeds)
})

test('the editor offers fields and totals of inner groups, not of lists', () => {
  const [members, rep] = catalog().questions
  const ids = earlierLimits('number', [members, rep], true).map((o) => o.id)
  assert.deepEqual(ids, [
    'members/gents-senior/gents-senior-actual', 'members/gents-senior/gents-senior-active', 'members/gents-senior/#total',
    'members/ladies-senior/ladies-senior-actual', 'members/ladies-senior/ladies-senior-active', 'members/ladies-senior/#total',
    'members/gents-youth/gents-youth-actual', 'members/gents-youth/gents-youth-active', 'members/gents-youth/#total',
    'members/ladies-youth/ladies-youth-actual', 'members/ladies-youth/ladies-youth-active', 'members/ladies-youth/#total',
    'members/total-actual',
  ])
  const inner = earlierLimits('number', [members], false).find((o) => o.id === 'members/gents-youth/gents-youth-actual')
  assert.deepEqual(inner.groups.map((g) => g.id), ['gents-youth'])
  assert.equal(earlierLimits('date', [members], false).length, 0)
})

test('nested limits are named through their groups', () => {
  const questions = catalog().questions
  const text = (v) => (typeof v === 'string' ? v : v?.en || '')
  assert.equal(limitName('members/total-actual', [], questions, text), 'members · Total membership')
  assert.equal(limitName('members/gents-youth/gents-youth-actual', [], questions, text), 'members · gents-youth · gents-youth-actual')
  assert.equal(limitName('members/gents-youth/#total', [], questions, text), 'members · gents-youth · gents-youth total')
  assert.equal(limitName('members/gone/field', [], questions, text), 'members · gone · field')
})

test('nested limits are checked when the catalogue is saved', () => {
  const [members, rep] = catalog().questions
  const number = { id: 'x', type: 'number' }
  assert.equal(earlierLimitError(number, 'members/gents-youth/gents-youth-actual', [members]), '')
  assert.equal(earlierLimitError(number, 'members/gents-youth/#total', [members]), '')
  assert.match(earlierLimitError(number, 'members/gents-youth/nope', [members]), /not one of its fields/)
  assert.match(earlierLimitError(number, 'members/nope/x', [members]), /not one of its fields/)
  assert.match(earlierLimitError(number, 'rep/inner/inner-actual', [rep]), /Use a single-record group/)
  assert.match(earlierLimitError({ id: 'd', type: 'date' }, 'members/gents-youth/gents-youth-actual', [members]), /is not a date/)
  assert.doesNotThrow(() => validateCatalog(catalog()))
  const badTotal = catalog()
  badTotal.questions[0].fields.find((f) => f.id === 'total-actual').totalOf.push('gents-senior/nope')
  assert.throws(() => validateCatalog(badTotal), /Choose fields to add together for total-actual\. gents-senior · nope/)
  const badLimit = catalog({})
  badLimit.questions[2].fields[0].maxField = 'members/gents-youth/nope'
  assert.throws(() => validateCatalog(badLimit), /not one of its fields/)
})

test('a field used by a nested limit or total is not removed unnoticed', () => {
  const c = catalog()
  const places = (target) => itemUses(c, target).map((u) => u.where)
  assert.deepEqual(places({ question: 'members', fields: ['gents-senior', 'gents-senior-actual'] }),
    ['the limits of gents-senior-active in members', 'the limits of Total membership in members', 'the limits of seva'])
  assert.deepEqual(places({ question: 'members', fields: ['ladies-youth'] }),
    ['the limits of Total membership in members'])
  assert.deepEqual(places({ question: 'members', fields: ['total-actual'] }), ['the limits of seva'])
  assert.deepEqual(places({ question: 'members', fields: ['ladies-youth', 'ladies-youth-active'] }), [])
})

// A group of totals beside the four groups, as an admin sets it up: Gents total and Ladies
// total add counts of the groups beside their own group, and Total membership adds both.
const totals = {
  id: 'totals', label: en('Total membership'), type: 'group',
  fields: [
    number('gents-total', { label: en('Gents total'),
      totalOf: ['../gents-senior/gents-senior-actual', '../gents-youth/gents-youth-actual'] }),
    number('ladies-total', { label: en('Ladies total'),
      totalOf: ['../ladies-senior/ladies-senior-actual', '../ladies-youth/ladies-youth-actual'] }),
    number('total-membership', { label: en('Total membership'), totalOf: ['gents-total', 'ladies-total'] }),
  ],
}
const withTotals = (later = {}) => {
  const c = catalog(later)
  c.questions[0] = membership([structuredClone(totals)])
  c.questions[2].fields[0].maxField = 'members/totals/total-membership'
  return c
}

test('a total in a group adds counts of the groups beside it', () => {
  const values = materialize(withTotals().questions[0], answers.members, {})
  assert.deepEqual(values.totals, { 'gents-total': 15, 'ladies-total': 27, 'total-membership': 42 })
  // The form shows the inner group from its own row, with the rows around it.
  const inner = materialize(totals, values.totals, {}, values)
  assert.deepEqual(inner, values.totals)
  // Without the rows around it, the codes reach nothing, and a plain code still reads its own row.
  assert.equal(total({ a: 1 }, ['../a']), null)
  assert.equal(total({ a: 1 }, ['../a'], [{ a: 2 }]), 2)
  assert.equal(total({}, ['../../g/x'], [{}, { g: { x: 3 } }]), 3)
  // A list of records keeps its own rows.
  const rows = materialize({ id: 'r', type: 'records', fields: [number('n'), { ...number('t'), totalOf: ['../n'] }] },
    [{ n: 1 }], {}, { n: 9 })
  assert.deepEqual(rows, [{ n: 1, t: null }])
})

test('later questions are limited by a total in the group of totals', () => {
  const c = withTotals()
  const members = materialize(c.questions[0], answers.members, {})
  const context = { answers: { members }, questions: c.questions }
  assert.equal(limitValue('members/totals/total-membership', {}, context), 42)
  assert.equal(limitValue('members/totals/gents-total', {}, context), 15)
  const seva = c.questions[2]
  const check = (value) => issue(seva, { 'gents-senior': value }, {}, context.answers, true, context)
  assert.equal(check(10), '')
  assert.equal(check(11), 'gents-senior — ' + exceeds)
  assert.ok(earlierLimits('number', [c.questions[0]], true).some((o) => o.id === 'members/totals/total-membership'))
  const text = (v) => (typeof v === 'string' ? v : v?.en || '')
  assert.equal(limitName('members/totals/total-membership', [], c.questions, text), 'members · Total membership · Total membership')
})

test('saving checks the codes a total in a group adds', () => {
  assert.doesNotThrow(() => validateCatalog(withTotals()))
  const change = (codes) => {
    const c = withTotals()
    c.questions[0].fields.at(-1).fields[0].totalOf = codes
    return () => validateCatalog(c)
  }
  assert.throws(change(['../gents-senior/nope']), /Choose fields to add together for gents-total\. gents-senior · nope is not a number field before its group/)
  assert.throws(change(['../../gents-senior/gents-senior-actual']), /is not a number field before its group/)
  // The total line of a group is not a field to add.
  assert.throws(change(['../gents-senior/#total']), /is not a number field before its group/)
  // A field of the group itself is named plainly, not with ../.
  assert.throws(change(['../gents-total']), /is not a number field before its group/)
  // A field after its group is not added, as the form would not have it yet.
  const late = withTotals()
  late.questions[0].fields.push(number('late'))
  late.questions[0].fields.at(-2).fields[0].totalOf = ['../late']
  assert.throws(() => validateCatalog(late), /late is not a number field before its group/)
  // A record's own fields cannot reach outside the record.
  const listed = catalog()
  listed.questions[0] = membership([{ id: 'list', label: en('List'), type: 'records',
    fields: [{ ...number('t'), totalOf: ['../gents-senior/gents-senior-actual'] }] }])
  assert.throws(() => validateCatalog(listed), /is not a number field before its group/)
})

test('a count added by a total in another group is not removed unnoticed', () => {
  const c = withTotals()
  const places = (target) => itemUses(c, target).map((u) => u.where)
  assert.deepEqual(places({ question: 'members', fields: ['gents-youth', 'gents-youth-actual'] }),
    ['the limits of gents-youth-active in members', 'the limits of Total membership in members', 'the limits of Gents total in members'])
  assert.deepEqual(places({ question: 'members', fields: ['ladies-youth'] }),
    ['the limits of Total membership in members', 'the limits of Ladies total in members'])
  assert.deepEqual(places({ question: 'members', fields: ['totals', 'gents-total'] }),
    ['the limits of Total membership in members'])
  assert.deepEqual(places({ question: 'members', fields: ['totals', 'total-membership'] }), ['the limits of seva'])
  assert.deepEqual(places({ question: 'members', fields: ['totals'] }), ['the limits of seva'])
})
