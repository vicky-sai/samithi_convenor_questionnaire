import React, { createContext, useContext, useEffect, useState } from 'react'
import { api } from './api.js'

const LanguageContext = createContext({})
export const useQuestionDictionary = () => useContext(LanguageContext)

// Each signed-in browser loads only the languages it opens.
const loaded = new Map([['en', {}]])
const pending = new Map()
function dictionary(locale) {
  if (!pending.has(locale)) {
    pending.set(
      locale,
      api('questionLanguage', { locale })
        .then(({ entries }) => {
          loaded.set(locale, entries)
        })
        .finally(() => pending.delete(locale)),
    )
  }
  return pending.get(locale)
}

export function QuestionLanguage({ locale, children }) {
  const [, refresh] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState('')
  const entries = loaded.get(locale)
  useEffect(() => {
    if (entries) return
    let current = true
    dictionary(locale).then(
      () => current && refresh((n) => n + 1),
      () => current && setFailure(locale),
    )
    return () => {
      current = false
    }
  }, [locale, entries, attempt])
  return (
    <LanguageContext.Provider value={entries || {}}>
      {!entries &&
        (failure === locale ? (
          <div role="alert">
            The question language could not be loaded.{' '}
            <button
              type="button"
              onClick={() => {
                setFailure('')
                setAttempt((n) => n + 1)
              }}
            >
              Retry
            </button>
          </div>
        ) : (
          <p role="status">Loading question language…</p>
        ))}
      <div hidden={!entries}>{children}</div>
    </LanguageContext.Provider>
  )
}
