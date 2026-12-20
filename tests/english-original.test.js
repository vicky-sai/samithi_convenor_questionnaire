import test from 'node:test'
import assert from 'node:assert/strict'
import { englishOriginal } from '../src/framework.js'

const dictionary = { 'How many study circles were held?': 'எத்தனை கல்வி வட்டங்கள் நடந்தன?' }

test('a translated question shows its English original', () => {
  // Translated through the release dictionary, as question labels are.
  assert.equal(englishOriginal({ en: 'How many study circles were held?' }, 'ta', dictionary),
    'How many study circles were held?')
  assert.equal(englishOriginal('How many study circles were held?', 'ta', dictionary),
    'How many study circles were held?')
  // Or written on the label itself for that language.
  assert.equal(englishOriginal({ en: 'Yes', ta: 'ஆம்' }, 'ta'), 'Yes')
})

test('nothing is repeated where English already shows', () => {
  // The form is in English.
  assert.equal(englishOriginal({ en: 'Yes', ta: 'ஆம்' }, 'en'), '')
  // The translation is pending, so the label falls back to English.
  assert.equal(englishOriginal({ en: 'Pending wording' }, 'ta', dictionary), '')
  assert.equal(englishOriginal({ en: 'Same', ta: ' Same ' }, 'ta'), '')
  // No wording at all.
  assert.equal(englishOriginal(undefined, 'ta', dictionary), '')
  assert.equal(englishOriginal({ en: '' }, 'ta', dictionary), '')
})
