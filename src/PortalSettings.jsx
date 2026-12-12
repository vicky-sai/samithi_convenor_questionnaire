import React, { useEffect, useState } from 'react'
import { responseLevels, responseLevelNames } from './data/settings.js'

const levelOptions = (text) => responseLevels.map((level) => [level, responseLevelNames[level] + ' viewers ' + text])

// Each section is one stored setting with its own revision.
const sections = [
  {
    key: 'responseVisibility',
    title: 'Viewing submitted answers',
    text: 'For Sai Connect members whose district, state or national assignment lets them view submissions. ' +
      'With a level switched off, its viewers can still see which units have submitted, but cannot open the answers. ' +
      'A member with assignments at several levels uses the broadest one for each unit.',
    options: levelOptions('can open submitted answers'),
  },
  {
    key: 'responseExport',
    title: 'Printing and downloading answers',
    text: 'For the same viewers, separately from viewing. A level that cannot open answers cannot print or download them either.',
    options: levelOptions('can print and download answers'),
    needs: 'responseVisibility',
  },
  {
    key: 'gradeVisibility',
    title: 'Pillar and overall grades',
    text: 'For the same viewers: whether the submitted answers they open also show the unit’s pillar and overall grades and their findings. ' +
      'A level that cannot open answers does not see grades either. Portal accounts see grades with the View dashboards permission; convenors do not see them.',
    options: levelOptions('can see pillar and overall grades'),
    needs: 'responseVisibility',
  },
  {
    key: 'reopenOnNewQuestions',
    title: 'Questions added to an in-progress cycle',
    text: 'When questions switched on in an in-progress cycle apply to a unit that has already submitted. ' +
      'Switched off, the questionnaire stays submitted. Saving the cycle lists those units, and they are reopened by hand from View Submissions.',
    options: [['automatic', 'Reopen those submitted questionnaires automatically']],
  },
  {
    key: 'previousCycleAnswers',
    title: 'Previous cycle answers',
    text: 'Convenors see the answers their unit submitted in its most recent earlier cycle, read-only, beside each question and under Form options. ' +
      'Nothing is copied into the new cycle.',
    options: [['convenors', 'Convenors can see their unit’s previous cycle answers']],
  },
]

export function PortalSettings({ api }) {
  const [view, setView] = useState(null)
  const [values, setValues] = useState(null)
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
        setValues(result.settings)
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setBusy(false))
    return () => {
      active = false
    }
  }, [reload])

  const saved = view?.settings
  const changedKeys = saved
    ? sections.filter(({ key, options }) => options.some(([option]) => values[key][option] !== saved[key][option])).map((s) => s.key)
    : []
  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      for (const key of changedKeys) {
        const result = await api('savePortalSettings', { key, value: values[key], revision: view.revisions[key] })
        setView(result)
      }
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
      {values && (
        <form className="fa-stack" onSubmit={save}>
          {sections.map(({ key, title, text, options, needs }) => (
            <fieldset key={key} className="fa-checks" disabled={busy || !view.ready}>
              <legend>{title}</legend>
              <small>{text}</small>
              {options.map(([option, label]) => (
                <label className="fa-tick" key={option}>
                  <input
                    type="checkbox"
                    disabled={needs && !values[needs][option]}
                    checked={values[key][option] && (!needs || values[needs][option])}
                    onChange={(e) => {
                      setValues({ ...values, [key]: { ...values[key], [option]: e.target.checked } })
                      setNotice('')
                    }}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          ))}
          <div className="fa-actions">
            <button className="primary" disabled={busy || !view.ready || !changedKeys.length}>Save settings</button>
            {changedKeys.length > 0 && (
              <button type="button" className="fa-action" disabled={busy} onClick={() => setValues(saved)}>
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
