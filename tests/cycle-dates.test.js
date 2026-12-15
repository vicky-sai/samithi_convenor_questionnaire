// Submission window rules and warnings, without a database.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cycleDateIssue, firstFutureDate, indiaToday, latestPeriodEnd, overlapWarning, overlappingCycles, windowChangeWarnings } from '../src/data/cycle-dates.js'

const today = '2027-02-03'
const warn = (before, after) => windowChangeWarnings(before, after, today)

test('India time decides the date', () => {
  assert.equal(indiaToday(new Date('2027-02-02T18:29:59Z')), '2027-02-02')
  assert.equal(indiaToday(new Date('2027-02-02T18:30:00Z')), '2027-02-03')
})

test('a longer or unchanged submission window needs no warning', () => {
  const open = { opensOn: '2027-02-01', closesOn: '2027-02-10' }
  assert.deepEqual(warn(open, open), [])
  assert.deepEqual(warn(open, { ...open, closesOn: '2027-02-20' }), [])
  assert.deepEqual(warn(open, { ...open, opensOn: '' }), [])
  assert.deepEqual(warn({ opensOn: null, closesOn: null }, { opensOn: '', closesOn: '' }), [])
  // A lapsed cycle given a later close date is an extension.
  assert.deepEqual(warn({ opensOn: '', closesOn: '2027-01-31' }, { opensOn: '', closesOn: '2027-02-05' }), [])
})

test('shortening, adding or removing the close date is explained', () => {
  const open = { opensOn: '', closesOn: '2027-02-10' }
  assert.deepEqual(warn(open, { ...open, closesOn: '2027-02-05' }), [
    'Submissions will stop after 5 Feb 2027 instead of 10 Feb 2027, so convenors have less time.',
  ])
  assert.match(warn(open, { ...open, closesOn: '' })[0], /until the cycle is marked Completed/)
  assert.match(warn({ opensOn: '', closesOn: null }, { opensOn: '', closesOn: '2027-02-05' })[0],
    /stop after 5 Feb 2027\. Until now the cycle had no close date/)
})

test('moving the opening date is explained', () => {
  const accepting = { opensOn: '2027-02-01', closesOn: '' }
  assert.deepEqual(warn(accepting, { ...accepting, opensOn: '2027-02-08' }), [
    'Convenors cannot enter or submit answers until 8 Feb 2027. Answers already saved are kept.',
  ])
  assert.match(warn({ opensOn: null, closesOn: '' }, { opensOn: '2027-02-08', closesOn: '' })[0], /cannot enter or submit/)
  const scheduled = { opensOn: '2027-02-08', closesOn: '2027-02-20' }
  assert.deepEqual(warn(scheduled, { ...scheduled, opensOn: '2027-02-12' }), [
    'Submissions will start on 12 Feb 2027 instead of 8 Feb 2027.',
  ])
  assert.deepEqual(warn(scheduled, { ...scheduled, opensOn: '' }), [
    'Convenors can submit from today instead of 8 Feb 2027.',
  ])
  assert.equal(warn(scheduled, { opensOn: '2027-02-12', closesOn: '2027-02-15' }).length, 2)
})

test('the submission window may open and close today', () => {
  const now = new Date('2027-02-03T10:00:00Z') // 3 Feb 2027, 15:30 India time
  const first = firstFutureDate(now)
  assert.equal(first, '2027-02-04')
  const cycle = { dateFrom: '2027-01-01', dateTo: '2027-01-31', opensOn: '2027-02-03', closesOn: '2027-02-03' }
  assert.equal(cycleDateIssue(cycle, null, [], first), '')
  assert.equal(cycleDateIssue({ ...cycle, opensOn: '2027-02-02' }, null, [], first),
    '“Opens on” must be 2027-02-03 or later (India time).')
  assert.equal(cycleDateIssue({ ...cycle, closesOn: '2027-02-02', opensOn: '' }, null, [], first),
    '“Closes on” must be 2027-02-03 or later (India time).')
  // Extending a close date to today, as the extension check does.
  assert.equal(cycleDateIssue({ closesOn: '2027-02-03' }, null, [], first, true), '')
})

