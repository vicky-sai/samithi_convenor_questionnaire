import React, { useEffect, useState } from 'react'
import { responseLevels, responseLevelNames, regionalLanguages } from './data/settings.js'
import { maintenanceNoteLimit } from './data/maintenance.js'
import { useConfirmation } from './Confirmation.jsx'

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
  {
    key: 'respondentLanguages',
    title: 'Languages available to respondents',
    text: 'The languages convenors and office bearers can choose on the first page and under Form options. English is always available. ' +
      'A language switched off is hidden from them, but translators can still work on it under Translations, and publishing a framework ' +
      'does not need its translations. Switching a language on lists the phrases it still lacks or that wait for approval, and asks first.',
    options: regionalLanguages.map(({ id, english }) => [id, english]),
  },
]

// What a language switched on still lacks, as sentences for the confirmation.
function gapSentences(gaps) {
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many)
  return regionalLanguages
    .filter(({ id }) => gaps[id]?.length)
    .map(({ id, english }) => english + ': ' + gaps[id].map((g) => {
      const parts = [
        g.missing && count(g.missing, 'phrase has no translation', 'phrases have no translation'),
        g.unapproved && count(g.unapproved, 'translation waits for approval', 'translations wait for approval'),
      ].filter(Boolean).join(' and ')
      return (g.draft ? 'in the ' + g.framework + ' draft, ' : 'in ' + g.framework + ' version ' + g.version + ', ') + parts
    }).join('; ') + '.')
}

// Maintenance mode, for system administrators only. While it is on, only the one who
// switched it on uses the portal.
function MaintenanceMode({ api, maintenance, onChange }) {
  const ask = useConfirmation()
  const [note, setNote] = useState(maintenance.note)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const typed = note.replace(/\s+/g, ' ').trim()

  async function change(mode) {
    if (mode === 'on' && !(await ask(
      'Switch on maintenance mode?',
      'Only you will be able to use the portal. Everyone else will be told it is closed for maintenance ' +
        'when they sign in or on their next action.',
      'Switch on',
    ))) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api('maintenance', { mode, ...(mode !== 'off' && { note }) })
      onChange(result)
      setNote(result.note)
      setNotice(mode === 'on' ? 'Maintenance mode is on.' : mode === 'off' ? 'Maintenance mode is off.' : 'Note saved.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="fa-stack">
      <fieldset className="fa-checks" disabled={busy || !maintenance.ready}>
        <legend>Maintenance mode</legend>
        <small>
          For deployments and other work that needs the portal to itself. While it is on, only you can use the portal.
          Everyone else, including other administrators, translators, convenors and office bearers, is told “The portal is
          closed for maintenance” with your note when they sign in or on their next action. Answers they have not saved
          stay on their page. Another system administrator can sign in to take it over or switch it off.
        </small>
        {!maintenance.ready && <p className="fa-note">Apply database migration 024 before using maintenance mode.</p>}
        <p><strong>{maintenance.on ? 'On. Only you can use the portal.' : 'Off.'}</strong></p>
        <label className="fa-field">
          Note for everyone else (optional)
          <input value={note} maxLength={maintenanceNoteLimit} placeholder="Back by 6 pm"
            onChange={(e) => {
              setNote(e.target.value)
              setNotice('')
            }} />
        </label>
        <div className="fa-actions">
          {maintenance.on ? (
            <>
              <button type="button" className="primary" onClick={() => change('off')}>Switch off maintenance mode</button>
              {typed !== maintenance.note && (
                <button type="button" className="fa-action" onClick={() => change('note')}>Save note</button>
              )}
            </>
          ) : (
            <button type="button" className="primary" onClick={() => change('on')}>Switch on maintenance mode</button>
          )}
        </div>
      </fieldset>
      {error && <p className="fa-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  )
}

export function PortalSettings({ api, settings: allowed = true, maintenance, onMaintenance }) {
  const ask = useConfirmation()
  const [view, setView] = useState(null)
  const [values, setValues] = useState(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!allowed) return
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
      // A language switched on: list what it still lacks in each framework, and ask first.
      const switchedOn = changedKeys.includes('respondentLanguages')
        ? regionalLanguages.filter(({ id }) => values.respondentLanguages[id] && !saved.respondentLanguages[id])
        : []
      if (switchedOn.length) {
        const { gaps } = await api('languageGaps', { locales: switchedOn.map(({ id }) => id) })
        const sentences = gapSentences(gaps)
        if (sentences.length && !(await ask(
          'Make languages with incomplete translations available?',
          sentences.join(' ') + ' Respondents see English wherever a translation is missing, ' +
            'and a draft cannot be published until these languages are complete and approved.',
          'Make available',
        )))
          return
      }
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
      {maintenance && <MaintenanceMode api={api} maintenance={maintenance} onChange={onMaintenance} />}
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
