import React, { useEffect, useRef, useState } from 'react'
import { useConfirmation } from './Confirmation.jsx'
import { SidePanel } from './SidePanel.jsx'

const optionKey = (o) => o.question + '|' + o.path.join('/') + '|' + o.option
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')

// Adds new questions and options from a working draft to the published version an
// in-progress cycle uses. The cycle stays on its version; the additions arrive switched off.
export function CycleDraftAdditions({ cycle, frameworks, api, refresh, onClose, onDone }) {
  const ask = useConfirmation()
  const [request, setRequest] = useState({ category: null, draftId: null })
  const [data, setData] = useState(null)
  const [questions, setQuestions] = useState(() => new Set())
  const [options, setOptions] = useState(() => new Set())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const sending = useRef(false)
  // Why the list was reloaded after a refused add, kept on show with the new list.
  const reloaded = useRef('')
  useEffect(() => {
    let live = true
    setBusy(true)
    setError(reloaded.current)
    reloaded.current = ''
    api('draftAdditions', { cycleId: cycle.id, ...request })
      .then((d) => {
        if (!live) return
        setData(d)
        setQuestions(new Set())
        setOptions(new Set())
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setBusy(false))
    return () => {
      live = false
    }
  }, [cycle.id, request])
  const byId = new Map((data?.questions || []).map((x) => [x.id, x]))
  // A question and every new question it depends on.
  function closure(id) {
    const all = new Set()
    const stack = [id]
    while (stack.length) {
      const x = stack.pop()
      if (all.has(x)) continue
      all.add(x)
      stack.push(...(byId.get(x)?.needs || []))
    }
    return all
  }
  function unavailable(x) {
    if (x.blocked) return x.blocked
    const stuck = [...closure(x.id)].filter((id) => byId.get(id)?.blocked)
    return stuck.length ? 'It needs ' + stuck.join(', ') + ', which cannot be added.' : ''
  }
  function toggleQuestion(id, on) {
    const next = new Set(questions)
    if (on) for (const x of closure(id)) next.add(x)
    else {
      next.delete(id)
      for (let changed = true; changed; ) {
        changed = false
        for (const x of next)
          if (byId.get(x)?.needs.some((n) => !next.has(n))) {
            next.delete(x)
            changed = true
          }
      }
    }
    setQuestions(next)
  }
  function toggleOption(key, on) {
    const next = new Set(options)
    if (on) next.add(key)
    else next.delete(key)
    setOptions(next)
  }
  async function submit(e) {
    e.preventDefault()
    if (sending.current || busy) return
    const chosen = data.options.filter((o) => options.has(optionKey(o)))
    const what = [questions.size && count(questions.size, 'question'), chosen.length && count(chosen.length, 'option')]
      .filter(Boolean).join(' and ')
    const confirmed = await ask(
      'Add ' + what + ' to version ' + data.version + '?',
      'They become part of published version ' + data.version + ' and cannot be taken out of it again. ' +
        'Existing questions, options and submitted answers stay exactly as they are. ' +
        'The additions arrive switched off in every cycle that uses this version, this one included: ' +
        'switch them on in the cycle’s Questions and settings. Cycles created later with this version include them like any other question.',
      'Add to version',
    )
    if (!confirmed) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await api('addFromDraft', {
        cycleId: cycle.id,
        category: data.category,
        draftId: data.draftId,
        revision: data.revision,
        questions: [...questions],
        options: chosen.map(({ question, path, option }) => ({ question, path, option })),
      })
      onDone({ ...result, version: data.version })
    } catch (err) {
      setError(err.message)
      if (err.status === 409) {
        await refresh().catch(() => {})
        reloaded.current = err.message
        setRequest((r) => ({ ...r }))
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  const categoryName = (id) => frameworks.find((f) => f.id === id)?.label || id
  const nothing = data && !data.questions.length && !data.options.length
  return (
    <SidePanel title="Add questions from draft" onClose={() => !sending.current && onClose()}>
      <form className="fa-dialog-body fa-stack" onSubmit={submit}>
        <p>
          New questions and options written in a draft of the framework can be added to the version{' '}
          <strong>{cycle.name}</strong> uses. The cycle stays on its version, and nothing already in the version changes.
        </p>
        {data && (
          <div className="fa-cols">
            {data.categories.length > 1 && (
              <label className="fa-field">
                Unit category
                <select value={data.category} disabled={busy}
                  onChange={(e) => setRequest({ category: e.target.value, draftId: null })}>
                  {data.categories.map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}
                </select>
              </label>
            )}
            <label className="fa-field">
              Add from
              <select value={data.draftId} disabled={busy || data.drafts.length < 2}
                onChange={(e) => setRequest({ category: data.category, draftId: Number(e.target.value) })}>
                {data.drafts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          </div>
        )}
        {data && <small>{categoryName(data.category)} · Version {data.version}</small>}
        {busy && !data && <p role="status">Loading…</p>}
        {nothing && <p role="status">This draft has no new questions or options for version {data.version}.</p>}
        {data?.questions.length > 0 && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>New questions</legend>
            {data.questions.map((x) => {
              const reason = unavailable(x)
              return (
                <div key={x.id} className="fa-stack">
                  <label className="fa-tick">
                    <input type="checkbox" disabled={Boolean(reason)} checked={questions.has(x.id)}
                      onChange={(e) => toggleQuestion(x.id, e.target.checked)} />
                    {x.id} · {x.label}
                  </label>
                  <small>
                    {x.section}
                    {x.needs.length > 0 && ' · Added together with ' + x.needs.join(', ')}
                  </small>
                  {reason && <small className="fa-error">{reason}</small>}
                </div>
              )
            })}
          </fieldset>
        )}
        {data?.options.length > 0 && (
          <fieldset className="fa-checks" disabled={busy}>
            <legend>New answer options</legend>
            {data.options.map((o) => {
              const key = optionKey(o)
              return (
                <div key={key} className="fa-stack">
                  <label className="fa-tick">
                    <input type="checkbox" checked={options.has(key)} onChange={(e) => toggleOption(key, e.target.checked)} />
                    {o.label}
                  </label>
                  <small>{o.question} · {o.questionLabel}{o.field && ' › ' + o.field}</small>
                </div>
              )
            })}
          </fieldset>
        )}
        {error && <p className="fa-error" role="alert">{error}</p>}
        <div className="fa-line">
          <button type="button" className="fa-action" disabled={sending.current} onClick={onClose}>Cancel</button>
          {data && !nothing && (
            <button type="submit" className="fa-action accent" disabled={busy || (!questions.size && !options.size)}>
              {busy && sending.current ? 'Adding…' : 'Add to version ' + data.version}
            </button>
          )}
        </div>
      </form>
    </SidePanel>
  )
}
