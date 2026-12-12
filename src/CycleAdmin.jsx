import { CycleTracker, CycleStats } from './SubmissionHistory.jsx'
import { useConfirmation } from './Confirmation.jsx'
import {
  cycleDateIssue,
  cycleStatusLabel,
  firstFutureDate,
} from './data/cycle-dates.js'
import React, { useEffect, useRef, useState } from 'react'
import {
  compatibleCycleRules,
  masterFrameworkId,
} from './data/cycle-questionnaire.js'
import { CycleSetupProgress } from './CycleSetupProgress.jsx'
import { CycleGradation } from './CycleGradation.jsx'
import { CycleQuestions } from './CycleQuestions.jsx'
import { OrganisationSnapshots } from './OrganisationSnapshot.jsx'
import { SidePanel } from './SidePanel.jsx'
import { CycleDraftAdditions } from './CycleDraftAdditions.jsx'
import { adminLevels, levelCount, levelLabel, levelMaster, levelNoun } from './data/admin-levels.js'

// Structural equality for saved questionnaire settings, whatever the key order.
function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a).filter((k) => a[k] !== undefined)
  const other = Object.keys(b).filter((k) => b[k] !== undefined)
  return keys.length === other.length && keys.every((k) => same(a[k], b[k]))
}
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1)
function unitCount(count, singular, plural) {
  return count + ' ' + (count === 1 ? singular : plural)
}

// The levels a cycle's submissions go through after it closes, as its progress names them.
const progressKeys = { question: 'question', PILLAR: 'pillar', OVERALL: 'overall' }
const runVerbs = { question: 'Assessing', PILLAR: 'Grading pillars', OVERALL: 'Grading overall' }

// A run in progress: how far it has got, with a way to stop after the current batch.
function RunProgress({ run, onStop }) {
  const done = run.total == null ? null : Math.min(run.total, run.startDone + run.processed)
  return (
    <div className="cy-run" role="status" aria-live="polite">
      <span>
        {runVerbs[run.kind]}… {done == null ? run.processed + ' processed' : done + ' of ' + run.total}
        {run.failed > 0 && ' · ' + run.failed + ' set aside'}
      </span>
      {done != null && run.total > 0 && <progress max={run.total} value={done} aria-label="Progress" />}
      <button type="button" className="st-link" disabled={run.stopping} onClick={onStop}>
        {run.stopping ? 'Stopping…' : 'Stop'}
      </button>
    </div>
  )
}

function CycleOrganisationSummary({ cycle }) {
  const { captureName, samithis, mandalis, states, districts, participants } =
    cycle.organisationCoverage
  const level = cycle.level || 'unit'
  // A district, state or national cycle counts the bodies it covers.
  const total = level === 'unit' ? samithis + mandalis : participants || 0
  const counts = level === 'unit' ? [
    unitCount(total, 'unit', 'units'),
    unitCount(samithis, 'Samithi', 'Samithis'),
    unitCount(mandalis, 'Bhajan Mandali', 'Bhajan Mandalis'),
  ] : [levelCount(level, total)]
  if (level === 'unit' && (states || districts)) {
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
        <dd>{total ? counts.join(' · ') : 'No ' + levelNoun(level, 0) + ' selected'}</dd>
      </div>
    </dl>
  )
}

