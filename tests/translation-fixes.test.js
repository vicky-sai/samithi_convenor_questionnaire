// Translation fixes from a working draft for an in-progress cycle's version: which phrases
// are offered, where each is stored, and how its wording is replaced. Applying them to a
// cycle is covered with a test database in portal.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline } from '../server/fixtures.js'
import { fixId, phraseLocation, translationDifferences, withWording } from '../server/translation-fixes.js'
import { catalogRows } from '../server/catalog-store.js'
import { wordingFields } from '../server/question-languages.js'

const wording = (value) => (typeof value === 'string' ? { en: value } : { ...value })

test('only approved draft wording that differs from the version is offered', () => {
  const published = structuredClone(baseline)
  const draft = structuredClone(baseline)
  const q = draft.questions.find((x) => x.id === 'FV-01a')
  const english = wording(q.label).en
  const labelKey = JSON.stringify(['label'])
  const optionKey = JSON.stringify(['options', q.options[0].id, 'label'])
  q.label = { ...wording(q.label), hi: 'नया अनुवाद' }
  q.options[0].label = { ...wording(q.options[0].label), ta: 'புதிய' }
  q.reviewByPhrase = { [labelKey]: { hi: 'approved' }, [optionKey]: { ta: 'reviewed' } }
  const packs = { hi: { [english]: 'पुराना' }, ta: {} }
  let list = translationDifferences(published, draft, packs, packs)
  assert.equal(list.length, 1)
  assert.deepEqual(
    { group: list[0].group, itemId: list[0].itemId, key: list[0].key, locale: list[0].locale, from: list[0].from, to: list[0].to },
    { group: 'questions', itemId: 'FV-01a', key: labelKey, locale: 'hi', from: 'पुराना', to: 'नया अनुवाद' },
  )
  assert.equal(list[0].english, english)
  // A reviewed phrase waits for approval.
  q.reviewByPhrase[optionKey].ta = 'approved'
  list = translationDifferences(published, draft, packs, packs)
  assert.equal(list.length, 2)
  assert.equal(new Set(list.map(fixId)).size, 2)
  // Wording the version already shows is not offered.
  const same = { hi: { [english]: 'नया अनुवाद' }, ta: { [q.options[0].label.en]: 'புதிய' } }
  assert.equal(translationDifferences(published, draft, same, packs).length, 0)
  // A phrase whose English changed in the draft is not a translation fix.
  const changed = structuredClone(draft)
  changed.questions.find((x) => x.id === 'FV-01a').label.en = 'Different English'
  assert.equal(translationDifferences(published, changed, packs, packs).filter((p) => p.key === labelKey).length, 0)
  // Neither is a phrase the version has switched off, nor an item the draft lacks.
  const off = structuredClone(published)
  off.questions.find((x) => x.id === 'FV-01a').active = false
  assert.equal(translationDifferences(off, draft, packs, packs).length, 0)
  const without = { ...draft, questions: draft.questions.filter((x) => x.id !== 'FV-01a') }
  assert.equal(translationDifferences(published, without, packs, packs).length, 0)
})

test('every phrase maps to the stored entity it belongs to', () => {
  const codes = new Set(catalogRows(baseline).nodes.map((n) => n.type + ':' + n.code))
  let checked = 0
  for (const group of ['sections', 'questions', 'dataPoints'])
    for (const item of baseline[group] || [])
      for (const field of wordingFields(item)) {
        const at = phraseLocation(group, item, field.key)
        assert.ok(codes.has(at.type + ':' + at.code), item.id + ' ' + field.key + ' ' + at.code)
        assert.equal(at.prop, JSON.parse(field.key).at(-1))
        checked++
      }
  assert.ok(checked > 100)
  const item = { id: 'Q1', options: [{ id: 'yes' }], fields: [{ id: 'f', options: [{ id: 'o' }] }], summaries: [{ id: 's' }] }
  assert.deepEqual(phraseLocation('questions', item, '["label"]'), { type: 'QUESTION', code: phraseLocation('questions', item, '["help"]').code, path: [], prop: 'label' })
  assert.equal(phraseLocation('questions', item, '["options","yes","label"]').type, 'OPTION')
  assert.equal(phraseLocation('questions', item, '["fields","f","options","o","label"]').type, 'OPTION')
  assert.equal(phraseLocation('questions', item, '["fields","f","label"]').type, 'FIELD')
  assert.deepEqual(phraseLocation('questions', item, '["summaries","s","label"]').path, ['summaries', 's'])
  assert.equal(phraseLocation('sections', { id: 'P', kind: 'pillar' }, '["label"]').type, 'PILLAR')
  assert.equal(phraseLocation('sections', { id: 'S' }, '["label"]').type, 'SECTION')
})

test('wording is replaced for one language only, and only where the English matches', () => {
  const edit = { path: [], prop: 'label', english: 'Hello', locale: 'hi', text: 'नमस्ते' }
  assert.deepEqual(withWording({ id: 'x', label: 'Hello' }, edit), { id: 'x', label: { en: 'Hello', hi: 'नमस्ते' } })
  assert.deepEqual(
    withWording({ label: { en: 'Hello', ta: 'வணக்கம்', hi: 'old' } }, edit),
    { label: { en: 'Hello', ta: 'வணக்கம்', hi: 'नमस्ते' } },
  )
  // A shared phrase takes its shared wording as its own first.
  assert.deepEqual(withWording({ label: { translationKey: 'k' } }, edit, { en: 'Hello', ta: 'T' }), { label: { en: 'Hello', ta: 'T', hi: 'नमस्ते' } })
  assert.equal(withWording({ label: { translationKey: 'k' } }, edit, null), null)
  assert.equal(withWording({ label: { en: 'Changed' } }, edit), null)
  assert.equal(withWording({ summaries: [] }, { ...edit, path: ['summaries', 's1'] }), null)
  assert.deepEqual(
    withWording({ summaries: [{ id: 's1', label: 'Hello' }] }, { ...edit, path: ['summaries', 's1'] }),
    { summaries: [{ id: 's1', label: { en: 'Hello', hi: 'नमस्ते' } }] },
  )
  assert.deepEqual(
    withWording({ summaries: [{ label: 'Hello' }] }, { ...edit, path: ['summaries', 0] }),
    { summaries: [{ label: { en: 'Hello', hi: 'नमस्ते' } }] },
  )
})
