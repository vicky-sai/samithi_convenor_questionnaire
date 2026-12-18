import React, { useEffect, useRef, useState } from 'react'
import { useConfirmation } from './Confirmation.jsx'
import { SidePanel } from './SidePanel.jsx'

const targetKey = (t) => t.question + '|' + JSON.stringify(t.path)
const targetName = (t) => t.code + ' · ' + t.label + (t.field ? ' › ' + t.field : '')
// Every word of the search appears in the question's code, wording, part or pillar.
const matches = (t, words) => {
  const text = [t.code, t.label, t.field, t.sectionName].join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}
// A code suggested from the English wording, such as "twice-a-month".
const suggestCode = (text) =>
  text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)

// Adds a new answer option to a question of the published version an in-progress cycle
// uses. The server copies it into the framework's working drafts and says, before saving,
// where it is switched on and which drafts are skipped.
export function CycleOptionAdd({ cycle, frameworks, api, refresh, onClose, onDone }) {
  const ask = useConfirmation()
  // The unit categories to add the option for; null until chosen, which means all of the cycle's.
  const [categories, setCategories] = useState(null)
  const [reload, setReload] = useState(0)
  const [data, setData] = useState(null)
  const [target, setTarget] = useState('')
  const [pillar, setPillar] = useState('')
  const [search, setSearch] = useState('')
  const [wording, setWording] = useState('')
  const [code, setCode] = useState('')
  const [codeEdited, setCodeEdited] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const sending = useRef(false)
  const reloaded = useRef('')
  useEffect(() => {
    let live = true
    setBusy(true)
    setError(reloaded.current)
    reloaded.current = ''
    api('cycleOptions', { cycleId: cycle.id, categories })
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
  const taken = chosen?.options.some((o) => o.id === code)
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (data?.targets || []).filter((t) => (!pillar || t.section === pillar) && matches(t, words))
  async function submit(e) {
    e.preventDefault()
    if (sending.current || busy || !chosen) return
    sending.current = true
    setBusy(true)
    setError('')
    const request = {
      cycleId: cycle.id,
      categories: data.chosen.map((x) => x.category),
      revision: data.revision,
      question: chosen.question,
      path: chosen.path,
      option: code,
      label: wording.trim(),
    }
    try {
      let result
      try {
        result = await api('addCycleOption', request)
      } catch (err) {
        if (!err.confirmRequired) throw err
        if (!(await ask('Add this answer option?', err.message, 'Add option'))) return
        result = await api('addCycleOption', { ...request, confirm: true })
      }
      onDone({ ...result, label: request.label })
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
  return (
    <SidePanel title="Add an answer option" onClose={() => !sending.current && onClose()}>
      <form className="fa-dialog-body fa-stack" onSubmit={submit}>
        <p>
          A new answer option is added at the end of a question’s answers in the version <strong>{cycle.name}</strong> uses
          for each chosen unit category, and copied into the framework’s working drafts. Nothing already in the version changes,
          and answers already given stay as they are.
        </p>
        {data?.categories.length > 1 && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>Add for these unit categories</legend>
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
              <legend>Question</legend>
              <small role="status">
                {shown.length
                  ? shown.length + (shown.length === 1 ? ' question' : ' questions') + ' shown.'
                  : 'No question matches. Choose another pillar or change the search.'}
              </small>
              {picked.size > 1 && <small>Only questions in every chosen unit category are listed.</small>}
              <div className="fa-scroll">
                {shown.map((t) => (
                  <label key={targetKey(t)} className="fa-tick">
                    <input type="radio" name="answer-option-question" checked={target === targetKey(t)}
                      onChange={() => setTarget(targetKey(t))} />
                    <span>
                      <strong>{t.code}</strong>
                      {t.label}
                      {t.field && ' › ' + t.field}
                      {!pillar && <small>{t.sectionName}</small>}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {chosen && (
              <small>
                Chosen: {targetName(chosen)} · Current answers:{' '}
                {chosen.options.map((o) => o.label + (o.active ? '' : ' (switched off)')).join(' · ')}
              </small>
            )}
            <label className="fa-field">
              English wording
              <input value={wording} maxLength={500}
                onChange={(e) => {
                  setWording(e.target.value)
                  if (!codeEdited) setCode(suggestCode(e.target.value))
                }} />
            </label>
            <label className="fa-field">
              Option code
              <input value={code} maxLength={250}
                onChange={(e) => {
                  setCode(e.target.value)
                  setCodeEdited(true)
                }} />
            </label>
            <small>
              The code identifies the answer in reports and cannot change later. Respondents using another language see the English
              wording until it is translated: translate it in a working draft, then choose <strong>Apply translation fixes from draft</strong>.
            </small>
            {taken && <p className="fa-error">{chosen.code} already has an answer option with this code.</p>}
            {data.drafts.length > 0 && <small>Working drafts: {data.drafts.join(', ')}</small>}
          </fieldset>
        )}
        {error && <p className="fa-error" role="alert">{error}</p>}
        <div className="fa-line">
          <button type="button" className="fa-action" disabled={sending.current} onClick={onClose}>Cancel</button>
          {data && (
            <button type="submit" className="fa-action accent" disabled={busy || !chosen || !wording.trim() || !code || taken}>
              {busy && sending.current ? 'Adding…' : 'Add option'}
            </button>
          )}
        </div>
      </form>
    </SidePanel>
  )
}
