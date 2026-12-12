// The Gradation step of a cycle. Each category grades with its version's master defaults
// until it is given rules of its own: a copy of the defaults, another category's rules,
// an earlier cycle's rules, or blank rules.
import React, { useEffect, useMemo, useState } from 'react'
import { useConfirmation } from './Confirmation.jsx'
import { GradationRules } from './GradationRules.jsx'
import { cleanConfig, configIssues } from './data/gradation.js'
import { applyCycleQuestions } from './data/cycle-questionnaire.js'
import { levelMaster, levelOf } from './data/admin-levels.js'

const blank = { pillars: {}, sets: [] }
const stored = (config) => (config ? { pillars: config.pillars, sets: config.sets } : null)
const same = (a, b) => JSON.stringify(cleanConfig(a)) === JSON.stringify(cleanConfig(b))

export function CycleGradation({ cycle, frameworks, api, guard }) {
  const ask = useConfirmation()
  const [view, setView] = useState(null)
  const [category, setCategory] = useState('')
  const [edits, setEdits] = useState({})
  const [catalogs, setCatalogs] = useState({})
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    api('cycleGradation', { cycleId: cycle.id })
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
  }, [cycle.id, reload])

  const entry = view?.categories.find((c) => c.id === category) || view?.categories[0]
  const current = entry?.id
  const source = entry && (entry.source || levelMaster(levelOf(entry.id)))
  const versionKey = entry && source + ':' + entry.version
  const published = frameworks.find((f) => f.id === source)
  const master = entry && ((published?.published === entry.version && published.live) || catalogs[versionKey])
  useEffect(() => {
    if (!entry || master) return
    let active = true
    api('cycleMaster', { id: source, version: entry.version })
      .then((result) => active && setCatalogs((c) => ({ ...c, [versionKey]: result.catalog })))
      .catch((e) => active && setError(e.message))
    return () => {
      active = false
    }
  }, [versionKey, Boolean(master)])
  // The cycle's saved questions and settings decide which indicators are graded.
  const catalog = useMemo(
    () => master && applyCycleQuestions(master, cycle.questionnaire?.[current] || {}),
    [master, cycle.questionnaire, current],
  )

  const own = stored(entry?.own)
  const edited = edits[current]
  const config = edited ?? own ?? stored(entry?.master) ?? blank
  const changed = Boolean(edited) && !(own && same(edited, own))
  const unsaved = Object.entries(edits).some(([id, c]) => {
    const saved = stored(view?.categories.find((x) => x.id === id)?.own)
    return !saved || !same(c, saved)
  })
  useEffect(() => {
    guard?.(unsaved ? 'gradation' : false)
    return () => guard?.(false)
  }, [unsaved])
  const errors = useMemo(() => (catalog ? configIssues(config, catalog, false).errors : []), [config, catalog])
  const editable = Boolean(view?.editable) && Boolean(edited || own)

  const start = (next) => {
    setNotice('')
    setEdits({ ...edits, [current]: structuredClone(next) })
  }
  const others = (view?.categories || []).filter((c) => c.id !== current && (c.own || c.master))
  async function copyFromCycle(value) {
    const [cycleId, from] = JSON.parse(value)
    setBusy(true)
    setError('')
    try {
      const result = await api('cycleGradation', { cycleId })
      const rules = result.categories.find((c) => c.id === from)?.own
      if (!rules) throw new Error('Those rules are no longer available. Reload and try again.')
      start(stored(rules))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function save(config) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const request = {
        cycleId: cycle.id,
        category: current,
        revision: entry.own?.revision ?? null,
        config: config && cleanConfig(config),
      }
      let result
      try {
        result = await api('saveCycleGradation', request)
      } catch (e) {
        // Once the category is graded, a change replaces its grades.
        if (!e.rerunRequired) throw e
        if (
          !(await ask(
            'Replace the grades?',
            `${entry.name} has already been graded in this cycle. Saving marks the affected grades as superseded. They stay in the history, and the gradation must be run again.`,
            'Save and replace grades',
          ))
        )
          return
        result = await api('saveCycleGradation', { ...request, confirmRerun: true })
      }
      setView({
        ...view,
        categories: view.categories.map((c) => (c.id === current ? { ...c, own: result.config } : c)),
      })
      const { [current]: _, ...rest } = edits
      setEdits(rest)
      setNotice(
        (config ? 'Gradation rules saved for this cycle.' : 'This category now uses the master default rules.') +
          (result.superseded ? ' Earlier grades were superseded. Run the gradation again.' : ''),
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function useMaster() {
    if (
      await ask(
        'Use the master default rules?',
        `This cycle’s own rules for ${entry.name} are removed. The category is graded with the master default rules of version ${entry.version}.`,
        'Use the master rules',
      )
    )
      save(null)
  }

  if (!view)
    return error ? (
      <p className="fa-error" role="alert">
        {error}{' '}
        <button type="button" className="st-link" onClick={() => setReload((n) => n + 1)}>
          Try again
        </button>
      </p>
    ) : (
      <p role="status">Loading gradation rules…</p>
    )
  if (!entry) return <p className="fa-note">Include a category under Cycle details to grade it.</p>
  return (
    <div className="fa-stack">
      <p className="fa-note">
        Pillar and overall grades are given by rules checked in execution priority order. Each category uses the master default
        rules of its framework version, unless this cycle gives it rules of its own. Only the indicators assessed and included in
        this cycle are graded.
      </p>
      <div className="qa-pair">
        <label className="fa-field">
          <span>Category</span>
          <select value={current} onChange={(e) => setCategory(e.target.value)}>
            {view.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {edits[c.id] && !(c.own && same(edits[c.id], stored(c.own))) ? ' · unsaved changes' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p role="status">
        {edited && !own
          ? 'New rules for this cycle. Save them to use them instead of the master defaults.'
          : own
            ? `This cycle has its own rules for ${entry.name}.`
            : entry.master
              ? `${entry.name} uses the master default rules of version ${entry.version}.`
              : `Version ${entry.version} has no master default rules for ${entry.name}, so it is not graded unless this cycle gives it rules.`}
      </p>
      {view.editable && (
        <div className="qa-pair">
          <label className="fa-field">
            <span>{own || edited ? 'Replace with a copy of' : 'Give this cycle its own rules, starting from'}</span>
            <select
              value=""
              disabled={busy}
              onChange={async (e) => {
                const value = e.target.value
                if (!value) return
                if ((own || edited) && !(await ask('Replace these rules?', 'The rules shown are replaced with the copy. Nothing is saved until you save.', 'Replace')))
                  return
                if (value === 'master') start(stored(entry.master))
                else if (value === 'blank') start(blank)
                else if (value.startsWith('category:')) {
                  const other = view.categories.find((c) => c.id === value.slice(9))
                  start(stored(other.own || other.master))
                } else copyFromCycle(value)
              }}
            >
              <option value="">Choose</option>
              {entry.master && <option value="master">The master default rules of version {entry.version}</option>}
              {others.map((c) => (
                <option key={c.id} value={'category:' + c.id}>
                  {c.name} in this cycle
                </option>
              ))}
              {view.sources.map((s) => (
                <option key={s.cycleId + s.category} value={JSON.stringify([s.cycleId, s.category])}>
                  {s.name} · {view.categories.find((c) => c.id === s.category)?.name || s.category}
                </option>
              ))}
              <option value="blank">No rules (start blank)</option>
            </select>
          </label>
        </div>
      )}
      {!catalog ? (
        <p role="status">Loading the framework…</p>
      ) : (
        <fieldset className="fa-unset" disabled={busy}>
          <GradationRules key={current + (edited || own ? ':own' : ':master')} catalog={catalog} config={config} editable={editable}
            onChange={(next) => setEdits({ ...edits, [current]: next })} />
        </fieldset>
      )}
      {view.editable && (edited || own) && (
        <div className="fa-actions">
          <button type="button" className="primary" disabled={busy || !changed || errors.length > 0} onClick={() => save(config)}>
            Save gradation rules
          </button>
          {edited && (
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
          {own && !edited && (
            <button type="button" className="fa-action" disabled={busy} onClick={useMaster}>
              Use the master default rules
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
