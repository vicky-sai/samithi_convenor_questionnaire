// The stage an assessment cycle card shows, without a database.
import assert from 'node:assert/strict'
import test from 'node:test'
import { cycleStage, formatDay, formatRange, formatWindow, nothingToFill } from '../src/data/cycle-stage.js'

const today = '2027-02-03'
const level = (total, done = 0, failed = 0, unruled = 0) => ({ total, done, failed, queued: 0, unruled })
const closed = (question, pillar = level(question.total), overall = level(pillar.total)) => ({
  status: 'closed', opensOn: '2027-01-30', closesOn: '2027-01-31',
  progress: { submitted: question.total + question.unruled, question, pillar, overall },
})
const states = (stage) => stage.steps.map((s) => s.state).join(' ')
const captions = (stage) => stage.steps.map((s) => s.caption)

test('dates read as days and ranges', () => {
  assert.equal(formatDay('2027-02-01'), '1 Feb 2027')
  assert.equal(formatRange('2027-01-30', '2027-01-31'), '30 Jan – 31 Jan 2027')
  assert.equal(formatRange('2026-12-30', '2027-01-02'), '30 Dec 2026 – 2 Jan 2027')
})

test('the submission window reads correctly with either date left blank', () => {
  assert.equal(formatWindow('2027-01-30', '2027-01-31'), '30 Jan – 31 Jan 2027')
  assert.equal(formatWindow(null, '2027-01-31'), 'Until 31 Jan 2027')
  assert.equal(formatWindow('2027-01-30', null), 'From 30 Jan 2027 · open until marked Completed')
  assert.equal(formatWindow(null, null), 'No dates · open until marked Completed')
})

test('before closing: set up, then scheduled or open for submissions', () => {
  const draft = cycleStage({ status: 'draft' }, today)
  assert.deepEqual([draft.key, draft.label, draft.tone, states(draft)], ['setup', 'Setting up', 'neutral', 'current upcoming upcoming upcoming upcoming'])
  assert.equal(draft.next.action.kind, 'edit')
  const scheduled = cycleStage({ status: 'open', opensOn: '2027-02-05', closesOn: '2027-02-09' }, today)
  assert.deepEqual([scheduled.label, captions(scheduled)[1]], ['Opens 5 Feb 2027', 'Opens 5 Feb 2027'])
  const open = cycleStage({ status: 'open', opensOn: '2027-02-01', closesOn: '2027-02-05' }, today)
  assert.deepEqual([open.label, open.tone, states(open), captions(open)[1]], ['Open for submissions', 'info', 'done current upcoming upcoming upcoming', 'Until 5 Feb 2027'])
  assert.equal(open.next.action.kind, 'track')
  // Past its close date, an open cycle is assessed like a closed one.
  assert.equal(cycleStage({ status: 'open', closesOn: '2027-02-02', progress: null }, today).key, 'empty')
})

test('after closing, each level in turn, and only the current one can run', () => {
  const first = cycleStage(closed(level(3, 1)), today)
  assert.deepEqual([first.key, first.label, first.tone], ['question', 'Question assessment', 'active'])
  assert.equal(states(first), 'done done current upcoming upcoming')
  assert.deepEqual(captions(first).slice(1), ['Closed 31 Jan 2027', '1 of 3', 'Waiting', 'Waiting'])
  assert.deepEqual(first.next.action, { kind: 'run', level: 'question', label: 'Run question assessment' })
  assert.equal(first.next.text, '2 submitted revisions to assess.')

  const pillar = cycleStage(closed(level(3, 3), level(3, 0)), today)
  assert.deepEqual([pillar.key, states(pillar)], ['pillar', 'done done done current upcoming'])
  assert.equal(pillar.next.action.level, 'PILLAR')
  const overall = cycleStage(closed(level(3, 3), level(3, 3), level(3, 2)), today)
  assert.deepEqual([overall.key, overall.next.action.label], ['overall', 'Run overall gradation'])
  const graded = cycleStage(closed(level(3, 3), level(3, 3), level(3, 3)), today)
  assert.deepEqual([graded.key, graded.label, graded.tone, states(graded)], ['finalise', 'Graded · draft', 'active', 'done done done done done'])
})

