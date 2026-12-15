import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline, newForm, sourceSnapshot } from '../server/fixtures.js'
import { formView } from '../server/presentation.js'
import { bindSources, sourceLocked, visible } from '../src/framework.js'
import {
  confirmedForm,
  convenorView,
  lastTwelveMonths,
  previewEdit,
  sourceLinks,
  startForm,
} from '../src/convenor-preview.js'

const unit = {
  phone: '9000000150',
  name: 'Preview convenor',
  samithi: 'Test Samithi',
  district: 'Test district',
  state: 'Test state',
  category: 'samithi',
}
const demo = sourceSnapshot(unit, baseline.period, baseline.dataPoints)
const live = { ...demo, provider: 'Sai Connect', status: 'available' }

test('the preview starts a form as the server does', () => {
  const server = newForm(unit, 1, baseline, false, demo)
  const preview = startForm(baseline, demo, unit)
  assert.ok(Object.keys(server.answers).length > 0)
  assert.deepEqual(preview.answers, server.answers)
  assert.equal(preview.percent, server.percent)
})

test('a Samithi preview shows what the server sends that convenor', () => {
  const bound = bindSources(baseline, live)
  // previewSaiConnect returns the Sai Connect data as a convenor's browser receives it.
  const projected = formView({ source: live, answers: {} }, bound).source
  const convenor = formView(newForm(unit, 1, baseline, false, live), bound)
  const preview = convenorView(baseline, startForm(baseline, projected, unit)).assessment
  assert.ok(Object.keys(convenor.source.data).length > 3)
  assert.ok(Object.keys(convenor.answers).length > 3)
  assert.deepEqual(preview.answers, convenor.answers)
  assert.deepEqual(preview.source.data, convenor.source.data)
  assert.deepEqual(preview.source.checks, convenor.source.checks)
})

test('preview edits are checked and applied as the server applies them', () => {
  const start = startForm(baseline, demo, unit)
  const { bound } = convenorView(baseline, start)
  const open = visible(bound, start.answers, start.source).find((q) => !sourceLocked(q, start.source))
  assert.throws(() => previewEdit(start, bound, 'skip', open.id), /Confirm Yes for all three/)
  assert.throws(() => previewEdit(start, bound, 'confirm', 'phone', true), /Select a listed detail/)
  let form = start
  for (const field of ['state', 'district', 'samithi']) form = previewEdit(form, bound, 'confirm', field, true)
  assert.deepEqual(form.confirmations, confirmedForm(start).confirmations)
  assert.deepEqual(start.confirmations, {}, 'the earlier form is unchanged')
  const skipped = previewEdit(form, bound, 'skip', open.id)
  assert.deepEqual(skipped.skipped, [open.id])
  assert.equal(skipped.cursor, open.id)
  assert.equal(form.skipped.length, 0)
  assert.throws(() => previewEdit(form, bound, 'answer', 'no-such-question', 1), /This question is unavailable/)
  assert.throws(() => previewEdit(form, bound, 'submit'), /Complete the applicable questions/)
  assert.throws(() => previewEdit(form, bound, 'reopen'), /Unknown action/)
})

test('the reporting period defaults to the last 12 months', () => {
  assert.deepEqual(lastTwelveMonths(new Date(2026, 11, 15)), { from: '2025-12-16', to: '2026-12-15' })
  assert.deepEqual(lastTwelveMonths(new Date(2026, 0, 1)), { from: '2025-01-02', to: '2026-01-01' })
})

test('only Sai Connect links mark loaded data as out of date', () => {
  const question = baseline.questions.find((q) => q.fields?.some((f) => f.dataPoint))
  const relabelled = { ...question, label: { en: 'Another wording' } }
  const relinked = {
    ...question,
    fields: question.fields.map((f) => (f.dataPoint ? { ...f, dataPoint: 'another-point' } : f)),
  }
  assert.equal(sourceLinks(relabelled), sourceLinks(question))
  assert.notEqual(sourceLinks(relinked), sourceLinks(question))
})
