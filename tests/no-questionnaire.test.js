import test from 'node:test'
import assert from 'node:assert/strict'
import { languages } from '../src/data/catalog.js'
import { noQuestionnaireIn, noQuestionnaireLanguages, noQuestionnaireLead } from '../src/data/no-questionnaire.js'

test('the no-questionnaire screen is written in every questionnaire language', () => {
  assert.deepEqual([...noQuestionnaireLanguages].sort(), languages.map(({ id }) => id).sort())
  for (const id of noQuestionnaireLanguages) {
    const words = noQuestionnaireIn(id)
    assert.equal(words.lang, id)
    for (const part of ['title', 'lead', 'leadNoUnit', 'next', 'check', 'contact'])
      assert.ok(words[part]?.trim(), id + ' has its ' + part)
    // The unit's name goes in the lead once; the lead without it names no unit.
    assert.equal(words.lead.split('{unit}').length, 2, id)
    assert.ok(!words.leadNoUnit.includes('{unit}'), id)
    assert.equal(words.steps.length, 3, id)
    for (const [title, text] of words.steps) assert.ok(title.trim() && text.trim(), id)
  }
})

test('the screen keeps the agreed English and falls back to it', () => {
  const en = noQuestionnaireIn('en')
  assert.equal(en.title, 'No active questionnaire')
  assert.equal(noQuestionnaireLead(en, 'Adyar Samithi'),
    'No questionnaire is available for self-appraisal for Adyar Samithi right now. Please log in again once you have been notified by your State or District office bearers.')
  assert.match(noQuestionnaireLead(en, ''), /for your unit right now/)
  assert.equal(noQuestionnaireIn('xx').lang, 'en')
  assert.equal(noQuestionnaireIn(undefined).title, en.title)
  // A unit name is put in as written, even with characters replace() treats specially.
  assert.match(noQuestionnaireLead(noQuestionnaireIn('ta'), 'A $& B'), /A \$& B அலகிற்கு/)
})
