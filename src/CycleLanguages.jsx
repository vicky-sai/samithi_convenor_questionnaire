// The languages a cycle's convenors and office bearers can choose in their form. The cycle
// follows Settings → Languages available to respondents until it is given a list of its own,
// which then replaces the portal-wide list for this cycle. Admin pages and translation work
// are not affected.
import React, { useEffect, useState } from 'react'
import { SidePanel } from './SidePanel.jsx'
import { useConfirmation } from './Confirmation.jsx'
import { languages } from './data/catalog.js'
import { cycleLanguageIds, gapSentences, regionalLanguages } from './data/settings.js'

export const languageNames = (ids) =>
  languages.filter((l) => ids.includes(l.id)).map((l) => l.english).join(', ')
const ownList = (ids) => Object.fromEntries(regionalLanguages.map(({ id }) => [id, ids.includes(id)]))
const same = (a, b) => JSON.stringify(a && ownList(cycleLanguageIds(a))) === JSON.stringify(b && ownList(cycleLanguageIds(b)))

export function CycleLanguages({ cycle, api, onSaved, onClose, onStale }) {
  const ask = useConfirmation()
  const [portal, setPortal] = useState(null)
  const [value, setValue] = useState(cycle.languages ? ownList(cycleLanguageIds(cycle.languages)) : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    api('languages')
      .then((r) => live && setPortal(r.languages))
      .catch((e) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [])

  const unchanged = same(value, cycle.languages || null)
  async function save(e) {
    e.preventDefault()
    if (busy || !portal || unchanged) return
    setBusy(true)
    setError('')
    try {
      // Languages respondents could not choose before, but can after this change.
      const before = cycleLanguageIds(cycle.languages || null, portal)
      const added = cycleLanguageIds(value, portal).filter((id) => id !== 'en' && !before.includes(id))
      if (added.length) {
        const { gaps } = await api('cycleLanguageGaps', { id: cycle.id, locales: added })
        const sentences = gapSentences(gaps)
        if (sentences.length && !(await ask(
          'Offer languages with incomplete translations?',
          sentences.join(' ') + ' Convenors see English wherever a translation is missing.',
          'Offer them',
        )))
          return
      }
      const result = await api('setCycleLanguages', { id: cycle.id, revision: cycle.revision, languages: value })
      onSaved(result)
    } catch (err) {
      setError(err.message)
      // Another session changed the cycle: reload the list, then reopen this panel.
      if (err.status === 409) await onStale?.().catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  const own = value !== null
  const ids = cycleLanguageIds(value, portal || ['en'])
  return (
    <SidePanel title="Languages" onClose={() => !busy && onClose()}>
      <form className="fa-dialog-body fa-stack" onSubmit={save}>
        <p>
          The languages convenors and office bearers can choose in their <strong>{cycle.name}</strong> form.
          English is always available. Admin pages and translation work are not affected. A convenor using a
          language that is no longer offered sees the form in English.
        </p>
        <fieldset className="cp-choice" disabled={busy}>
          <legend>Languages offered</legend>
          <label className="fa-tick">
            <input type="radio" checked={!own} onChange={() => setValue(null)} />
            As in Settings
          </label>
          <small>{portal ? languageNames(portal) : 'Loading…'}</small>
          <label className="fa-tick">
            <input type="radio" checked={own} disabled={!portal}
              onChange={() => setValue(ownList(portal))} />
            Choose for this cycle
          </label>
        </fieldset>
        {own && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>Languages in this cycle</legend>
            <label className="fa-tick">
              <input type="checkbox" checked disabled />
              English
            </label>
            {regionalLanguages.map(({ id, english }) => (
              <label className="fa-tick" key={id}>
                <input type="checkbox" checked={ids.includes(id)}
                  onChange={(e) => setValue({ ...value, [id]: e.target.checked })} />
                {english}
              </label>
            ))}
          </fieldset>
        )}
        {error && <p className="fa-error" role="alert">{error}</p>}
        <div className="fa-line">
          <button type="button" className="fa-action" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="fa-action accent" disabled={busy || !portal || unchanged}>
            {busy ? 'Saving…' : 'Save languages'}
          </button>
        </div>
      </form>
    </SidePanel>
  )
}
