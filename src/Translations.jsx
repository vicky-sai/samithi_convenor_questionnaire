import React, { useEffect, useState } from 'react'
import { api } from './api.js'
import { languages } from './data/catalog.js'

const groups = {
  sections: 'Sections and pillars',
  questions: 'Questions / Indicators',
  indicators: 'Evidence-only indicators',
  dataPoints: 'Sai Connect Data Points',
}
const captions = {
  label: 'Name or wording',
  description: 'Description',
  help: 'Explanatory notes',
  instructions: 'Answer instructions',
  subsection: 'Subheading',
  detailLabel: 'Follow-up prompt',
  unknownLabel: 'Unknown answer',
  totalLabel: 'Total',
}
const statuses = {
  changed: 'English changed',
  draft: 'Draft',
  reviewed: 'Reviewed',
  approved: 'Approved',
}
export function Translations({
  frameworks,
  frame,
  onFrameworkChange,
  editable = false,
  canApprove = false,
  onSaved,
}) {
  const [locale, setLocale] = useState('hi')
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [changes, setChanges] = useState({})
  const [reviews, setReviews] = useState({})
  const [filter, setFilter] = useState('all')
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let current = true
    setData(null)
    setError('')
    if (frame)
      api('translationList', { id: frame, locale }).then(
        (result) => {
          if (current) setData(result)
        },
        (err) => {
          if (current) setError(err.message)
        },
      )
    return () => {
      current = false
    }
  }, [frame, locale, reload])
  const key = (i) => i.group + ':' + i.id
  const matches = (f) =>
    filter === 'all' ||
    (filter === 'missing' ? !f.text.trim() : f.status === filter)
  const items = (data?.items || [])
    .filter((i) => i.fields.some(matches))
    .filter((i) =>
      (i.name + ' ' + (i.code || i.id))
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
  const item = items.find((i) => key(i) === selected) || items[0]
  const dirty =
    Object.keys(changes).length > 0 || Object.keys(reviews).length > 0
  const reset = () => {
    setChanges({})
    setReviews({})
    setError('')
    setNotice('')
  }
  function setReview(key, status) {
    setReviews((previous) => {
      const next = { ...previous }
      if (status) next[key] = status
      else delete next[key]
      return next
    })
  }
  async function save(e) {
    e.preventDefault()
    if (!dirty || busy || !item) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api('saveTranslation', {
        id: frame,
        locale,
        group: item.group,
        itemId: item.id,
        revision: data.revision,
        reviews: Object.entries(reviews).map(([key, status]) => ({
          key,
          status,
        })),
        changes: Object.entries(changes).map(([key, text]) => ({ key, text })),
      })
      reset()
      setSelected(key(item))
      setNotice('Translation saved to the draft.')
      setReload((v) => v + 1)
      await onSaved?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="fa-panel fa-stack">
      <h2>Translations</h2>
      {!editable && (
        <p>
          Translators edit the regional wording here. Use Frameworks to edit the
          English original.
        </p>
      )}
      <fieldset className="fa-unset fa-cols" disabled={busy || dirty}>
        {onFrameworkChange && (
          <label className="fa-field">
            Framework
            <select
              value={frame}
              onChange={(e) => {
                reset()
                onFrameworkChange(e.target.value)
                setSelected('')
              }}
            >
              {frameworks.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="fa-field">
          Translation language
          <select
            value={locale}
            onChange={(e) => {
              reset()
              setLocale(e.target.value)
            }}
          >
            {languages
              .filter((l) => l.id !== 'en')
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.english} · {l.name}
                </option>
              ))}
          </select>
        </label>
        <label className="fa-field">
          Find an item
          <input
            type="search"
            value={search}
            onChange={(e) => {
              reset()
              setSearch(e.target.value)
            }}
          />
        </label>
        <label className="fa-field">
          Show phrases
          <select
            value={filter}
            onChange={(e) => {
              reset()
              setFilter(e.target.value)
            }}
          >
            {Object.entries({
              all: 'All phrases',
              missing: 'Missing translation',
              ...statuses,
            }).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {items.length > 0 && (
          <label className="fa-field">
            Item to translate
            <select
              value={key(item)}
              onChange={(e) => {
                reset()
                setSelected(e.target.value)
              }}
            >
              {Object.entries(groups).map(([g, label]) => (
                <optgroup key={g} label={label}>
                  {items
                    .filter((i) => i.group === g)
                    .map((i) => (
                      <option key={i.id} value={key(i)}>
                        {i.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      {error && (
        <p className="fa-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && frame && <p role="status">Loading wording…</p>}
      {(!frame || (data && !item)) && <p>No matching items.</p>}
      {error && !dirty && (
        <button className="fa-action" onClick={() => setReload((v) => v + 1)}>
          Reload wording
        </button>
      )}
      {item && (
        <form onSubmit={save} className="fa-stack">
          <h3>{item.name}</h3>
          {item.fields.filter(matches).map((f) => (
            <div key={f.key} className="fa-child">
              <small>
                {[f.context, captions[f.prop]].filter(Boolean).join(' · ')}
              </small>
              <p lang="en">{f.english}</p>
              {f.previousEnglish && (
                <details>
                  <summary>Previous wording</summary>
                  <p lang="en">{f.previousEnglish}</p>
                  {f.previousText && <p lang={locale}>{f.previousText}</p>}
                </details>
              )}
              <label className="fa-field">
                {languages.find((l) => l.id === locale).english} translation
                <textarea
                  lang={locale}
                  dir="auto"
                  readOnly={!editable}
                  disabled={busy}
                  value={changes[f.key] ?? f.text}
                  maxLength={6000}
                  onChange={(e) => {
                    const next = { ...changes }
                    if (e.target.value === f.text) delete next[f.key]
                    else next[f.key] = e.target.value
                    setChanges(next)
                    setReview(f.key, null)
                    setNotice('')
                  }}
                />
              </label>
              <p>
                Review status ·{' '}
                <strong>
                  {
                    statuses[
                      reviews[f.key] ||
                        (Object.hasOwn(changes, f.key) ? 'draft' : f.status)
                    ]
                  }
                </strong>
              </p>
              {editable &&
                (reviews[f.key] === 'reviewed' ||
                  !['reviewed', 'approved'].includes(f.status) ||
                  Object.hasOwn(changes, f.key)) && (
                  <label className="fa-tick">
                    <input
                      type="checkbox"
                      checked={reviews[f.key] === 'reviewed'}
                      disabled={busy || !(changes[f.key] ?? f.text).trim()}
                      onChange={(e) =>
                        setReview(f.key, e.target.checked ? 'reviewed' : null)
                      }
                    />
                    Mark reviewed
                  </label>
                )}
              {canApprove && f.status === 'reviewed' && (
                <label className="fa-tick">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={reviews[f.key] === 'approved'}
                    onChange={(e) =>
                      setReview(f.key, e.target.checked ? 'approved' : null)
                    }
                  />
                  Approve translation
                </label>
              )}
            </div>
          ))}
          {(editable || canApprove) && (
            <div className="fa-actions">
              <button className="fa-action accent" disabled={!dirty || busy}>
                {canApprove ? 'Save approval' : 'Save translation'}
              </button>
              {dirty && (
                <button
                  className="fa-action"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    reset()
                    setReload((v) => v + 1)
                  }}
                >
                  Discard changes and reload
                </button>
              )}
            </div>
          )}
        </form>
      )}
    </section>
  )
}
