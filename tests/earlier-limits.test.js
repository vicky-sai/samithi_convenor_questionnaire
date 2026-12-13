import test from 'node:test'
import assert from 'node:assert/strict'
import { issue, limitReference, limitValue, progress, recordIssue } from '../src/framework.js'
import { earlierLimits, limitCodes, limitName, limitQuestions } from '../src/data/answer-limits.js'
import { validateCatalog } from '../server/definitions.js'

const en = (text) => ({ en: text })
const number = (id, extra) => ({ id, label: en(id), type: 'number', ...extra })
// Questions in order: three limit sources, two that cannot be sources, then the
// questions whose limits read them.
const catalog = () => ({
  sections: [{ id: 'p', kind: 'pillar', label: en('Pillar') }],
  indicators: [],
  questions: [
    { ...number('members'), section: 'p' },
    { id: 'start', label: en('Start'), type: 'date', section: 'p' },
    {
      id: 'team', label: en('Team'), type: 'group', section: 'p', totalLabel: en('Total'),
      fields: [number('adults'), number('youth')],
    },
    { id: 'list', label: en('List'), type: 'records', section: 'p', fields: [number('count')] },
    { id: 'rep', label: en('Repeat'), type: 'group', allowAddRecords: true, section: 'p', fields: [number('n')] },
    { ...number('attended', { maxField: 'team/#total', maxFields: ['team/adults'] }), section: 'p' },
    {
      id: 'detail', label: en('Detail'), type: 'group', section: 'p',
      fields: [
        number('present', { maxField: 'members/#answer', maxFields: ['team/youth', 'other'] }),
        number('other'),
        { id: 'held', label: en('Held'), type: 'date', maxField: 'start/#answer' },
      ],
    },
    {
      id: 'rows', label: en('Rows'), type: 'records', section: 'p',
      fields: [number('seen', { maxField: 'team/#total' })],
    },
  ],
})
const form = (answers) => ({ answers, questions: catalog().questions })
const question = (id) => catalog().questions.find((q) => q.id === id)
const exceeds = 'This count exceeds its corresponding total.'

test('a limit code names its own scope or part of an earlier question', () => {
  assert.deepEqual(limitReference('members'), { id: 'members' })
  assert.deepEqual(limitReference('team/adults'), { question: 'team', part: 'adults' })
  assert.deepEqual(limitReference('team/#total'), { question: 'team', part: '#total' })
  assert.equal(limitReference(''), null)
  assert.equal(limitReference(undefined), null)
})

test('limits read fields, totals and whole answers of earlier questions', () => {
  const context = form({ members: 5, start: '2026-01-15', team: { adults: 7, youth: 3 },
    list: [{ count: 1 }], rep: [{ n: 1 }] })
  assert.equal(limitValue('team/adults', {}, context), 7)
  assert.equal(limitValue('team/#total', {}, context), 10)
  assert.equal(limitValue('members/#answer', {}, context), 5)
  assert.equal(limitValue('other', { other: 4 }, context), 4)
  // Lists of records give no single value.
  assert.equal(limitValue('list/count', {}, context), undefined)
  assert.equal(limitValue('rep/n', {}, context), undefined)
  // A total needs every field answered, as on the form.
  assert.equal(limitValue('team/#total', {}, form({ team: { adults: 7 } })), undefined)
  assert.equal(limitValue('team/missing', {}, context), undefined)
})

test('a question is checked against an earlier group field and total', () => {
  const q = question('attended')
  const context = form({ team: { adults: 7, youth: 3 } })
  assert.equal(issue(q, 7, {}, context.answers, true, context), '')
  // Above the Adults field, though within the total.
  assert.equal(issue(q, 8, {}, context.answers, true, context), exceeds)
  assert.equal(issue(q, 11, {}, context.answers, true, context), exceeds)
  // Unanswered and "I don't know" limits do not apply.
  for (const team of [undefined, { unknown: true }]) {
    const open = form({ team })
    assert.equal(issue(q, 50, {}, open.answers, true, open), '')
  }
})

test('a field in a group is checked against earlier questions and its own fields', () => {
  const q = question('detail')
  const context = form({ members: 5, start: '2026-01-15', team: { adults: 7, youth: 3 } })
  const check = (value) => issue(q, value, {}, context.answers, true, context)
  assert.equal(check({ present: 3, other: 3, held: '2026-01-15' }), '')
  assert.equal(check({ present: 6, other: 9, held: '2026-01-15' }), 'present — ' + exceeds)
  assert.equal(check({ present: 3, other: 2, held: '2026-01-15' }), 'present — ' + exceeds)
  assert.equal(check({ present: 2, other: 9, held: '2026-01-16' }),
    'Held — This date exceeds its corresponding limit.')
  // Without the earlier answers only the field's own group applies, as before.
  assert.equal(issue(q, { present: 6, other: 9, held: '2026-01-16' }, {}, {}), '')
})

