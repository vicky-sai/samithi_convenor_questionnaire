import React from 'react'
import { languages } from './data/catalog.js'

const regionalLanguages = languages.filter(({ id }) => id !== 'en')

export function translationLanguageNames(selected) {
  return regionalLanguages.filter(({ id }) => selected.includes(id)).map(({ english }) => english).join(', ')
}

export function TranslationLanguages({ label = 'Translation languages', required = true, selected = [], onChange }) {
  return (
    <fieldset className="fa-checks">
      <legend>{label}{required && ' (choose at least one)'}</legend>
      {regionalLanguages.map(({ id, english }) => (
        <label key={id} className="fa-tick">
          <input type="checkbox" checked={selected.includes(id)} onChange={({ target }) =>
            onChange(target.checked ? [...selected, id] : selected.filter((code) => code !== id))
          } />
          {english}
        </label>
      ))}
    </fieldset>
  )
}