export function CycleAdmin({
  configure,
  assessment = false,
  publish,
  cycles,
  cards,
  canRead,
  canReopen,
  reopenAutomatically = true,
  frameworks,
  api,
  refresh,
  onSaved,
  guard,
  renderSettings,
}) {
  const [tracking,setTracking]=useState(null)
  const [retrying, setRetrying] = useState(null)
  // One run at a time. It continues batch after batch until nothing is queued or it is stopped.
  const [running, setRunning] = useState(null)
  const stopRun = useRef(false)
  const mounted = useRef(true)
  useEffect(() => () => {
    mounted.current = false
  }, [])
  const [extending, setExtending] = useState(null)
  const [adding, setAdding] = useState(null)
  const [step,setStep] = useState(0)
  const ask = useConfirmation()
  const form = useRef(null)
  const setupHeading = useRef(null)
  const returnButton = useRef(null)
  const original = useRef(null)
  const [coverageGuard, setCoverageGuard] = useState(false)
  const [gradationGuard, setGradationGuard] = useState(false)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const saving = useRef(false)
  const [draft, setDraft] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  const changed = draft && draft !== original.current
  const editing = Boolean(draft)
  // A cycle assesses one admin level with that level's framework.
  const level = draft?.level || 'unit'
  const master = frameworks.find((f) => f.id === levelMaster(level))
  const levelFrameworks = frameworks.filter((f) => (f.level || 'unit') === level)
  const unitMaster = frameworks.find((f) => f.id === masterFrameworkId)
  // Levels with a published framework can be chosen. The level is fixed once a snapshot is linked.
  const levelChoices = adminLevels.filter(
    (l) => l.id === 'unit' || frameworks.some((f) => f.id === l.master && f.published) || l.id === level,
  )
  useEffect(() => {
    if (editing) setupHeading.current?.focus()
    else if (returnButton.current) {
      document.getElementById(returnButton.current)?.focus()
      returnButton.current = null
    }
  }, [editing, step])
  const navigationGuard = busy ? 'busy' : coverageGuard || gradationGuard || (changed ? 'cycle' : false)
  useEffect(() => {
    guard(navigationGuard)
    return () => guard(false)
  }, [navigationGuard, guard])
  function set(k, v) {
    setError('')
    setDraft((prev) => ({ ...prev, [k]: v }))
  }
  function edit(c, start = 0) {
    if (!draft) returnButton.current = document.activeElement?.id
    setStep(start)
    original.current = c || {
        name: '',
        dateFrom: '',
        dateTo: '',
        opensOn: '',
        closesOn: '',
        status: 'draft',
        level: 'unit',
        bindings: Object.fromEntries(
          unitMaster?.published
            ? frameworks
                .filter((f) => (f.level || 'unit') === 'unit')
                .map((f) => [f.id, unitMaster.published])
            : [],
        ),
      }
    setDraft(original.current)
    setError('')
    setMessage('')
  }
  async function canLeave() {
    if (navigationGuard === 'busy') return false
    if (!navigationGuard) return true
    return ask('Leave without saving?', 'Unsaved changes on this screen will be discarded.', 'Discard and leave')
  }
  async function close() {
    if (!(await canLeave())) return
    setDraft(null)
    setError('')
  }
  const previous = draft?.id ? cycles.find((c) => c.id === draft.id) : undefined
  // Reporting periods may not overlap within a level.
  const sameLevel = cycles.filter((c) => (c.level || 'unit') === level)
  const frozen = previous && previous.status !== 'draft'
  const earliest = firstFutureDate()
  const dateError = draft
    ? cycleDateIssue(draft, previous, sameLevel, earliest, true)
    : ''
  function minimum(field, start) {
    const existing = previous?.[field]
    const min =
      frozen && existing && draft[field] === existing && existing < earliest
        ? existing
        : earliest
    return start && start > min ? start : min
  }
  async function chooseLevel(next) {
    if (next === level) return
    if (
      Object.keys(draft.questionnaire || {}).length &&
      !(await ask(
        'Change the admin level?',
        'The cycle will use the ' + (levelLabel(next) || next) + ' framework. Question choices made for the current level are removed.',
        'Change level',
      ))
    )
      return
    const nextMaster = frameworks.find((f) => f.id === levelMaster(next))
    const included = frameworks.filter((f) => (f.level || 'unit') === next)
    setError('')
    setDraft({
      ...draft,
      level: next,
      bindings: Object.fromEntries(
        nextMaster?.published ? included.map((f) => [f.id, nextMaster.published]) : [],
      ),
      bindingSources: Object.fromEntries(
        nextMaster?.published ? included.map((f) => [f.id, nextMaster.id]) : [],
      ),
      questionnaire: {},
    })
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
      bindingSources[frame.id] = master.id
      bindings[frame.id] = Number(version)
      if (rules) {
        setBusy(true)
        try {
          const catalogue =
            master.published === Number(version) && master.live
              ? master.live
              : (
                  await api('cycleMaster', {
                    id: master.id,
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
  function validDetails() {
    const issue = !draft.name.trim() ? 'Enter a cycle name.' : cycleDateIssue(draft, previous, sameLevel) ||
      (!Object.keys(draft.bindings).length && draft.id !== 'initial' ? 'Choose a participating category and version.' : '')
    if (issue) {
      setError(issue)
      setStep(0)
      return false
    }
    return true
  }
  async function navigate(next) {
    if (step === next || busy) return
    if (step >= 2) {
      if (!(await canLeave())) return
      // Coverage operations can change the revision, confirmation and status.
      edit(previous, next)
      return
    }
    if (next > step && (changed || !draft.id) &&
      (!form.current?.reportValidity() || !validDetails())) return
    if (next >= 2 && (changed || !draft.id)) return save(true, next)
    setError('')
    setStep(next)
  }
  // Changing an opened cycle's questions can reopen submissions and, once
  // assessment has run, replaces its results. Both need a confirmation.
  async function confirmLiveChange(assessed) {
    return ask(
      assessed ? 'Replace the assessment results?' : 'Change an opened cycle?',
      (assessed
        ? 'Question assessment has already run for ' + previous.name + '. Saving marks its current results as superseded. They stay in the history, and the question assessment must be run again with the new settings. '
        : '') +
        (reopenAutomatically
          ? 'Submitted questionnaires that now need answers to added questions will be reopened for their convenors.'
          : 'Submitted questionnaires that now need answers to added questions stay submitted. The settings say to reopen them by hand from View Submissions.'),
      assessed ? 'Save and replace results' : 'Save changes',
    )
  }
  async function save(continueToCoverage, nextStep = 2) {
    if (saving.current || !form.current?.reportValidity() || !validDetails()) return
    const live = frozen && !same(draft.questionnaire, previous?.questionnaire)
    let confirmRerun = live && previous.assessmentStarted
    if (live && !(await confirmLiveChange(confirmRerun))) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      let result
      try {
        result = await api('saveCycle', { cycle: { ...draft, deferSnapshot: true, ...(confirmRerun && { confirmRerun: true }) } })
      } catch (e) {
        // Assessment started after this editor was opened.
        if (!e.rerunRequired || confirmRerun || !(await confirmLiveChange(true))) throw e
        confirmRerun = true
        result = await api('saveCycle', { cycle: { ...draft, deferSnapshot: true, confirmRerun: true } })
      }
      onSaved(result)
      if (continueToCoverage) edit(result.cycles.find(c => c.id === result.id), nextStep)
      else setDraft(null)
      const change = result.questionChange
      setMessage(['Assessment cycle saved.',
        ...(change?.reopened ? [change.reopened + (change.reopened === 1 ? ' submission was' : ' submissions were') + ' reopened for the added questions.'] : []),
        ...(change?.waiting ? [change.waiting + (change.waiting === 1 ? ' submission needs' : ' submissions need') + ' answers to added questions. Extend the close date, then reopen them from View Submissions.'] : []),
        ...(change?.held?.length ? [change.held.length + (change.held.length === 1 ? ' submission has' : ' submissions have') + ' new questions to answer and ' + (change.held.length === 1 ? 'stays' : 'stay') + ' submitted until reopened from View Submissions: ' + change.held.join(', ') + '.'] : []),
        ...(change?.superseded ? ['Earlier question assessment results were superseded. Run the question assessment again.'] : []),
        ...(result.gradationIssues?.length ? ['Check the gradation rules, which cannot be used as they are: ' + result.gradationIssues.join('; ')] : []),
      ].join(' '))
    } catch (e) {
      setError(e.message)
      if (e.status === 409 && !e.rerunRequired) {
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
  // Question assessment, then pillar gradation, then overall gradation: each a separate run.
  // Revisions that fail are set aside so the rest go on; a retry queues them again.
  const runNames = { question: 'question assessment', PILLAR: 'pillar gradation', OVERALL: 'overall gradation' }
  async function assess(cycle, kind = 'question', retry = false) {
    if (running) return
    stopRun.current = false
    setError('')
    setMessage('')
    setRetrying(null)
    const level = cycle.progress?.[progressKeys[kind]]
    let processed = 0,
      pending = 0,
      failed = 0,
      unconfigured = [],
      stopped = false
    const show = () => mounted.current && setRunning({ cycleId: cycle.id, kind, processed, failed, total: level?.total ?? null, startDone: level?.done ?? 0, stopping: stopRun.current })
    show()
    try {
      // Each request processes a small batch; continue while revisions are queued.
      for (let first = true; mounted.current; first = false) {
        const body = { cycleId: cycle.id, ...(retry && first && { retry: true }) }
        const result = kind === 'question' ? await api('runQuestionAssessment', body) : await api('runGradation', { ...body, stage: kind })
        const before = pending
        processed += result.processed
        pending = result.pending
        failed = result.failed
        unconfigured = result.unconfigured || []
        show()
        if (!pending) break
        if (stopRun.current || (!first && !result.processed && pending === before)) {
          stopped = true
          break
        }
      }
      if (!mounted.current) return
      const done = kind === 'question' ? 'assessed' : 'graded'
      const count = (n) => n + (n === 1 ? ' submitted revision' : ' submitted revisions')
      setMessage([
        cycle.name + ' · ' + (stopped
          ? 'Stopped after ' + count(processed) + ' ' + done + '. ' + pending + ' still queued; run again to continue.'
          : processed
            ? upper(runNames[kind]) + ' finished: ' + count(processed) + ' ' + done + '.'
            : 'No submitted revisions were waiting for ' + runNames[kind] + '.'),
        ...(failed ? [failed + (failed === 1 ? ' revision' : ' revisions') + ' could not be processed and ' + (failed === 1 ? 'was' : 'were') + ' set aside. The reason is recorded with each run; retry once the cause is fixed.'] : []),
        ...(unconfigured.length ? ['Not ' + done + ' for lack of rules: ' + unconfigured.join(', ') + '.'] : []),
      ].join(' '))
      if (failed) setRetrying({ cycle, kind })
    } catch (e) {
      if (mounted.current) setError(e.message)
    } finally {
      if (mounted.current) {
        setRunning(null)
        await refresh().catch(() => {})
      }
    }
  }
  function stop() {
    stopRun.current = true
    setRunning((r) => r && { ...r, stopping: true })
  }
  // Deactivation is reversible: the cycle keeps its status, coverage and submissions.
  async function setActive(cycle) {
    if (saving.current) return
    const active = cycle.deactivated
    const confirmed = await ask(
      (active ? 'Reactivate ' : 'Deactivate ') + cycle.name + '?',
      active
        ? 'The cycle returns to how it was. While it is in progress and within its dates, convenors can submit again. It is included in question assessment and progress figures again.'
        : 'Convenors cannot start, change or submit questionnaires for this cycle. Submissions already made stay viewable, read-only, but are left out of question assessment and progress figures. You can reactivate the cycle later.',
      active ? 'Reactivate' : 'Deactivate',
    )
    if (!confirmed) return
    saving.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await api('setCycleActive', { id: cycle.id, revision: cycle.revision, active })
      onSaved(result)
      setMessage(cycle.name + (active ? ' · Reactivated.' : ' · Deactivated. Submissions are no longer accepted.'))
    } catch (e) {
      setError(e.message)
      if (e.status === 409) await refresh().catch(() => {})
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  // The new close date must be after the current one and not in the past.
  function laterCloseDate(cycle) {
    const next = new Date(cycle.closesOn + 'T00:00:00Z')
    next.setUTCDate(next.getUTCDate() + 1)
    const day = next.toISOString().slice(0, 10)
    const first = firstFutureDate()
    return day > first ? day : first
  }
  async function extendClose(e) {
    e.preventDefault()
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setExtending((x) => ({ ...x, error: '' }))
    const { cycle, closesOn } = extending
    try {
      const result = await api('extendCycleClose', { id: cycle.id, revision: cycle.revision, closesOn })
      onSaved(result)
      setExtending(null)
      setMessage(cycle.name + ' · Close date extended to ' + closesOn + '.')
    } catch (err) {
      setExtending((x) => ({ ...x, error: err.message }))
      if (err.status === 409) await refresh().catch(() => {})
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  if(tracking) return <CycleTracker cycle={tracking} canRead={canRead} canReopen={canReopen} onChanged={refresh} onBack={()=>setTracking(null)}/>
  if (draft) return (
    <section className="fa-panel fa-stack">
      <button type="button" className="st-link" disabled={navigationGuard === 'busy'} onClick={close}>← Assessment cycles</button>
      <div className="fa-heading-line"><h2 ref={setupHeading} tabIndex={-1}>{draft.id ? previous?.name || draft.name : 'Add assessment cycle'}</h2></div>
      <CycleSetupProgress current={step} onSelect={navigate} disabled={navigationGuard === 'busy'} />
      {step === 3 && previous ? (
        <CycleGradation key={draft.id} cycle={previous} frameworks={frameworks} api={api} guard={setGradationGuard} />
      ) : step === 2 ? (
        <OrganisationSnapshots key={draft.id} embedded cycles={cycles} initialCycle={draft.id}
          configure={configure} publish={publish} api={api} refresh={refresh} guard={setCoverageGuard} />
      ) : (
        <form ref={form} className="fa-stack" onSubmit={e => { e.preventDefault(); navigate(step + 1) }}>
          <fieldset className="fa-unset fa-stack" disabled={busy || (step === 0 && !configure)}>
            {step === 0 ? (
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
                {levelChoices.length > 1 && (
                  <label className="fa-field">
                    Admin level
                    <select
                      value={level}
                      disabled={frozen || Boolean(previous?.snapshotGeneration)}
                      onChange={(e) => chooseLevel(e.target.value)}
                    >
                      {levelChoices.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.id === 'unit' ? 'Samithis and Bhajan Mandalis' : l.label + ' · ' + levelNoun(l.id, 2)}
                        </option>
                      ))}
                    </select>
                    <small>
                      {previous?.snapshotGeneration && !frozen
                        ? 'The level is fixed because an organisational snapshot is linked to this cycle.'
                        : 'Who is assessed. Each level answers its own framework. Cycles of different levels may cover the same period.'}
                    </small>
                  </label>
                )}
                <fieldset className="fa-checks">
                  <legend>
                    {level === 'unit'
                      ? 'Participating units and master versions'
                      : 'Participating ' + levelNoun(level, 2) + ' and framework versions'}
                  </legend>
                  {levelFrameworks.map((f) => {
                    const version = draft.bindings[f.id]
                    const legacy =
                      version &&
                      draft.bindingSources?.[f.id] &&
                      draft.bindingSources[f.id] !== master?.id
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
                                  {level === 'unit' ? 'Master version' : 'Version'} {v}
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
                    {frozen && !['closed','open'].includes(previous.status) && <option value={previous.status}>{cycleStatusLabel(previous.status)}</option>}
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
            ) : (
              <CycleQuestions
                draft={draft}
                frameworks={frameworks}
                api={api}
                change={(value) => set('questionnaire', value)}
                frozen={!configure || previous?.id === 'initial' || previous?.status === 'archived'}
                criteriaLocked={!assessment || previous?.id === 'initial' || previous?.status === 'archived'}
                noAdditions={previous?.status === 'closed' || draft.status === 'closed'}
                saved={previous?.questionnaire || {}}
                renderSettings={renderSettings}
              />
            )}
          </fieldset>
          {(error || dateError) && <p className="fa-error" role="alert">{error || dateError}</p>}
        </form>
      )}
      <div className="fa-actions fa-cycle-navigation">
        {step > 0 && <button type="button" className="fa-action" disabled={navigationGuard === 'busy'} onClick={() => navigate(step - 1)}>Previous</button>}
        {step < 2 && (configure || assessment) && (changed || !draft.id) && <button type="button" className="fa-action" disabled={busy} onClick={() => save(false)}>Save and close</button>}
        {step < 2
          ? <button type="button" className="primary" disabled={busy} onClick={() => navigate(step + 1)}>
              {step === 0 ? 'Next: Questions and settings' : changed || !draft.id ? 'Save and continue to unit coverage' : 'Next: Unit coverage'}
            </button>
          : <>
              {step === 2 && <button type="button" className="primary" disabled={navigationGuard === 'busy'} onClick={() => navigate(3)}>Next: Gradation</button>}
              <button type="button" className="fa-action" disabled={navigationGuard === 'busy'} onClick={close}>Back to assessment cycles</button>
            </>}
      </div>
    </section>
  )
  const term = search.trim().toLowerCase()
  const filtered = cycles.filter(c => (!status || c.status === status) && (!category || c.bindings[category]) &&
    (!term || [c.name, c.organisationCoverage?.captureName].some(text => text?.toLowerCase().includes(term))))
  return (
    <section className="fa-panel fa-stack">
      <div className="fa-heading-line">
        <h2>Assessment cycles</h2>
        <button
          id="add-assessment-cycle"
          className="fa-action"
          hidden={!configure}
          disabled={busy || !!draft}
          onClick={() => edit()}
        >
          Add cycle
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {retrying && (
        <div className="fa-actions">
          <button type="button" className="fa-action" disabled={busy || !!running} onClick={() => assess(retrying.cycle, retrying.kind, true)}>
            Retry the revisions set aside
          </button>
        </div>
      )}
      {error && !draft && (
        <p className="fa-error" role="alert">
          {error}
        </p>
      )}
      <div className="fa-cycle-filters">
        <label className="fa-field">Search cycles<input type="search" placeholder="Cycle or snapshot name" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <label className="fa-field">Status<select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {[...new Set(cycles.map(c => c.status))].sort().map(s => <option key={s} value={s}>{cycleStatusLabel(s)}</option>)}
        </select></label>
        <label className="fa-field">Participating category<select aria-label="Participating category" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {frameworks.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select></label>
        {(search || status || category) && <button className="st-link" onClick={() => { setSearch(''); setStatus(''); setCategory('') }}>Clear filters</button>}
      </div>
      {!filtered.length && <p role="status">{cycles.length ? 'No cycles match these filters.' : 'No assessment cycles yet.'}</p>}
      {filtered.map((c) => (
        <article className="fa-record fa-cycle-card st-cycle" key={c.id}>
          <div className="fa-record-info">
            <h3>{c.name}</h3>
            <small>
              {c.level && c.level !== 'unit' && levelLabel(c.level) + ' level · '}
              {c.dateFrom} – {c.dateTo} · {cycleStatusLabel(c.status)}{c.deactivated && ' · Deactivated'}
            </small>
            <CycleOrganisationSummary cycle={c} />
            {c.deactivated && <small>Deactivated. No submissions are accepted, and submissions already made are left out of question assessment and progress figures.</small>}
            {cards && !c.deactivated && <CycleStats categories={cards.find(card=>card.id===c.id)?.categories}/>}
            {cards && !cards.some(card=>card.id===c.id) && <small>No confirmed coverage in your submission scope.</small>}
            <details><summary>Questionnaire versions</summary>{frameworks.filter((f) => (f.level || 'unit') === (c.level || 'unit')).map((f) => {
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
          {(publish || assessment) && !c.deactivated && (['closed','archived'].includes(c.status) || (c.status==='open' && c.closesOn && c.closesOn < new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}))) &&
            <>
              <button type="button" className="fa-action" disabled={busy || !!running} onClick={()=>assess(c)}>Run question assessment</button>
              <button type="button" className="fa-action" disabled={busy || !!running} onClick={()=>assess(c, 'PILLAR')}>Run pillar gradation</button>
              <button type="button" className="fa-action" disabled={busy || !!running} onClick={()=>assess(c, 'OVERALL')}>Run overall gradation</button>
            </>}
          {running?.cycleId === c.id && <RunProgress run={running} onStop={stop} />}
          {configure && c.status === 'open' && c.closesOn && (
            <button id={'cycle-extend-' + c.id} type="button" className="fa-action" disabled={busy}
              onClick={() => setExtending({ cycle: c, closesOn: laterCloseDate(c), error: '' })}>
              Extend close date
            </button>
          )}
          {publish && c.id !== 'initial' && c.status === 'open' && !c.deactivated && (
            <button id={'cycle-add-' + c.id} type="button" className="fa-action" disabled={busy}
              onClick={() => { setMessage(''); setAdding(c) }}>
              Add from draft
            </button>
          )}
          {publish && c.id !== 'initial' && c.status !== 'draft' && (
            <button id={'cycle-active-' + c.id} type="button" className="fa-action" disabled={busy} onClick={() => setActive(c)}>
              {c.deactivated ? 'Reactivate' : 'Deactivate'}
            </button>
          )}
          <button id={'cycle-coverage-' + c.id} className="fa-action" onClick={() => edit(c, 2)}>
            Unit coverage
          </button>
          <button
            id={'cycle-edit-' + c.id}
            hidden={!configure && !assessment}
            className="fa-action"
            aria-label={'Edit ' + c.name}
            onClick={() => edit(c)}
          >
            Edit
          </button></div>
        </article>
      ))}
      {extending && (
        <SidePanel title="Extend close date" onClose={() => !busy && setExtending(null)}>
          <form className="fa-dialog-body fa-stack" onSubmit={extendClose}>
            <p>
              <strong>{extending.cycle.name}</strong> currently closes on {extending.cycle.closesOn}.
              Convenors can keep submitting until the new date. Submissions already made are unchanged.
            </p>
            <label className="fa-field">
              New close date (India time)
              <input type="date" required min={laterCloseDate(extending.cycle)} value={extending.closesOn}
                onChange={(e) => setExtending((x) => ({ ...x, closesOn: e.target.value, error: '' }))} />
            </label>
            {extending.error && <p className="fa-error" role="alert">{extending.error}</p>}
            <div className="fa-line">
              <button type="button" className="fa-action" disabled={busy} onClick={() => setExtending(null)}>Cancel</button>
              <button type="submit" className="fa-action accent" disabled={busy}>{busy ? 'Saving…' : 'Extend close date'}</button>
            </div>
          </form>
        </SidePanel>
      )}
      {adding && (
        <CycleDraftAdditions cycle={adding} frameworks={frameworks} api={api} refresh={refresh}
          onClose={() => {
            document.getElementById('cycle-add-' + adding.id)?.focus()
            setAdding(null)
          }}
          onDone={async ({ added, cycles: switchedOff, version }) => {
            setMessage(adding.name + ' · ' + added.length + (added.length === 1 ? ' item' : ' items') + ' added to version ' + version +
              '. They are switched off in ' + switchedOff + (switchedOff === 1 ? ' cycle' : ' cycles') +
              ' until you switch them on in Questions and settings.')
            setAdding(null)
            await refresh().catch(() => {})
          }} />
      )}
    </section>
  )
}
