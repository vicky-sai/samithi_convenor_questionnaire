// Master default gradation rules of a framework edition, kept per category. A working draft
// can be changed; a published edition too, with publishing permission and a confirmation,
// because the cycles grading with its defaults change with it.
import React, { useEffect, useMemo, useState } from 'react'
import { useConfirmation } from './Confirmation.jsx'
import { GradationRules } from './GradationRules.jsx'
import { cleanConfig, configIssues } from './data/gradation.js'

const empty = { pillars: {}, sets: [] }
const same = (a, b) => JSON.stringify(cleanConfig(a)) === JSON.stringify(cleanConfig(b))
const stored = (config) => (config ? { pillars: config.pillars, sets: config.sets } : empty)

export function GradationAdmin({ api, editionId, level, catalog }) {
  const ask = useConfirmation()
  const [view, setView] = useState(null)
  const [category, setCategory] = useState('')
  const [edits, setEdits] = useState({})
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    api('gradation', { editionId, level })
      .then((result) => {
        if (!active) return
        setView(result)
        setEdits({})
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setBusy(false))
    return () => {
      active = false
    }
  }, [editionId, level, reload])

  const current = view?.categories.some((c) => c.id === category) ? category : view?.categories[0]?.id
  const saved = stored(view?.configs[current])
  const config = edits[current] ?? saved
  const changed = Boolean(view) && !same(config, saved)
  const errors = useMemo(() => (catalog ? configIssues(config, catalog, false).errors : []), [config, catalog])
  const others = (view?.categories || []).filter((c) => c.id !== current && view.configs[c.id])
  const editable = Boolean(view?.editable)

  const change = (next) => {
    setNotice('')
    setEdits({ ...edits, [current]: next })
  }
  async function copyFrom(id) {
    const source = view.configs[id]
    if (!source) return
    const name = view.categories.find((c) => c.id === id)?.name || id
    if (
      (config.sets.length || Object.keys(config.pillars).length) &&
      !(await ask('Replace these rules?', `The rules shown are replaced with a copy of ${name}’s rules. Nothing is saved until you save.`, 'Copy rules'))
    )
      return
    change(structuredClone(stored(source)))
  }
  async function save() {
    setBusy(true)
    setError('')
    setNotice('')
    const body = {
      editionId,
      level,
      category: current,
      revision: view.configs[current]?.revision ?? null,
      config: cleanConfig(config),
    }
    try {
      let result
      try {
        result = await api('saveGradation', body)
      } catch (e) {
        // A published version's defaults change the cycles using them: the server names them.
        if (!e.confirmRequired) throw e
        if (!(await ask('Change the rules of a published version?', e.message, 'Save and apply'))) return
        result = await api('saveGradation', { ...body, confirmPublished: true })
      }
      setView({ ...view, configs: { ...view.configs, [current]: result.config } })
      const { [current]: _, ...rest } = edits
      setEdits(rest)
      setNotice(
        'Gradation rules saved.' +
          (result.superseded
            ? ` ${result.superseded} ${result.superseded === 1 ? 'grade was' : 'grades were'} superseded; run the gradation again in the cycles that use these rules.`
            : ''),
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (!view)
    return (
      <div className="fa-panel fa-stack">
        <h2>Gradation</h2>
        {error ? (
          <p className="fa-error" role="alert">
            {error}{' '}
            <button type="button" className="st-link" onClick={() => setReload((n) => n + 1)}>
              Try again
            </button>
          </p>
        ) : (
          <p role="status">Loading gradation rules…</p>
        )}
      </div>
    )
  return (
    <div className="fa-panel fa-stack">
      <div className="fa-heading-line">
        <h2>Gradation</h2>
      </div>
      <p className="fa-note">
        Pillar and overall grades are given by rules, one per grade, checked in execution priority order. There are no scores
        or weights. These are the master defaults for each category: a cycle uses them unless it is given rules of its own.
        {view.published && editable &&
          ' This version is published: saving changes how the cycles using its defaults grade, after a confirmation that names them.'}
        {view.published && !editable &&
          ' Published editions can be changed with the assessment criteria and publishing permissions; otherwise change the rules in a working draft.'}
      </p>
      <div className="qa-pair">
        <label className="fa-field">
          <span>Category</span>
          <select value={current || ''} onChange={(e) => setCategory(e.target.value)}>
            {view.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {edits[c.id] && !same(edits[c.id], stored(view.configs[c.id])) ? ' · unsaved changes' : ''}
              </option>
            ))}
          </select>
        </label>
        {editable && others.length > 0 && (
          <label className="fa-field">
            <span>Copy from another category</span>
            <select value="" disabled={busy} onChange={(e) => copyFrom(e.target.value)}>
              <option value="">Choose a category</option>
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!current ? (
        <p className="fa-note">No category uses this framework.</p>
      ) : (
        <fieldset className="fa-unset" disabled={busy}>
          <GradationRules key={current} catalog={catalog} config={config} onChange={change} editable={editable} />
        </fieldset>
      )}
      {editable && current && (
        <div className="fa-actions">
          <button type="button" className="primary" disabled={busy || !changed || errors.length > 0} onClick={save}>
            Save gradation rules
          </button>
          {changed && (
            <button
              type="button"
              className="fa-action"
              disabled={busy}
              onClick={() => {
                const { [current]: _, ...rest } = edits
                setEdits(rest)
              }}
            >
              Discard changes
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="fa-error" role="alert">
          {error}{' '}
          <button type="button" className="st-link" disabled={busy} onClick={() => setReload((n) => n + 1)}>
            Reload gradation rules
          </button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  )
}
