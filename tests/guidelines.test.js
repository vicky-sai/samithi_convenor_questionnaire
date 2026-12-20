import test from 'node:test'
import assert from 'node:assert/strict'
import { languages } from '../src/data/catalog.js'
import { guidelineLanguages, guidelinesIn, guidelinesVersion, hasGuidelines, keyGuideline } from '../src/data/guidelines.js'

test('the guidelines are written in every questionnaire language, item for item', () => {
  assert.deepEqual([...guidelineLanguages].sort(), languages.map(({ id }) => id).sort())
  const english = guidelinesIn('en')
  assert.equal(english.items.length, 6)
  for (const id of guidelineLanguages) {
    const guide = guidelinesIn(id)
    for (const part of ['kicker', 'title', 'keep', 'read', 'open'])
      assert.ok(guide[part]?.trim(), id + ' has its ' + part)
    // The same items in the same order: a term where English has one, and always a text.
    assert.equal(guide.items.length, english.items.length, id)
    guide.items.forEach(([term, text], i) => {
      assert.equal(Boolean(term), Boolean(english.items[i][0]), id + ' item ' + (i + 1))
      assert.ok(text.trim(), id + ' item ' + (i + 1))
    })
  }
  assert.ok(guidelinesVersion)
})

test('the guidelines keep the agreed English wording', () => {
  assert.deepEqual(guidelinesIn('en').items, [
    ['Youth', 'Members aged 35 years or below.'],
    ['Active Member', 'A member who participates in at least one activity of the Organisation every week.'],
    ['', 'References to Samithi or Bhajan Mandali include both. Questions that mention only Samithi apply equally to Bhajan Mandali.'],
    ['Self-Appraisal', 'This exercise is for reflection and self-improvement, not an assessment or evaluation of any unit or office bearer.'],
    ['Independent Completion', 'This exercise must be completed independently by the office bearers of each Samithi or Bhajan Mandali within their respective units. Multiple Samithis or Bhajan Mandalis should not come together to discuss and jointly complete the questionnaire.'],
    ['An Offering to Swami', 'Approach this exercise with utmost dedication, sincerity and honesty, ensuring that every response reflects the true prevailing situation in your Samithi or Bhajan Mandali.'],
  ])
  // A language without guidelines would show the English ones.
  assert.equal(guidelinesIn('xx'), guidelinesIn('en'))
})

test('only Samithi and Bhajan Mandali forms have the guidelines', () => {
  assert.equal(hasGuidelines('samithi'), true)
  assert.equal(hasGuidelines('bhajan-mandali'), true)
  for (const level of ['district', 'state', 'national']) assert.equal(hasGuidelines(level), false, level)
})

test('the point that Samithi includes Bhajan Mandali is the one highlighted', () => {
  assert.match(guidelinesIn('en').items[keyGuideline][1], /^References to Samithi or Bhajan Mandali include both\. /)
  // Every language has the same plain note in that place, apart from the last item.
  for (const id of guidelineLanguages) {
    const { items } = guidelinesIn(id)
    assert.equal(items[keyGuideline][0], '', id)
    assert.ok(keyGuideline < items.length - 1, id)
  }
})