test('pillar and overall grades are drafts until finalised, pillar grades first', () => {
  const at = '2027-02-02T20:00:00Z' // 3 Feb 2027 in India
  const finality = (pillar, overall) => ({ pillar: { token: '3.10', finalisedAt: pillar }, overall: { token: '3.14', finalisedAt: overall } })
  const all = closed(level(3, 3), level(3, 3), level(3, 3))
  const draft = cycleStage({ ...all, finality: finality(null, null) }, today)
  assert.deepEqual([draft.key, draft.label, draft.tone], ['finalise', 'Graded · draft', 'active'])
  assert.deepEqual(captions(draft).slice(2), ['3 of 3', '3 of 3 · Draft', '3 of 3 · Draft'])
  assert.deepEqual(draft.next.action, { kind: 'finalise', level: 'PILLAR', token: '3.10', label: 'Finalise pillar grades' })
  const pillarFinal = cycleStage({ ...all, finality: finality(at, null) }, today)
  assert.deepEqual([pillarFinal.label, ...captions(pillarFinal).slice(3)], ['Graded · overall draft', '3 of 3 · Final', '3 of 3 · Draft'])
  assert.deepEqual(pillarFinal.next.action, { kind: 'finalise', level: 'OVERALL', token: '3.14', label: 'Finalise overall grades' })
  assert.match(pillarFinal.next.text, /^Pillar grades are final since 3 Feb 2027\. Overall grades are drafts/)
  const final = cycleStage({ ...all, finality: finality(at, at) }, today)
  assert.deepEqual([final.key, final.label, final.tone, final.next.action.kind], ['graded', 'Graded · final', 'success', 'track'])
  assert.deepEqual(captions(final).slice(3), ['3 of 3 · Final', '3 of 3 · Final'])
  // While overall gradation goes on, pillar grades can already be finalised.
  const running = cycleStage({ ...closed(level(3, 3), level(3, 3), level(3, 1)), finality: finality(null, null) }, today)
  assert.deepEqual([running.next.action.label, running.next.secondary], ['Run overall gradation', draft.next.action])
  assert.equal(cycleStage({ ...closed(level(3, 3), level(3, 3), level(0)), finality: null }, today).next.secondary.label, 'Finalise pillar grades')
  assert.equal(cycleStage({ ...closed(level(3, 3), level(3, 3), level(3, 1)), finality: finality(at, null) }, today).next.secondary, undefined)
  // A retry keeps its place beside the run.
  assert.equal(cycleStage({ ...closed(level(3, 3), level(3, 3), level(3, 1, 1)), finality: null }, today).next.secondary.kind, 'retry')
})

test('set-aside revisions hold the next level until retried', () => {
  const mixed = cycleStage(closed(level(5, 2, 1)), today)
  assert.deepEqual([mixed.tone, mixed.steps[2].state, mixed.steps[2].caption], ['attention', 'attention', '2 of 5 · 1 set aside'])
  assert.equal(mixed.next.text, '2 submitted revisions to assess, and 1 set aside after failing.')
  assert.deepEqual(mixed.next.secondary, { kind: 'retry', level: 'question', label: 'Retry 1 set aside' })
  const only = cycleStage(closed(level(5, 3, 2)), today)
  assert.deepEqual([only.label, only.next.action.kind], ['Question assessment · 2 set aside', 'retry'])
  assert.match(only.next.text, /^2 submitted revisions were set aside after failing\..*Pillar gradation waits until they are assessed\.$/)
})

test('a level without rules, and a cycle without submissions', () => {
  const none = cycleStage(closed(level(0, 0, 0, 4)), today)
  assert.deepEqual([none.label, none.tone, none.steps[2].caption, none.next.action.step], ['Question assessment · needs rules', 'attention', 'No rules', 1])
  const noPillar = cycleStage(closed(level(3, 3), level(0)), today)
  assert.deepEqual([noPillar.key, noPillar.next.action], ['pillar', { kind: 'edit', step: 3, label: 'Gradation rules' }])
  const empty = cycleStage({ status: 'closed', closesOn: '2027-01-31', progress: null }, today)
  assert.deepEqual([empty.label, states(empty)], ['Closed · no submissions', 'done done skipped skipped skipped'])
  const leftOut = cycleStage(closed(level(3, 3, 0, 2), level(3, 3), level(3, 3)), today)
  assert.match(leftOut.next.text, /2 submitted questionnaires were left out for lack of rules/)
})

test('a convenor with no form is told no questionnaire is active while no cycle accepts submissions', () => {
  const cycle = (writable, extra) => ({ id: 'c' + Math.random(), writable, ...extra })
  // No cycle, or only deactivated, closed or out-of-window ones.
  assert.equal(nothingToFill({ cycle: null, cycles: [] }, null), true)
  assert.equal(nothingToFill(undefined, null), true)
  const deactivated = cycle(false, { deactivated: true })
  assert.equal(nothingToFill({ cycle: deactivated, cycles: [deactivated, cycle(false, { status: 'closed' })] }, null), true)
  // A cycle accepting submissions elsewhere keeps the chosen cycle's own message.
  assert.equal(nothingToFill({ cycle: deactivated, cycles: [deactivated, cycle(true)] }, null), false)
  // A form already started shows its saved responses.
  assert.equal(nothingToFill({ cycle: deactivated, cycles: [deactivated] }, { id: 1 }), false)
})
