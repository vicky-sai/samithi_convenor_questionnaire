import React, { createContext, useContext, useEffect, useState } from 'react'
import { api } from './api.js'
import { englishOriginal } from './framework.js'

const LanguageContext = createContext({})
export const useQuestionDictionary = () => useContext(LanguageContext)

// A convenor answering in another language can show the original English wording under
// the question, its notes, fields and options. Off unless a question card turns it on.
const EnglishContext = createContext(false)
export const ShowEnglish = EnglishContext.Provider
export function useEnglishOriginal(lang) {
  const show = useContext(EnglishContext)
  const dictionary = useQuestionDictionary()
  return (value) => (show ? englishOriginal(value, lang, dictionary) : '')
}
export function EnglishOriginal({ value, lang, className = '' }) {
  const text = useEnglishOriginal(lang)(value)
  return text ? <span className={['sdf-english', className].filter(Boolean).join(' ')} lang="en">{text}</span> : null
}

// Each signed-in browser loads only the languages it opens.
const english = {}
const loaded = new Map()
const pending = new Map()
function dictionary(locale, release, key) {
  if (!pending.has(key)) {
    pending.set(
      key,
      Promise.all([api('questionLanguage', { locale, release }), import('./data/questionnaire-ui.js')])
        .then(([{ entries }, { questionnaireUI }]) => {
          loaded.set(key, { ...questionnaireUI[locale], ...entries })
        })
        .finally(() => pending.delete(key)),
    )
  }
  return pending.get(key)
}

// The same wording for a document built outside a QuestionLanguage tree, such as a
// downloaded questionnaire. English needs no dictionary.
export async function loadQuestionDictionary(locale, release) {
  if (locale === 'en') return english
  const key = locale + '/' + (release ?? 'latest')
  if (!loaded.has(key)) await dictionary(locale, release, key)
  return loaded.get(key) || {}
}

export function QuestionLanguage({ locale, release, children }) {
  const [, refresh] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState('')
  const key = locale + '/' + (release ?? 'latest')
  const entries = locale === 'en' ? english : loaded.get(key)
  useEffect(() => {
    if (entries) return
    let current = true
    dictionary(locale, release, key).then(
      () => current && refresh((n) => n + 1),
      () => current && setFailure(key),
    )
    return () => {
      current = false
    }
  }, [locale, release, key, entries, attempt])
  return (
    <LanguageContext.Provider value={entries || {}}>
      {!entries &&
        (failure === key ? (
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
