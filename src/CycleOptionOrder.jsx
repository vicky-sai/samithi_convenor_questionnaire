import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useConfirmation } from './Confirmation.jsx'
import { SidePanel } from './SidePanel.jsx'

const targetKey = (t) => t.question + '|' + JSON.stringify(t.path)
// Every word of the search appears in the question's code, wording, part or pillar.
const matches = (t, words) => {
  const text = [t.code, t.label, t.field, t.sectionName].join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}

// Changes the order of a question's answer options in the published version an in-progress
// cycle uses. The server copies it into the framework's working drafts and says, before
// saving, which drafts are skipped. Answers are kept by their codes, so nothing given changes.
export function CycleOptionOrder({ cycle, frameworks, api, refresh, onClose, onDone }) {
  const ask = useConfirmation()
  // The unit categories to reorder for; null until chosen, which means all of the cycle's.
  const [categories, setCategories] = useState(null)
  const [reload, setReload] = useState(0)
  const [data, setData] = useState(null)
  const [target, setTarget] = useState('')
  const [pillar, setPillar] = useState('')
  const [search, setSearch] = useState('')
  // The new order of the chosen question's options, as option codes.
  const [order, setOrder] = useState([])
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
  // Only questions with at least two answers can be reordered.
  const targets = (data?.targets || []).filter((t) => t.options.length > 1)
  const chosen = targets.find((t) => targetKey(t) === target)
  // A new question, or the same one read again, starts from its current order.
  useEffect(() => {
    setOrder(chosen ? chosen.options.map((o) => o.id) : [])
  }, [chosen])
  const current = chosen ? chosen.options.map((o) => o.id) : []
  const changed = order.length === current.length && order.some((id, i) => id !== current[i])
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = targets.filter((t) => (!pillar || t.section === pillar) && matches(t, words))
  const optionOf = (id) => chosen?.options.find((o) => o.id === id)
  function move(index, step) {
    const next = [...order]
    ;[next[index], next[index + step]] = [next[index + step], next[index]]
    setOrder(next)
  }
  async function submit(e) {
    e.preventDefault()
    if (sending.current || busy || !chosen || !changed) return
    sending.current = true
    setBusy(true)
    setError('')
    const request = {
      cycleId: cycle.id,
      categories: data.chosen.map((x) => x.category),
      revision: data.revision,
      question: chosen.question,
      path: chosen.path,
      order,
    }
    try {
      let result
      try {
        result = await api('reorderCycleOptions', request)
      } catch (err) {
        if (!err.confirmRequired) throw err
        if (!(await ask('Reorder these answer options?', err.message, 'Reorder'))) return
        result = await api('reorderCycleOptions', { ...request, confirm: true })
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
  return (
    <SidePanel title="Reorder answer options" onClose={() => !sending.current && onClose()}>
      <form className="fa-dialog-body fa-stack" onSubmit={submit}>
        <p>
          Change the order in which a question’s answers are shown, in the version <strong>{cycle.name}</strong> uses for each
          chosen unit category. The new order is copied into the framework’s working drafts. Answers already given, submissions,
          reports and fulfilment rules stay as they are.
        </p>
        {data?.categories.length > 1 && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>Reorder for these unit categories</legend>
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
                    <input type="radio" name="answer-order-question" checked={target === targetKey(t)}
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
              <fieldset className="fa-checks">
                <legend>Answers in the order respondents see them</legend>
                <ol className="fa-stack fa-order-list">
                  {order.map((id, i) => {
                    const o = optionOf(id)
                    const name = (o?.label || id) + (o && !o.active ? ' (switched off)' : '')
                    return (
                      <li key={id} className="fa-line">
                        <span>{name}</span>
                        <span className="fa-order">
                          <button type="button" className="fa-action" aria-label={'Move ' + name + ' earlier'} title="Move earlier"
                            disabled={i === 0} onClick={() => move(i, -1)}>
                            <ChevronUp size={16} aria-hidden="true" />
                          </button>
                          <button type="button" className="fa-action" aria-label={'Move ' + name + ' later'} title="Move later"
                            disabled={i === order.length - 1} onClick={() => move(i, 1)}>
                            <ChevronDown size={16} aria-hidden="true" />
                          </button>
                        </span>
                      </li>
                    )
                  })}
                </ol>
                {changed && (
                  <button type="button" className="text-button" onClick={() => setOrder(current)}>Undo changes to the order</button>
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
            <button type="submit" className="fa-action accent" disabled={busy || !chosen || !changed}>
              {busy && sending.current ? 'Saving…' : 'Save order'}
            </button>
          )}
        </div>
      </form>
    </SidePanel>
  )
}