test('each record of a list is checked against an earlier total', () => {
  const q = question('rows')
  const context = form({ team: { adults: 7, youth: 3 } })
  assert.equal(issue(q, [{ seen: 10 }, { seen: 11 }], {}, context.answers, true, context),
    'Record 2 · seen — ' + exceeds)
  assert.equal(recordIssue(q, { seen: 11 }, 0, {}, true, context), 'seen — ' + exceeds)
  assert.equal(recordIssue(q, { seen: 10 }, 0, {}, true, context), '')
})

test('progress and submission re-check limits that read earlier questions', () => {
  const c = catalog()
  const answers = { members: 5, team: { adults: 7, youth: 3 }, attended: 8 }
  assert.ok(!progress(c, answers, {}).done.some((q) => q.id === 'attended'))
  answers.attended = 7
  assert.ok(progress(c, answers, {}).done.some((q) => q.id === 'attended'))
})

test('the editor offers fields and totals of earlier single-record groups only', () => {
  const c = catalog()
  const before = c.questions.slice(0, 5)
  assert.deepEqual(earlierLimits('number', before, false).map((o) => o.id),
    ['members', 'team/adults', 'team/youth', 'team/#total'])
  assert.deepEqual(earlierLimits('decimal', before, true).map((o) => o.id),
    ['members/#answer', 'team/adults', 'team/youth', 'team/#total'])
  assert.deepEqual(earlierLimits('date', before, true).map((o) => o.id), ['start/#answer'])
  // A group without a total line offers only its fields.
  const plain = before.map((q) => (q.id === 'team' ? { ...q, totalLabel: undefined } : q))
  assert.ok(!earlierLimits('number', plain, false).some((o) => o.id === 'team/#total'))
})

test('limit names and the questions limits read', () => {
  const questions = catalog().questions
  const text = (v) => (typeof v === 'string' ? v : v?.en || '')
  assert.equal(limitName('team/adults', [], questions, text), 'team · adults')
  assert.equal(limitName('team/#total', [], questions, text), 'team · Total')
  assert.equal(limitName('members/#answer', [], questions, text), 'members')
  assert.equal(limitName('other', question('detail').fields, questions, text), 'other')
  assert.deepEqual([...limitQuestions(question('attended'))], ['team'])
  assert.deepEqual([...limitQuestions(question('detail'))].sort(), ['members', 'start', 'team'])
  assert.deepEqual(limitCodes(question('detail')).sort(),
    ['members/#answer', 'other', 'start/#answer', 'team/youth'])
})

test('saving accepts earlier parts and refuses everything else', () => {
  const c = catalog()
  assert.doesNotThrow(() => validateCatalog(c))
  const withLimit = (id, change) => {
    const next = catalog()
    next.questions = next.questions.map((q) => (q.id === id ? change(q) : q))
    return () => validateCatalog(next)
  }
  // A later question cannot set the limit.
  assert.throws(withLimit('members', (q) => ({ ...q, maxField: 'team/adults' })),
    /members can be limited only by an earlier question/)
  // Lists of records have one value per row.
  assert.throws(withLimit('attended', (q) => ({ ...q, maxField: 'list/count' })),
    /Use a single-record group, not a list of records/)
  assert.throws(withLimit('attended', (q) => ({ ...q, maxField: 'rep/n' })),
    /Use a single-record group, not a list of records/)
  assert.throws(withLimit('attended', (q) => ({ ...q, maxField: 'team/missing' })),
    /not one of its fields/)
  assert.throws(withLimit('attended', (q) => ({ ...q, maxField: 'start/#answer' })),
    /Choose a compatible limiting response for attended/)
  assert.throws(withLimit('attended', (q) => ({ ...q, maxField: 'team/' })),
    /Choose a compatible limiting response for attended/)
  // A total can limit only while its group shows it.
  assert.throws(withLimit('team', (q) => ({ ...q, totalLabel: undefined })),
    /attended is limited by the total of team/)
  // A group field cannot use its own group's total.
  assert.throws(withLimit('detail', (q) => ({
    ...q, fields: q.fields.map((f) => (f.id === 'present' ? { ...f, maxField: 'detail/#total' } : f)),
  })), /detail · present can be limited only by an earlier question/)
})
