import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkEnglishEdits,
  sameForEditors,
  withLatestTranslations,
} from '../server/question-languages.js'

const question = () => ({
  id: 'Q1',
  label: { en: 'Members', hi: 'सदस्य' },
  help: 'Count every member.',
  required: true,
  options: [{ id: 'yes', label: { en: 'Yes', ta: 'ஆம்' } }],
  reviewByPhrase: { '["label"]': { hi: 'draft' } },
  translationStatus: { hi: 'draft' },
})

test('translations saved by others are not a conflicting edit of the same item', () => {
  const opened = question()
  const translated = question()
  translated.label.ta = 'உறுப்பினர்கள்'
  translated.options[0].label.hi = 'हाँ'
  translated.reviewByPhrase = { '["label"]': { hi: 'approved' } }
  translated.translationStatus = { hi: 'reviewed' }
  assert.ok(sameForEditors(opened, translated))
  assert.ok(sameForEditors({ id: 'P', label: 'Name' }, { id: 'P', label: { en: 'Name', hi: 'नाम' } }))

  assert.equal(sameForEditors(opened, { ...translated, required: false }), false)
  assert.equal(
    sameForEditors(opened, { ...translated, label: { ...translated.label, en: 'Active members' } }),
    false,
  )
  assert.equal(
    sameForEditors(opened, {
      ...translated,
      options: [...translated.options, { id: 'no', label: { en: 'No' } }],
    }),
    false,
  )
  assert.equal(sameForEditors(undefined, opened), false)
  assert.equal(sameForEditors(opened, undefined), false)
})

test('an edit made on an older copy keeps the latest translations and review statuses', () => {
  const opened = question()
  const latest = question()
  latest.label = { en: 'Members', hi: 'कुल सदस्य', ta: 'உறுப்பினர்கள்' }
  latest.options[0].label.hi = 'हाँ'
  latest.reviewByPhrase = { '["label"]': { hi: 'reviewed', ta: 'draft' } }
  latest.translationStatus = { hi: 'reviewed' }
  const edited = {
    ...structuredClone(opened),
    label: { ...opened.label, en: 'Active members' },
    required: false,
    options: [
      { id: 'no', label: { en: 'No' } },
      { ...opened.options[0], label: { ...opened.options[0].label, en: 'Yes, all' } },
    ],
  }
  const sent = structuredClone(edited)
  const merged = withLatestTranslations(edited, latest)
  assert.deepEqual(merged, {
    id: 'Q1',
    label: { en: 'Active members', hi: 'कुल सदस्य', ta: 'உறுப்பினர்கள்' },
    help: 'Count every member.',
    required: false,
    options: [
      { id: 'no', label: { en: 'No' } },
      { id: 'yes', label: { en: 'Yes, all', ta: 'ஆம்', hi: 'हाँ' } },
    ],
    reviewByPhrase: { '["label"]': { hi: 'reviewed', ta: 'draft' } },
    translationStatus: { hi: 'reviewed' },
  })
  assert.deepEqual(edited, sent)
  // The merged item passes the check that editors leave regional wording alone.
  assert.doesNotThrow(() => checkEnglishEdits(merged, latest))
  assert.throws(() => checkEnglishEdits(edited, latest), { status: 403 })
})

test('wording keeps only the translations the latest copy has', () => {
  assert.deepEqual(
    withLatestTranslations({ id: 'P', label: 'Name' }, { id: 'P', label: { en: 'Old', hi: 'नाम' } }),
    { id: 'P', label: { en: 'Name', hi: 'नाम' } },
  )
  assert.deepEqual(
    withLatestTranslations({ id: 'P', label: 'Name' }, { id: 'P', label: { en: 'Old' } }),
    { id: 'P', label: 'Name' },
  )
  assert.deepEqual(
    withLatestTranslations({ id: 'P', label: { en: 'A', hi: 'removed since' } }, { id: 'P', label: { en: 'A' } }),
    { id: 'P', label: { en: 'A' } },
  )
  assert.deepEqual(withLatestTranslations({ id: 'P', label: { en: 'New' } }, undefined), {
    id: 'P',
    label: { en: 'New' },
  })
})
