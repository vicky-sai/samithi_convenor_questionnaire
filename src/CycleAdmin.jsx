import { CycleTracker, CycleStats } from './SubmissionHistory.jsx'
import { useConfirmation } from './Confirmation.jsx'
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
import { CycleSetupProgress } from './CycleSetupProgress.jsx'
import { CycleQuestions } from './CycleQuestions.jsx'
import { EditorTabs } from './EditorTabs.jsx'
import { SidePanel } from './SidePanel.jsx'

function unitCount(count, singular, plural) {
  return count + ' ' + (count === 1 ? singular : plural)
}

function CycleOrganisationSummary({ cycle }) {
  const { captureName, samithis, mandalis, states, districts } =
    cycle.organisationCoverage
  const total = samithis + mandalis
  const counts = [
    unitCount(total, 'unit', 'units'),
    unitCount(samithis, 'Samithi', 'Samithis'),
    unitCount(mandalis, 'Bhajan Mandali', 'Bhajan Mandalis'),
  ]
  if (states || districts) {
    counts.push(unitCount(states, 'state', 'states'), unitCount(districts, 'district', 'districts'))
  }
  return (
    <dl className="fa-cycle-organisation">
      <div>
        <dt>Linked snapshot</dt>
        <dd>
          {captureName || (cycle.captureId ? 'Snapshot ' + cycle.captureId : 'No linked snapshot')}
        </dd>
      </div>
      <div>
        <dt>Organisational coverage</dt>
        <dd>{total ? counts.join(' · ') : 'No units selected'}</dd>
      </div>
    </dl>
  )
}

export function CycleAdmin({
  configure,
  publish,
  cycles,
  cards,
  canRead,
  canReopen,
  frameworks,
  api,
  refresh,
  onSaved,
  onSnapshot,
  renderSettings,
}) {
  const [tracking,setTracking]=useState(null)
  const [step,setStep] = useState(0)
  const ask = useConfirmation()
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
    setStep(0)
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
        !(await ask(
          'Remove category?',
          'Removing this category also removes its settings from this cycle.',
          'Remove category',
        ))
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
            !(await ask(
              'Switch framework version?',
              'Some saved choices are unavailable in this version. Switching will keep the settings that still apply.',
              'Switch version',
            ))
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
      const result = await api('saveCycle', { cycle: { ...draft, deferSnapshot: true } })
      onSaved(result)
      setDraft(null)
      setMessage(
        result.snapshotIssue
          ? 'Draft saved. ' + result.snapshotIssue
          : 'Assessment cycle saved.',
      )
      if (!draft.id) onSnapshot(result.id,result.reviewId)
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
  async function assess(cycle) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const {processed,pending}=await api('runQuestionAssessment',{cycleId:cycle.id})
      setMessage(cycle.name + ' · ' + (processed ? processed + ' submitted revisions assessed.' : 'No new submitted revisions with configured rules to assess.') +
        (pending ? ' '+pending+' queued. Run again to continue.' : ''))
    } catch(e) {setError(e.message)} finally {setBusy(false)}
  }
  if(tracking) return <CycleTracker cycle={tracking} canRead={canRead} canReopen={canReopen} onChanged={refresh} onBack={()=>setTracking(null)}/>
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
        <SidePanel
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
              <CycleSetupProgress current={step} completedThrough={step > 0 && draft.name.trim() && !dateError ? 0 : -1} />
              <EditorTabs onSelect={setStep}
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
        </SidePanel>
      )}
      {cycles.map((c) => (
        <article className="fa-record fa-cycle-card st-cycle" key={c.id}>
          <div className="fa-record-info">
            <h3>{c.name}</h3>
            <small>
              {c.dateFrom} – {c.dateTo} · {cycleStatusLabel(c.status)}
            </small>
            <CycleOrganisationSummary cycle={c} />
            {cards && <CycleStats categories={cards.find(card=>card.id===c.id)?.categories}/>}
            {cards && !cards.some(card=>card.id===c.id) && <small>No confirmed coverage in your submission scope.</small>}
            <details><summary>Questionnaire versions</summary>{frameworks.map((f) => {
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
            })}</details>
          </div>
          <div className="st-cycle-actions">{cards?.some(card => card.id === c.id) && <button className="fa-action" onClick={()=>setTracking(c)}>View Submissions</button>}
          {publish && (['closed','archived'].includes(c.status) || (c.status==='open' && c.closesOn && c.closesOn < new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}))) &&
            <button type="button" className="fa-action" disabled={busy} onClick={()=>assess(c)}>Run question assessment</button>}
          <button className="fa-action" onClick={() => onSnapshot(c.id)}>
            Organisational snapshot
          </button>
          <button
            hidden={!configure}
            className="fa-action"
            aria-label={'Edit ' + c.name}
            onClick={() => edit(c)}
          >
            Edit
          </button></div>
        </article>
      ))}
    </section>
  )
}
