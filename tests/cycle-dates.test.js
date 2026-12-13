// Submission window rules and warnings, without a database.
import assert from 'node:assert/strict'
import test from 'node:test'
import { indiaToday, windowChangeWarnings } from '../src/data/cycle-dates.js'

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
