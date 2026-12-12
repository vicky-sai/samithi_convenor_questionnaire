import React, { useEffect, useState } from 'react'
import {
  choiceFields,
  applyCycleQuestions,
  cycleQuestions,
  cycleSettings,
  indicatorOverrides,
} from './data/cycle-questionnaire.js'
import { levelMaster, levelOf } from './data/admin-levels.js'
import { displayCode } from './data/definition-codes.js'
import { label, options, sectionTitle } from './framework.js'

function customization(question, rule) {
  const changes = []
  if (indicatorOverrides(question, rule.settings))
    changes.push('indicator settings')
  if (rule.choices?.some((choice) => choice.disabled.length))
    changes.push('response options')
  if (rule.answerOptions) changes.push('answer settings')
  if (rule.excluded) changes.push('question excluded')
  return changes
}

function SelectionCount({ items, rules }) {
  const selected = items.filter((q) => !rules[q.id]?.excluded).length
  return (
    <small
      className={selected < items.length ? 'fa-excluded-count' : undefined}
    >
      {selected} of {items.length} selected
      {selected < items.length
        ? ' · ' + (items.length - selected) + ' excluded'
        : ''}
    </small>
  )
}

function IncludeGroup({ items, rules, onChange, name, disabled }) {
  const count = items.filter((q) => !rules[q.id]?.excluded).length
  return (
    <label className="fa-tick">
      <input
        type="checkbox"
        checked={count === items.length}
        disabled={disabled}
        ref={(el) => {
          if (el) el.indeterminate = count > 0 && count < items.length
        }}
        onChange={(e) => onChange(items, e.target.checked)}
      />
      {name} <SelectionCount items={items} rules={rules} />
    </label>
  )
}

