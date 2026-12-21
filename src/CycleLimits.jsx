import React, { useEffect, useRef, useState } from 'react'
import { useConfirmation } from './Confirmation.jsx'
import { SidePanel } from './SidePanel.jsx'
import { limitKeys, limitSettingName } from './data/limit-settings.js'
import { selectionInstruction } from './data/selection-instruction.js'

const targetKey = (t) => t.question + '|' + JSON.stringify(t.path)
const targetName = (t) => t.code + ' · ' + t.label + (t.field ? ' › ' + t.field : '')
// Every word of the search appears in the question's code, wording, part or pillar.
const matches = (t, words) => {
  const text = [t.code, t.label, t.field, t.sectionName].join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}
const typeName = { number: 'Whole number', decimal: 'Number', date: 'Date', multi: 'Multi-select' }

// The editor's values for limits: text for numbers and dates, a code and a list of codes for
// the answers that set the maximum.
function editable(type, settings) {
  const values = {}
  for (const key of limitKeys(type))
    values[key] = key === 'maxFields' ? settings[key] || [] : settings[key] == null ? '' : String(settings[key])
  return values
}
// The limits as the server takes them; blank removes one, and a number that does not read
// as one stays text, for the check below to report.
function limits(type, values) {
  const settings = {}
  for (const key of limitKeys(type)) {
    const value = values[key]
    if (key === 'maxFields') settings[key] = value.length ? value : null
    else if (value === '') settings[key] = null
    else if (['min', 'max'].includes(key)) settings[key] = Number.isFinite(Number(value)) ? Number(value) : value
    else settings[key] = value
  }
  return settings
}
const blank = (value) => value === null || value === undefined || (Array.isArray(value) && !value.length)
const same = (a, b) => (blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b)

