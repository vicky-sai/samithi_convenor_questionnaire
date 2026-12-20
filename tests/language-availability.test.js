import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { baseline } from '../server/fixtures.js'
import {
  languageGaps,
  missingQuestionTranslation,
  questionLanguages,
  wordingFields,
} from '../server/question-languages.js'
import {
  availableLanguages,
  cycleLanguageIds,
  cycleLanguagesError,
  gapSentences,
  settingDefaults,
  settingError,
} from '../src/data/settings.js'

const dictionaries = JSON.parse(
  gunzipSync(readFileSync(new URL('./fixtures/question-languages.json.gz', import.meta.url))).toString('utf8'),
)
const ids = questionLanguages.map(({ id }) => id)

test('every regional language starts available to respondents, after English', () => {
  assert.deepEqual(Object.keys(settingDefaults.respondentLanguages), ids)
  assert.ok(Object.values(settingDefaults.respondentLanguages).every((on) => on === true))
  assert.deepEqual(availableLanguages(settingDefaults), ['en', ...ids])
  const off = { ...settingDefaults.respondentLanguages, hi: false, ne: false }
  assert.equal(settingError('respondentLanguages', off), '')
  assert.deepEqual(availableLanguages({ respondentLanguages: off }), ['en', ...ids.filter((id) => !['hi', 'ne'].includes(id))])
  const { ne, ...missing } = off
  for (const value of [missing, { ...off, ne: 'no' }, { ...off, en: true }, null])
    assert.equal(settingError('respondentLanguages', value), 'Choose the languages available to respondents.')
})

test('publication needs translations only in the languages available to respondents', () => {
  const withoutNepali = { ...dictionaries, ne: {} }
  assert.equal(missingQuestionTranslation(baseline, dictionaries), undefined)
  assert.match(missingQuestionTranslation(baseline, withoutNepali), /needs translations in Nepali\.$/)
  assert.equal(
    missingQuestionTranslation(baseline, withoutNepali, questionLanguages.filter(({ id }) => id !== 'ne')),
    undefined,
  )
  // English text is still needed when no regional language is available.
  const broken = structuredClone(baseline)
  broken.questions[0].label = { en: 42 }
  assert.match(missingQuestionTranslation(broken, dictionaries, []), /needs English text/)
  assert.equal(missingQuestionTranslation(baseline, {}, []), undefined)
})

test('a language’s gaps count each missing phrase and each translation waiting for approval once', () => {
  assert.deepEqual(languageGaps(baseline, dictionaries, 'ta'), { missing: 0, unapproved: 0 })
  const none = languageGaps(baseline, { ...dictionaries, ne: {} }, 'ne')
  assert.equal(none.unapproved, 0)
  assert.ok(none.missing > 0)
  // The same English phrase in many places is one phrase.
  const repeated = {
    sections: [{ id: 'S', label: { en: 'Shared wording' } }],
    questions: [
      { id: 'Q1', section: 'S', label: { en: 'Shared wording' }, options: [{ id: 'y', label: { en: 'Yes' } }] },
      { id: 'Q2', section: 'S', label: { en: 'Other wording' }, options: [{ id: 'y', label: { en: 'Yes' } }] },
    ],
  }
  assert.deepEqual(languageGaps(repeated, {}, 'ne'), { missing: 3, unapproved: 0 })
  assert.deepEqual(languageGaps(repeated, { ne: { Yes: 'हो' } }, 'ne'), { missing: 2, unapproved: 0 })
  const pending = structuredClone(baseline)
  const item = pending.questions.find((q) => wordingFields(q).some((f) => f.active))
  const field = wordingFields(item).find((f) => f.active)
  item.reviewByPhrase = { [field.key]: { ta: 'reviewed', hi: 'approved' } }
  assert.deepEqual(languageGaps(pending, dictionaries, 'ta'), { missing: 0, unapproved: 1 })
  assert.deepEqual(languageGaps(pending, dictionaries, 'hi'), { missing: 0, unapproved: 0 })
  assert.match(missingQuestionTranslation(pending, dictionaries), /needs translation approval for .+ in Tamil\.$/)
  assert.equal(missingQuestionTranslation(pending, dictionaries, questionLanguages.filter(({ id }) => id !== 'ta')), undefined)
})

test('Sai Connect data point wording never holds up publication', () => {
  const catalog = structuredClone(baseline)
  catalog.dataPoints = [
    { id: 'members', path: 'membership.total', label: { en: 'Total members' },
      reviewByPhrase: { '["label"]': { ta: 'changed', hi: 'draft', te: 'reviewed' } } },
    { id: 'centre', path: 'unit.centre', label: { en: 'Centre name', ta: 'மையம்' } },
  ]
  assert.equal(missingQuestionTranslation(catalog, dictionaries), undefined)
  for (const locale of ['ta', 'hi', 'te'])
    assert.deepEqual(languageGaps(catalog, dictionaries, locale), { missing: 0, unapproved: 0 })
  // Questions are still checked.
  const item = catalog.questions.find((q) => wordingFields(q).some((f) => f.active))
  item.reviewByPhrase = { [wordingFields(item).find((f) => f.active).key]: { ta: 'reviewed' } }
  assert.match(missingQuestionTranslation(catalog, dictionaries), /needs translation approval for .+ in Tamil\.$/)
})

test('a cycle’s own language list replaces the portal-wide one, and null keeps it', () => {
  const portal = ['en', 'ta', 'hi']
  assert.deepEqual(cycleLanguageIds(null, portal), portal)
  assert.equal(cycleLanguageIds(null, null), null)
  const own = { ...settingDefaults.respondentLanguages, hi: false, ta: false }
  assert.deepEqual(cycleLanguageIds(own, portal), ['en', ...ids.filter((id) => !['hi', 'ta'].includes(id))])
  // A list can offer a language the portal-wide list does not.
  assert.ok(cycleLanguageIds(own, ['en']).includes('ne'))
  assert.equal(cycleLanguagesError(null), '')
  assert.equal(cycleLanguagesError(own), '')
  const { ne, ...missing } = own
  for (const value of [missing, { ...own, ne: 'no' }, { ...own, en: true }, [], 'ta', undefined])
    assert.equal(cycleLanguagesError(value), 'Choose the languages available in this cycle.')
})

test('translation gaps read as one sentence per language', () => {
  assert.deepEqual(gapSentences({ ta: [], ne: [] }), [])
  assert.deepEqual(
    gapSentences({
      ne: [{ framework: 'Samithi', version: 3, missing: 2, unapproved: 1 }, { framework: 'Samithi', draft: true, missing: 1, unapproved: 0 }],
      hi: [{ framework: 'Bhajan Mandali', version: 1, missing: 0, unapproved: 1 }],
    }),
    [
      'Hindi: in Bhajan Mandali version 1, 1 translation waits for approval.',
      'Nepali: in Samithi version 3, 2 phrases have no translation and 1 translation waits for approval; in the Samithi draft, 1 phrase has no translation.',
    ],
  )
})
