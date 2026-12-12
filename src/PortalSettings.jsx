import React, { useEffect, useState } from 'react'
import { responseLevels, responseLevelNames } from './data/settings.js'

// Portal-wide settings. Each section saves on its own, with its own revision.
export function PortalSettings({ api }) {
  const [view, setView] = useState(null)
  const [visibility, setVisibility] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    api('portalSettings')
      .then((result) => {
        if (!active) return
        setView(result)
        setVisibility(result.settings.responseVisibility)
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setBusy(false))
    return () => {
      active = false
    }
  }, [reload])

  const saved = view?.settings.responseVisibility
  const changed = saved && responseLevels.some((level) => visibility[level] !== saved[level])
  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api('savePortalSettings', {
        key: 'responseVisibility',
        value: visibility,
        revision: view.revisions.responseVisibility,
      })
      setView(result)
      setVisibility(result.settings.responseVisibility)
      setNotice('Settings saved.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="org-card">
      <h2>Settings</h2>
      {view && !view.ready && (
        <p className="fa-note">Apply database migration 024 before changing settings. Until then, every setting keeps its default.</p>
      )}
      {visibility && (
        <form className="fa-stack" onSubmit={save}>
          <fieldset className="fa-checks" disabled={busy || !view.ready}>
            <legend>Viewing submitted answers</legend>
            <small>
              For Sai Connect members whose district, state or national assignment lets them view submissions.
              With a level switched off, its viewers can still see which units have submitted, but cannot open the answers.
              A member with assignments at several levels uses the broadest one for each unit.
            </small>
            {responseLevels.map((level) => (
              <label className="fa-tick" key={level}>
                <input
                  type="checkbox"
                  checked={visibility[level]}
                  onChange={(e) => {
                    setVisibility({ ...visibility, [level]: e.target.checked })
                    setNotice('')
                  }}
                />
                {responseLevelNames[level]} viewers can open submitted answers
              </label>
            ))}
          </fieldset>
          <div className="fa-actions">
            <button className="primary" disabled={busy || !view.ready || !changed}>Save settings</button>
            {changed && (
              <button type="button" className="fa-action" disabled={busy} onClick={() => setVisibility(saved)}>
                Discard changes
              </button>
            )}
          </div>
        </form>
      )}
      {error && (
        <p className="fa-error" role="alert">
          {error}{' '}
          <button type="button" className="st-link" disabled={busy} onClick={() => setReload((n) => n + 1)}>
            Reload settings
          </button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!!view?.history?.length && (
        <details className="fa-disclosure">
          <summary>Recent changes</summary>
          <ul>
            {view.history.map((h, i) => (
              <li key={i}>
                {new Date(h.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} · {h.actor} · {h.detail}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
