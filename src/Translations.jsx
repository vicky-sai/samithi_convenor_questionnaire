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
  help: 'Help text',
  subsection: 'Subheading',
  detailLabel: 'Follow-up prompt',
  unknownLabel: 'Unknown answer',
  totalLabel: 'Total',
}
export function Translations({
  frameworks,
  frame,
  onFrameworkChange,
  editable = false,
}) {
  const [locale, setLocale] = useState('hi')
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [changes, setChanges] = useState({})
  const [review, setReview] = useState('')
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
  const items = (data?.items || []).filter((i) =>
    (i.name + ' ' + i.id).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const item = items.find((i) => key(i) === selected) || items[0]
  const dirty =
    Object.keys(changes).length > 0 ||
    Boolean(review && review !== item?.status)
  const reset = () => {
    setChanges({})
    setReview('')
    setError('')
    setNotice('')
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
        status: review || item.status,
        changes: Object.entries(changes).map(([key, text]) => ({ key, text })),
      })
      reset()
      setSelected(key(item))
      setNotice('Translation saved to the draft.')
      setReload((v) => v + 1)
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
          {item.fields.map((f) => (
            <div key={f.key} className="fa-child">
              <small>
                {[f.context, captions[f.prop]].filter(Boolean).join(' · ')}
              </small>
              <p lang="en">{f.english}</p>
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
                    setNotice('')
                  }}
                />
              </label>
            </div>
          ))}
          <label className="fa-field">
            Review status
            <select
              disabled={!editable || busy}
              value={review || item.status}
              onChange={(e) => {
                setReview(e.target.value)
                setNotice('')
              }}
            >
              <option value="draft">Draft</option>
              <option value="reviewed">Reviewed</option>
            </select>
          </label>
          {editable && (
            <div className="fa-actions">
              <button className="fa-action accent" disabled={!dirty || busy}>
                Save translation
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