export function CycleQuestions({
  draft,
  frameworks,
  api,
  change,
  frozen,
  criteriaLocked = frozen,
  renderSettings,
  // A completed cycle may lose questions but not gain them. These are the saved rules.
  noAdditions = false,
  saved = {},
}) {
  const included = frameworks.filter((f) => draft.bindings[f.id])
  const [selected, setSelected] = useState('samithi')
  const [versions, setVersions] = useState({})
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [editing, setEditing] = useState('')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const category =
    included.find((f) => f.id === selected)?.id || included[0]?.id
  const categoryRules = draft.questionnaire || {}
  const rules = categoryRules[category] || {}
  // Included in the saved cycle, so including it again adds nothing.
  const addable = (q) => !noAdditions || !saved[category]?.[q.id]?.excluded
  const groupLocked = (items) =>
    items.some((q) => rules[q.id]?.excluded) &&
    !items.some((q) => rules[q.id]?.excluded && addable(q))
  // A category without a recorded source uses the master of its admin level.
  const sourceOf = (id) => draft.bindingSources?.[id] || levelMaster(levelOf(id))
  const versionKey = (f) =>
    sourceOf(f.id) +
    ':' +
    draft.bindings[f.id]
  const catalogs = Object.fromEntries(
    included.map((f) => {
      const source = frameworks.find(
        (v) => v.id === sourceOf(f.id),
      )
      return [
        f.id,
        (source?.published === draft.bindings[f.id] && source.live) ||
          versions[versionKey(f)],
      ]
    }),
  )
  const catalog = catalogs[category]
  useEffect(() => {
    let current = true
    const missing = [
      ...new Set(included.filter((f) => !catalogs[f.id]).map(versionKey)),
    ]
    setError('')
    if (missing.length)
      Promise.all(
        missing.map(async (key) => {
          const [id, version] = key.split(':')
          const result = await api('cycleMaster', {
            id,
            version: Number(version),
          })
          return [key, result.catalog]
        }),
      )
        .then((entries) => {
          if (current)
            setVersions((v) => ({ ...v, ...Object.fromEntries(entries) }))
        })
        .catch((e) => {
          if (current) setError(e.message)
        })
    return () => {
      current = false
    }
  }, [draft.bindings, draft.bindingSources, frameworks, api, retry])
  if (!category)
    return (
      <p>Include a category under Cycle details to choose its questions.</p>
    )
  if (error)
    return (
      <p role="alert">
        {error}{' '}
        <button
          type="button"
          className="fa-action"
          onClick={() => setRetry(retry + 1)}
        >
          Try again
        </button>
      </p>
    )
  if (!catalog) return <p role="status">Loading the published framework…</p>
  const effective = applyCycleQuestions(catalog, rules)
  const questions = cycleQuestions(catalog)
  const word = search.trim().toLowerCase()
  const shown = questions.filter((q) =>
    (
      displayCode(q) +
      ' ' +
      label(q.label) +
      ' ' +
      sectionTitle(catalog.sections.find((s) => s.id === q.section))
    )
      .toLowerCase()
      .includes(word),
  )
  function update(categoryId, items, transform) {
    const next = { ...(categoryRules[categoryId] || {}) }
    for (const q of items) {
      const rule = transform(next[q.id] || {})
      if (Object.keys(rule).length) next[q.id] = rule
      else delete next[q.id]
    }
    const all = { ...categoryRules }
    if (Object.keys(next).length) all[categoryId] = next
    else delete all[categoryId]
    change(all)
    setNotice('')
  }
  function include(items, yes) {
    if (yes) items = items.filter(addable)
    update(category, items, ({ excluded, ...rest }) =>
      yes ? rest : { ...rest, excluded: true },
    )
  }
  function setSettings(q, result, target = category) {
    update(target, [q], ({ settings, ...rest }) => {
      const overrides = indicatorOverrides(q, result)
      return overrides ? { ...rest, settings: overrides } : rest
    })
  }
  function questionControls(q, rule) {
    const settings = cycleSettings(q, rule.settings)
    const targets = included.filter(
      (f) =>
        f.id !== category &&
        catalogs[f.id] &&
        cycleQuestions(catalogs[f.id]).some((other) => other.id === q.id),
    )
    return (
      <div className="fa-cycle-controls fa-stack">
        <fieldset className="fa-checks" disabled={frozen}><legend>Answer settings</legend>
          {[['unknown','Allow “I don’t know”'],['applicable','Allow “Not applicable”']].map(([key,text]) =>
            <label className="fa-tick" key={key}><input type="checkbox" checked={rule.answerOptions?.[key] ?? Boolean(q[key])}
              onChange={e => update(category,[q],({answerOptions = {}, ...rest}) => {
                const next = { ...answerOptions, [key]: e.target.checked }
                if (next[key] === Boolean(q[key])) delete next[key]
                return Object.keys(next).length ? { ...rest, answerOptions: next } : rest
              })} />{text}</label>)}
        </fieldset>
        {choiceFields(q).map(({ field, path }) => {
          const key = JSON.stringify(path)
          const prior = (rule.choices || []).find(
            (c) => JSON.stringify(c.path) === key,
          )
          const choices = options(field)
          if (!choices.length) return null
          return (
            <fieldset key={key} className="fa-checks">
              <legend>
                {path.length
                  ? label(field.label) + ' · Response options'
                  : 'Response options'}
              </legend>
              {choices.map((o) => (
                <label key={o.id} className="fa-tick">
                  <input
                    type="checkbox"
                    disabled={frozen}
                    checked={!prior?.disabled.includes(o.id)}
                    onChange={(e) => {
                      const disabled = e.target.checked
                        ? prior.disabled.filter((id) => id !== o.id)
                        : [...(prior?.disabled || []), o.id]
                      update(category, [q], ({ choices = [], ...rest }) => {
                        const next = choices.filter(
                          (c) => JSON.stringify(c.path) !== key,
                        )
                        if (disabled.length) next.push({ path, disabled })
                        return next.length ? { ...rest, choices: next } : rest
                      })
                    }}
                  />
                  {label(o.label)}
                </label>
              ))}
            </fieldset>
          )
        })}
        <details className="fa-disclosure">
          <summary>
            Indicator settings ·{' '}
            {indicatorOverrides(q, rule.settings) ? 'Custom' : 'Default'}
          </summary>
          <fieldset disabled={frozen && criteriaLocked} className="fa-unset fa-stack">
            {q.indicator || rule.settings ? (
              <>
                {renderSettings({
                  item: settings,
                  owner: effective.questions.find((item) => item.id === q.id),
                  catalog: effective,
                  change: (result) => setSettings(q, result),
                  frozen,
                  criteriaLocked,
                })}
                {rule.settings && (
                  <button
                    className="fa-action"
                    type="button"
                    disabled={frozen}
                    onClick={() => setSettings(q, null)}
                  >
                    Restore master settings
                  </button>
                )}
                {targets.map((f) => (
                  <button
                    type="button"
                    className="fa-action"
                    key={f.id}
                    disabled={frozen}
                    onClick={() => {
                      const target = cycleQuestions(catalogs[f.id]).find(
                        (other) => other.id === q.id,
                      )
                      setSettings(target, settings, f.id)
                      setNotice(
                        'Indicator settings copied to ' + label(f.label) + '.',
                      )
                    }}
                  >
                    Apply these indicator settings to {label(f.label)} too
                  </button>
                ))}
              </>
            ) : frozen ? (
              <p>This question has no indicator settings.</p>
            ) : (
              <button
                type="button"
                className="fa-action"
                disabled={frozen}
                onClick={() => setSettings(q, settings)}
              >
                Configure indicator for this cycle
              </button>
            )}
            {notice && <small role="status">{notice}</small>}
          </fieldset>
        </details>
      </div>
    )
  }
  return (
    <section className="fa-stack">
      <label className="fa-field">
        Unit category
        <select
          value={category}
          onChange={(e) => {
            setSelected(e.target.value)
            setEditing('')
            setNotice('')
          }}
        >
          {included.map((f) => (
            <option key={f.id} value={f.id}>
              {label(f.label)}
            </option>
          ))}
        </select>
      </label>
      <small>
        Linked to{' '}
        {draft.bindingSources?.[category] &&
        draft.bindingSources[category] !== levelMaster(levelOf(category))
          ? 'original category'
          : 'master'}{' '}
        version {draft.bindings[category]}. Add new questions in the master
        framework and publish them before linking them here.{' '}
        {frozen && !criteriaLocked
          ? 'Your permissions allow changes to the assessment criteria only.'
          : !frozen && noAdditions
          ? 'This cycle is completed, so no question can be added. You can still switch questions off and change their settings.'
          : frozen
          ? 'This questionnaire cannot be changed.'
          : draft.status === 'draft'
            ? 'After the cycle opens, changes reopen submissions that need answers to added questions.'
            : 'Changes reopen submitted questionnaires that need answers to added questions. Once question assessment has run, saving replaces its results.'}
      </small>
      <label className="fa-field">
        Find a question or pillar
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {!!questions.length && (
        <IncludeGroup
          name="Include all master questions"
          items={questions}
          rules={rules}
          onChange={include}
          disabled={frozen || groupLocked(questions)}
        />
      )}
      {catalog.sections.map((s) => {
        const items = questions.filter((q) => q.section === s.id)
        const matches = shown.filter((q) => q.section === s.id)
        if (!matches.length) return null
        return (
          <details
            className="fa-disclosure"
            key={category + ':' + s.id + ':' + Boolean(word)}
            open={word ? true : undefined}
          >
            <summary>
              {sectionTitle(s)} <SelectionCount items={items} rules={rules} />
            </summary>
            <IncludeGroup
              name="Include this whole section"
              items={items}
              rules={rules}
              onChange={include}
              disabled={frozen || groupLocked(items)}
            />
            {matches.map((q) => {
              const rule = rules[q.id] || {}
              const changes = customization(q, rule)
              return (
                <div className="fa-cycle-item" key={q.id}>
                  <div className="fa-cycle-line">
                    <label className="fa-tick">
                      <input
                        type="checkbox"
                        disabled={frozen || (rule.excluded && !addable(q))}
                        checked={!rule.excluded}
                        onChange={(e) => include([q], e.target.checked)}
                      />
                      <span>
                        <small>{displayCode(q)}</small>
                        {label(q.label)}
                      </span>
                    </label>
                    <small
                      className={
                        'fa-settings-label' +
                        (changes.length ? ' is-custom' : '')
                      }
                      aria-live="polite"
                    >
                      {changes.length
                        ? 'Custom · ' + changes.join(', ')
                        : 'Indicator settings · Default'}
                    </small>
                    {!rule.excluded && (
                      <button
                        className="fa-action"
                        type="button"
                        aria-expanded={editing === q.id}
                        onClick={() => {
                          setEditing(editing === q.id ? '' : q.id)
                          setNotice('')
                        }}
                      >
                        {editing === q.id ? 'Hide settings' : 'Settings'}
                      </button>
                    )}
                  </div>
                  {editing === q.id &&
                    !rule.excluded &&
                    questionControls(q, rule)}
                </div>
              )
            })}
          </details>
        )
      })}
      {!shown.length && <p>No matching questions.</p>}
    </section>
  )
}