// Changes the answer limits of a question in the published version an in-progress cycle uses:
// the range of a number or date, the earlier answers that set its maximum, and how many
// options a multi-select answer takes. The server says, before saving, which cycles and
// answers are affected and which working drafts get the change.
export function CycleLimits({ cycle, frameworks, api, refresh, onClose, onDone }) {
  const ask = useConfirmation()
  // The unit categories to change the limits for; null until chosen, which means all of the cycle's.
  const [categories, setCategories] = useState(null)
  const [reload, setReload] = useState(0)
  const [data, setData] = useState(null)
  const [target, setTarget] = useState('')
  const [pillar, setPillar] = useState('')
  const [search, setSearch] = useState('')
  const [detail, setDetail] = useState(null)
  const [values, setValues] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const sending = useRef(false)
  const reloaded = useRef('')
  useEffect(() => {
    let live = true
    setBusy(true)
    setError(reloaded.current)
    reloaded.current = ''
    api('cycleLimits', { cycleId: cycle.id, categories })
      .then((d) => {
        if (!live) return
        setData(d)
        setTarget((key) => (d.targets.some((t) => targetKey(t) === key) ? key : ''))
        setPillar((id) => (d.sections.some((s) => s.id === id) ? id : ''))
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setBusy(false))
    return () => {
      live = false
    }
  }, [cycle.id, categories, reload])
  const chosen = data?.targets.find((t) => targetKey(t) === target)
  // The chosen part's limits in every chosen version, and the answers that can set its maximum.
  useEffect(() => {
    setDetail(null)
    if (!chosen) return
    let live = true
    api('cycleLimits', { cycleId: cycle.id, categories: data.chosen.map((x) => x.category), question: chosen.question, path: chosen.path })
      .then((d) => {
        if (!live) return
        setDetail(d.detail)
        setValues(editable(d.detail.type, d.detail.settings))
      })
      .catch((e) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [data, target])
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (data?.targets || []).filter((t) => (!pillar || t.section === pillar) && matches(t, words))
  const type = detail?.type
  const next = detail ? limits(type, values) : {}
  const changes = detail ? limitKeys(type).filter((key) => !same(next[key], detail.settings[key] ?? null)) : []
  const name = (id) => detail?.choices.find((c) => c.id === id)?.name || detail?.names[id] || id
  const show = (key, value) =>
    blank(value) ? 'none' : key === 'maxField' ? name(value) : key === 'maxFields' ? value.map(name).join(', ') : String(value)
  const differ = detail?.versions.some((v) => JSON.stringify(v.settings) !== JSON.stringify(detail.versions[0].settings))
  async function submit(e) {
    e.preventDefault()
    if (sending.current || busy || !detail || !changes.length) return
    sending.current = true
    setBusy(true)
    setError('')
    const request = {
      cycleId: cycle.id,
      categories: data.chosen.map((x) => x.category),
      revision: data.revision,
      question: detail.question,
      path: detail.path,
      settings: Object.fromEntries(changes.map((key) => [key, next[key]])),
    }
    try {
      let result
      try {
        result = await api('changeCycleLimits', request)
      } catch (err) {
        if (!err.confirmRequired) throw err
        if (!(await ask('Change these answer limits?', err.message, 'Change limits'))) return
        result = await api('changeCycleLimits', { ...request, confirm: true })
      }
      onDone(result)
    } catch (err) {
      setError(err.message)
      if (err.status === 409) {
        await refresh().catch(() => {})
        reloaded.current = err.message
        setReload((n) => n + 1)
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  // The same names the cycle cards show.
  const categoryName = (id) => frameworks.find((f) => f.id === id)?.label || data?.names?.[id] || id
  // "Bhajan Mandali and Samithi: version 2", or one entry per version when they differ.
  const versionLine = () => {
    const byVersion = new Map()
    for (const x of data.chosen) byVersion.set(x.version, [...(byVersion.get(x.version) || []), categoryName(x.category)])
    return [...byVersion].map(([version, names]) => names.join(' and ') + ': version ' + version).join(' · ')
  }
  const picked = new Set((data?.chosen || []).map((x) => x.category))
  function toggleCategory(id, on) {
    const next = data.categories.filter((c) => (c === id ? on : picked.has(c)))
    if (next.length) setCategories(next)
  }
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }))
  const numberField = (key, attributes) => (
    <label className="fa-field">
      {limitSettingName(key, type) + (key === 'max' && type !== 'multi' ? ' (optional)' : '')}
      <input type="number" inputMode="decimal" value={values[key]} {...attributes}
        onChange={(e) => set(key, e.target.value)} />
    </label>
  )
  // The answers that can set the maximum, with any chosen one the list no longer offers.
  const choices = detail ? [...detail.choices] : []
  for (const id of [values.maxField, ...(values.maxFields || [])].filter(Boolean))
    if (!choices.some((c) => c.id === id)) choices.push({ id, name: name(id) })
  const multiPreview = type === 'multi' && Number.isSafeInteger(next.min ?? 0) && Number.isSafeInteger(next.max ?? 1)
    ? selectionInstruction({ min: next.min ?? undefined, max: next.max ?? undefined })
    : ''
  return (
    <SidePanel title="Change answer limits" onClose={() => !sending.current && onClose()}>
      <form className="fa-dialog-body fa-stack" onSubmit={submit}>
        <p>
          Change how many options a multi-select answer takes, the range a number or date accepts, or the earlier answers that
          set its maximum, in the version <strong>{cycle.name}</strong> uses for each chosen unit category. Every cycle using
          that version works with the new limits, and they are copied into the framework’s working drafts. In cycles that take
          answers, answers the new limits do not accept are cleared, and submitted questionnaires with one are reopened. You see
          how many before anything is saved.
        </p>
        {data?.categories.length > 1 && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>Change for these unit categories</legend>
            {data.categories.map((c) => (
              <label key={c} className="fa-tick">
                <input type="checkbox" checked={picked.has(c)} disabled={picked.has(c) && picked.size === 1}
                  onChange={(e) => toggleCategory(c, e.target.checked)} />
                {categoryName(c)}
              </label>
            ))}
          </fieldset>
        )}
        {data && <small>{versionLine()}</small>}
        {data?.shared.length > 0 && (
          <small>
            {data.shared.map(categoryName).join(' and ')} {data.shared.length > 1 ? 'use' : 'uses'} the same version, so the
            new limits apply there too.
          </small>
        )}
        {busy && !data && <p role="status">Loading…</p>}
        {data && (
          <fieldset className="fa-unset fa-stack" disabled={busy}>
            <div className="fa-cols">
              <label className="fa-field">
                Pillar or section
                <select value={pillar} onChange={(e) => setPillar(e.target.value)}>
                  <option value="">All pillars and sections</option>
                  {data.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="fa-field">
                Find a question
                <input type="search" value={search} placeholder="Code or words" onChange={(e) => setSearch(e.target.value)} />
              </label>
            </div>
            <fieldset className="fa-checks fa-option-list">
              <legend>Question or answer field</legend>
              <small role="status">
                {shown.length
                  ? shown.length + (shown.length === 1 ? ' answer shown.' : ' answers shown.')
                  : 'No answer matches. Choose another pillar or change the search.'}
              </small>
              {picked.size > 1 && <small>Only answers in every chosen unit category are listed.</small>}
              <div className="fa-scroll">
                {shown.map((t) => (
                  <label key={targetKey(t)} className="fa-tick">
                    <input type="radio" name="answer-limit-question" checked={target === targetKey(t)}
                      onChange={() => setTarget(targetKey(t))} />
                    <span>
                      <strong>{t.code}</strong>
                      {t.label}
                      {t.field && ' › ' + t.field}
                      <small>{typeName[t.type]}{!pillar && ' · ' + t.sectionName}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {chosen && !detail && !error && <p role="status">Loading the limits…</p>}
            {chosen && detail && (
              <fieldset className="fa-rule-fields">
                <legend>Limits of {targetName(chosen)}</legend>
                {differ && (
                  <small>
                    The chosen unit categories have different limits now:{' '}
                    {detail.versions.map((v) => v.categories.join(' and ') + ' (version ' + v.version + '): ' +
                      (limitKeys(type).filter((key) => !blank(v.settings[key]))
                        .map((key) => limitSettingName(key, type) + ' ' + show(key, v.settings[key])).join(', ') || 'no limits'))
                      .join(' · ')}
                    . The values below are the first category’s; saving gives them all the same limits.
                  </small>
                )}
                {type === 'multi' && (
                  <>
                    <div className="fa-cols">
                      {numberField('min', { min: 0, step: 1 })}
                      {numberField('max', { min: 1, step: 1 })}
                    </div>
                    <small>Leave both blank for all applicable options. Use the same number in both for an exact count.</small>
                    {multiPreview && <span aria-live="polite">Respondents see: {multiPreview}</span>}
                  </>
                )}
                {['number', 'decimal'].includes(type) && (
                  <div className="fa-cols">
                    {numberField('min', { step: type === 'number' ? 1 : 'any' })}
                    {numberField('max', { step: type === 'number' ? 1 : 'any' })}
                  </div>
                )}
                {type === 'date' && (
                  <div className="fa-cols">
                    {['minDate', 'maxDate'].map((key) => (
                      <label key={key} className="fa-field">
                        {limitSettingName(key, type)}
                        <input type="date" value={values[key]} onChange={(e) => set(key, e.target.value)} />
                      </label>
                    ))}
                  </div>
                )}
                {['number', 'decimal', 'date'].includes(type) && (
                  <>
                    <label className="fa-field">
                      {limitSettingName('maxField', type)}
                      <select value={values.maxField} onChange={(e) => set('maxField', e.target.value)}>
                        <option value="">None</option>
                        {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </label>
                    <fieldset className="fa-rule-fields">
                      <legend>{limitSettingName('maxFields', type)}</legend>
                      <small>Each available answer sets an upper limit. The lowest limit applies.</small>
                      <div className="fa-scroll">
                        {choices.map((c) => (
                          <label key={c.id} className="fa-tick">
                            <input type="checkbox" checked={values.maxFields.includes(c.id)}
                              onChange={(e) => set('maxFields', e.target.checked
                                ? [...values.maxFields, c.id]
                                : values.maxFields.filter((id) => id !== c.id))} />
                            {c.name}
                          </label>
                        ))}
                        {!choices.length && <small>No earlier answer can set the maximum.</small>}
                      </div>
                    </fieldset>
                    <small>
                      Only earlier answers can set the maximum. An answer that is hidden, unanswered or “I don’t know” sets no limit.
                    </small>
                  </>
                )}
                {changes.length > 0 && (
                  <ul aria-live="polite">
                    {changes.map((key) => (
                      <li key={key}>
                        {limitSettingName(key, type)}: {show(key, detail.settings[key])} → {show(key, next[key])}
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>
            )}
            {data.drafts.length > 0 && <small>Working drafts: {data.drafts.join(', ')}</small>}
          </fieldset>
        )}
        {error && <p className="fa-error" role="alert">{error}</p>}
        <div className="fa-line">
          <button type="button" className="fa-action" disabled={sending.current} onClick={onClose}>Cancel</button>
          {data && (
            <button type="submit" className="fa-action accent" disabled={busy || !detail || !changes.length}>
              {busy && sending.current ? 'Checking…' : 'Change limits'}
            </button>
          )}
        </div>
      </form>
    </SidePanel>
  )
}