test('the reporting period is a prior period: it ends before submissions open', () => {
  const first = '2027-01-02' // today is 1 Jan 2027
  const issue = (cycle, previous = null) => cycleDateIssue(cycle, previous, [], first)
  // Opening on 1 Jan 2027 assesses any period up to 31 Dec 2026.
  assert.equal(issue({ dateFrom: '2026-01-01', dateTo: '2026-12-31' }), '')
  assert.equal(issue({ dateFrom: '2026-01-01', dateTo: '2026-12-31', opensOn: '2027-01-01' }), '')
  assert.equal(issue({ dateFrom: '1990-04-01', dateTo: '1991-03-31' }), '')
  assert.equal(issue({ dateFrom: '2026-12-01', dateTo: '2027-01-01' }),
    '“Date to” must be 2026-12-31 or earlier, because the reporting period must end before the cycle opens. For a period that has not ended yet, set “Opens on” to a day after it ends.')
  assert.match(issue({ dateFrom: '2027-01-01', dateTo: '2027-01-31' }), /must be 2026-12-31 or earlier/)
  // A period that has not ended can be prepared with an opening date after it.
  assert.equal(issue({ dateFrom: '2027-01-01', dateTo: '2027-03-31', opensOn: '2027-04-01' }), '')
  assert.equal(issue({ dateFrom: '2027-01-01', dateTo: '2027-03-31', opensOn: '2027-03-31' }),
    '“Date to” must be before “Opens on” (2027-03-31), because the reporting period must end before submissions open.')
  assert.equal(latestPeriodEnd('2027-04-01', '2027-01-01'), '2027-03-31')
  assert.equal(latestPeriodEnd('', '2027-01-01'), '2026-12-31')
  // An opened cycle's period is fixed: it is checked again only if its opening date changes.
  const opened = { dateFrom: '2027-03-01', dateTo: '2027-03-31', opensOn: null, closesOn: null, status: 'open' }
  assert.equal(issue({ ...opened, closesOn: '2027-05-01' }, opened), '')
  assert.match(issue({ ...opened, opensOn: '2027-02-01' }, opened), /must be before “Opens on”/)
})

test('an overlapping reporting period is allowed, with a warning naming the cycles', () => {
  const first = '2027-01-02'
  const others = [
    { id: 'a', name: 'FY 2025', dateFrom: '2025-04-01', dateTo: '2026-03-31', status: 'closed' },
    { id: 'b', name: 'Half 2026', dateFrom: '2026-01-01', dateTo: '2026-06-30', status: 'open' },
    { id: 'c', name: 'Draft 2026', dateFrom: '2026-01-01', dateTo: '2026-12-31', status: 'draft' },
    { id: 'd', name: 'FY 2024', dateFrom: '2024-04-01', dateTo: '2025-03-31', status: 'archived' },
  ]
  const cycle = { name: 'Calendar 2026', dateFrom: '2026-01-01', dateTo: '2026-12-31' }
  // The overlap no longer stops the dates.
  assert.equal(cycleDateIssue(cycle, null, others, first), '')
  // Drafts, and periods that only end the day before, do not overlap.
  assert.deepEqual(overlappingCycles(cycle, others).map((c) => c.id), ['a', 'b'])
  assert.equal(
    overlapWarning(cycle, others),
    'The reporting period overlaps “FY 2025” (2025-04-01 – 2026-03-31), “Half 2026” (2026-01-01 – 2026-06-30). ' +
      'Overlapping periods are allowed, but the same days will be reported in more than one cycle.',
  )
  // A saved cycle does not overlap itself, and touching periods count as overlapping.
  assert.deepEqual(overlappingCycles({ ...cycle, id: 'b' }, others).map((c) => c.id), ['a'])
  assert.deepEqual(overlappingCycles({ dateFrom: '2025-03-31', dateTo: '2025-03-31' }, others).map((c) => c.id), ['d'])
  assert.equal(overlapWarning({ dateFrom: '2027-01-01', dateTo: '' }, others), '')
  assert.equal(overlapWarning({ dateFrom: '2023-01-01', dateTo: '2023-12-31' }, others), '')
})
