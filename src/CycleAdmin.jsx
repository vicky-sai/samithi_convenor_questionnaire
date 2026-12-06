import {
  cycleDateIssue,
  cycleStatusLabel,
  firstFutureDate,
} from './data/cycle-dates.js'
import React, { useId, useRef, useState } from 'react'
import {
  compatibleCycleRules,
  masterFrameworkId,
} from './data/cycle-questionnaire.js'
import { CycleQuestions } from './CycleQuestions.jsx'
import { EditorTabs } from './EditorTabs.jsx'
import { AdminDialog } from './AdminDialog.jsx'

import { OrganisationSnapshot } from './OrganisationSnapshot.jsx'

export function CycleAdmin({
  configure,
  publish,
  cycles,
  frameworks,
  api,
  refresh,
  onSaved,
  renderSettings,
}) {
  const [snapshot, setSnapshot] = useState(null)
  const formId = useId()
  const master = frameworks.find((f) => f.id === masterFrameworkId)
  const saving = useRef(false)
  const [draft, setDraft] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  function set(k, v) {
    setError('')
    setDraft((prev) => ({ ...prev, [k]: v }))
  }
  function edit(c) {
    setDraft(
      c || {
        name: '',
        dateFrom: '',
        dateTo: '',
        opensOn: '',
        closesOn: '',
        status: 'draft',
        bindings: Object.fromEntries(
          master?.published
            ? frameworks.map((f) => [f.id, master.published])
            : [],
        ),
      },
    )
    setError('')
    setMessage('')
  }
  const close = () => {
    if (!busy) {
      setDraft(null)
      setError('')
    }
  }
  const previous = draft?.id ? cycles.find((c) => c.id === draft.id) : undefined
  const frozen = previous && previous.status !== 'draft'
  const earliest = firstFutureDate()
  const dateError = draft
    ? cycleDateIssue(draft, previous, cycles, earliest, true)
    : ''
  function minimum(field, start) {
    const existing = previous?.[field]
    const min =
      frozen && existing && draft[field] === existing && existing < earliest
        ? existing
        : earliest
    return start && start > min ? start : min
  }
  async function bindCategory(frame, version) {
    const bindings = { ...draft.bindings }
    const bindingSources = { ...draft.bindingSources }
    const questionnaire = { ...draft.questionnaire }
    const rules = questionnaire[frame.id]
    setError('')
    if (!version) {
      if (
        rules &&
        !window.confirm('Remove this category and its cycle settings?')
      )
        return
      delete bindingSources[frame.id]
      delete bindings[frame.id]
      delete questionnaire[frame.id]
    } else {
      bindingSources[frame.id] = masterFrameworkId
      bindings[frame.id] = Number(version)
      if (rules) {
        setBusy(true)
        try {
          const catalogue =
            master.published === Number(version)
              ? master.live
              : (
                  await api('cycleMaster', {
                    id: masterFrameworkId,
                    version: Number(version),
                  })
                ).catalog
          const next = compatibleCycleRules(rules, catalogue)
          if (
            JSON.stringify(next) !== JSON.stringify(rules) &&
            !window.confirm(
              'Some saved choices are unavailable in this version. Keep the settings that still apply and switch versions?',
            )
          )
            return
          if (Object.keys(next).length) questionnaire[frame.id] = next
          else delete questionnaire[frame.id]
        } catch (e) {
          setError(e.message)
          return
        } finally {
          setBusy(false)
        }
      }
    }
    setDraft({ ...draft, bindings, bindingSources, questionnaire })
  }
  async function save(e) {
    e.preventDefault()
    if (saving.current) return
    const issue = cycleDateIssue(draft, previous, cycles)
    if (issue) {
      setError(issue)
      return
    }
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const result = await api('saveCycle', { cycle: draft })
      onSaved(result)
      setDraft(null)
      setMessage(
        result.snapshotIssue
          ? 'Draft saved. ' + result.snapshotIssue
          : 'Assessment cycle saved.',
      )
      if (!draft.id) setSnapshot(result.cycles.find((c) => c.id === result.id))
    } catch (e) {
      setError(e.message)
      if (e.status === 409) {
        try {
          await refresh()
          setDraft(null)
        } catch (refreshError) {
          setError(refreshError.message)
        }
      }
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  return (
    <section className="fa-panel fa-stack">
      <div className="fa-heading-line">
        <h2>Assessment cycles</h2>
        <button
          className="fa-action"
          hidden={!configure}
          disabled={busy || !!draft}
          onClick={() => edit()}
        >
          Add cycle
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && !draft && (
        <p className="fa-error" role="alert">
          {error}
        </p>
      )}
      {draft && (
        <AdminDialog
          drawer
          title={draft.id ? 'Edit cycle' : 'Add cycle'}
          onClose={close}
          action={
            <button
              type="submit"
              form={formId}
              className="primary"
              disabled={busy || Boolean(dateError)}
            >
              {busy ? 'Saving…' : 'Save cycle'}
            </button>
          }
        >
          <form id={formId} onSubmit={save} aria-busy={busy}>
            <fieldset
              className="fa-dialog-body fa-stack fa-unset"
              disabled={busy}
            >
              <EditorTabs
                label="Assessment cycle setup"
                tabs={[
                  {
                    label: 'Cycle details',
                    content: (
                      <div className="fa-stack">
                        <label className="fa-field">
                          Cycle name
                          <input
                            required
                            maxLength={160}
                            value={draft.name}
                            onChange={(e) => set('name', e.target.value)}
                          />
                        </label>
                        <fieldset className="fa-cycle-dates">
                          <legend>Period covered by the answers</legend>
                          <div className="fa-cols">
                            {[
                              ['dateFrom', 'Date from'],
                              ['dateTo', 'Date to'],
                            ].map(([k, l]) => (
                              <label key={k} className="fa-field">
                                {l}
                                <input
                                  type="date"
                                  required
                                  disabled={frozen}
                                  min={minimum(
                                    k,
                                    k === 'dateTo' && draft.dateFrom,
                                  )}
                                  value={draft[k]}
                                  onChange={(e) => set(k, e.target.value)}
                                />
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <fieldset className="fa-cycle-dates">
                          <legend>
                            When forms can be submitted (India time)
                          </legend>
                          <div className="fa-cols">
                            {[
                              ['opensOn', 'Opens on'],
                              ['closesOn', 'Closes on'],
                            ].map(([k, l]) => (
                              <label key={k} className="fa-field">
                                {l}
                                <input
                                  type="date"
                                  min={minimum(
                                    k,
                                    k === 'closesOn' && draft.opensOn,
                                  )}
                                  value={draft[k] || ''}
                                  onChange={(e) => set(k, e.target.value)}
                                />
                              </label>
                            ))}
                          </div>
                          <small>
                            Leave either date empty if there is no opening or
                            closing date.
                          </small>
                        </fieldset>
                        <fieldset className="fa-checks">
                          <legend>
                            Participating units and master versions
                          </legend>
                          {frameworks.map((f) => {
                            const version = draft.bindings[f.id]
                            const legacy =
                              version &&
                              draft.bindingSources?.[f.id] &&
                              draft.bindingSources[f.id] !== masterFrameworkId
                            return (
                              <div className="fa-stack" key={f.id}>
                                <label className="fa-tick">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(version)}
                                    disabled={frozen || !master?.published}
                                    onChange={(e) =>
                                      bindCategory(
                                        f,
                                        e.target.checked
                                          ? master.published
                                          : '',
                                      )
                                    }
                                  />
                                  {f.label}
                                </label>
                                {version && (
                                  <label className="fa-field">
                                    {f.label} questionnaire version
                                    <select
                                      disabled={frozen}
                                      value={legacy ? 'legacy' : version}
                                      onChange={(e) =>
                                        bindCategory(f, e.target.value)
                                      }
                                    >
                                      {legacy && (
                                        <option value="legacy">
                                          Original category version {version}
                                        </option>
                                      )}
                                      {master?.versions.map((v) => (
                                        <option key={v} value={v}>
                                          Master version {v}
                                          {v === master.published
                                            ? ' · Active'
                                            : ''}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                )}
                              </div>
                            )
                          })}
                        </fieldset>
                        <label className="fa-field">
                          Status
                          <select
                            aria-label="Status"
                            value={draft.status}
                            onChange={(e) => set('status', e.target.value)}
                          >
                            {!frozen && <option value="draft">Draft</option>}
                            {frozen && (
                              <option
                                disabled={previous.status === 'closed'}
                                value="open"
                              >
                                In progress
                              </option>
                            )}
                            {frozen && (
                              <option value="closed">Completed</option>
                            )}
                          </select>
                        </label>
                      </div>
                    ),
                  },
                  {
                    label: 'Questions and responses',
                    content: (
                      <CycleQuestions
                        draft={draft}
                        frameworks={frameworks}
                        api={api}
                        change={(value) => set('questionnaire', value)}
                        frozen={frozen}
                        renderSettings={renderSettings}
                      />
                    ),
                  },
                ]}
              />
            </fieldset>
            {(dateError || error) && (
              <p className="fa-error fa-cycle-error" role="alert">
                {dateError || error}
              </p>
            )}
          </form>
        </AdminDialog>
      )}
      {snapshot && (
        <OrganisationSnapshot
          cycle={snapshot}
          cycles={cycles}
          configure={configure}
          publish={publish}
          api={api}
          close={() => {
            setSnapshot(null)
            refresh().catch((e) => setError(e.message))
          }}
        />
      )}
      {cycles.map((c) => (
        <article className="fa-record" key={c.id}>
          <div className="fa-record-info">
            <b>{c.name}</b>
            <small>
              {c.dateFrom} – {c.dateTo} · {cycleStatusLabel(c.status)}
            </small>
            {frameworks.map((f) => {
              const version = c.bindings[f.id]
              if (!version)
                return <small key={f.id}>{f.label} · Not included</small>
              const sections = c.coverage?.[f.id] || []
              const included = sections.reduce((n, s) => n + s.included, 0)
              const total = sections.reduce((n, s) => n + s.total, 0)
              return (
                <details key={f.id}>
                  <summary>
                    {f.label} · Version {version} · {included} of {total}{' '}
                    questions · {sections.filter((s) => s.included).length} of{' '}
                    {sections.length} sections and pillars
                  </summary>
                  <ul>
                    {sections.map((s, i) => (
                      <li key={i}>
                        {s.section} · {s.included} of {s.total} questions
                      </li>
                    ))}
                  </ul>
                </details>
              )
            })}
          </div>
          <button className="fa-action" onClick={() => setSnapshot(c)}>
            Organisational snapshot
          </button>
          <button
            hidden={!configure}
            className="fa-action"
            aria-label={'Edit ' + c.name}
            onClick={() => edit(c)}
          >
            Edit
          </button>
        </article>
      ))}
    </section>
  )
}
