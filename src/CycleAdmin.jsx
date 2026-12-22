import { CycleTracker } from './SubmissionHistory.jsx'
import { CycleCard, runLevel } from './CycleCard.jsx'
import { useConfirmation } from './Confirmation.jsx'
import {
  cycleDateIssue,
  cycleStatusLabel,
  firstFutureDate,
  indiaToday,
  latestPeriodEnd,
  overlapWarning,
  windowChangeWarnings,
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
import { CycleTranslationFixes } from './CycleTranslationFixes.jsx'
import { CycleOptionAdd } from './CycleOptionAdd.jsx'
import { CycleOptionOrder } from './CycleOptionOrder.jsx'
import { CycleLimits } from './CycleLimits.jsx'
import { CycleLanguages } from './CycleLanguages.jsx'
import { adminLevels, levelLabel, levelMaster, levelNoun } from './data/admin-levels.js'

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
  // One run at a time. It continues batch after batch until nothing is queued or it is stopped.
  const [running, setRunning] = useState(null)
  const stopRun = useRef(false)
  const mounted = useRef(true)
  useEffect(() => () => {
    mounted.current = false
  }, [])
  const [extending, setExtending] = useState(null)
  const [languaging, setLanguaging] = useState(null)
  const [adding, setAdding] = useState(null)
  const [fixing, setFixing] = useState(null)
  const [optioning, setOptioning] = useState(null)
  const [ordering, setOrdering] = useState(null)
  const [limiting, setLimiting] = useState(null)
  const [reopening, setReopening] = useState(null)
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
  // Reporting periods may overlap within a level, with a warning.
  const sameLevel = cycles.filter((c) => (c.level || 'unit') === level)
  const frozen = previous && previous.status !== 'draft'
  const overlap = draft && !frozen ? overlapWarning(draft, sameLevel) : ''
  // Saving a new or changed period that overlaps asks first.
  const periodChanged = !previous || previous.dateFrom !== draft?.dateFrom || previous.dateTo !== draft?.dateTo
  const earliest = firstFutureDate()
  // The submission window may open or close today. The reporting period ends before it opens.
  const windowEarliest = indiaToday()
  const periodLatest = draft ? latestPeriodEnd(draft.opensOn, windowEarliest) : ''
  const dateError = draft
    ? cycleDateIssue(draft, previous, sameLevel, earliest, true)
    : ''
  // Changes to an in-progress cycle's window that give convenors less time, or none.
  const windowWarnings =
    draft && previous?.status === 'open' && draft.status === 'open'
      ? windowChangeWarnings(previous, draft)
      : []
  function minimum(field, start) {
    const existing = previous?.[field]
    const min =
      frozen && existing && draft[field] === existing && existing < windowEarliest
        ? existing
        : windowEarliest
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
    if (windowWarnings.length &&
      !(await ask('Change the submission window?', windowWarnings.join(' '), 'Change the window')))
      return
    if (overlap && periodChanged &&
      !(await ask('Save an overlapping reporting period?', overlap, 'Save anyway')))
      return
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
    const level = runLevel(cycle, kind)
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
  // Draft pillar or overall grades become final, which releases them to Sai viewers where
  // Settings show grades. token is the state of the grades the card showed.
  async function finalise(cycle, level, token) {
    if (saving.current) return
    const name = level === 'PILLAR' ? 'pillar' : 'overall'
    const n = cycle.progress?.[name]?.done ?? 0
    const confirmed = await ask(
      'Finalise ' + name + ' grades?',
      'The ' + name + ' grades of ' + n.toLocaleString('en-IN') + (n === 1 ? ' submitted revision' : ' submitted revisions') + ' in ' + cycle.name +
        ' become final. Sai viewers see final grades where Settings show grades. A rerun or a rule change puts them back to draft.',
      'Finalise ' + name + ' grades',
    )
    if (!confirmed) return
    saving.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api('finaliseGrades', { cycleId: cycle.id, stage: level, token })
      setMessage(cycle.name + ' · ' + (level === 'PILLAR' ? 'Pillar' : 'Overall') + ' grades finalised.')
    } catch (e) {
      setError(e.message)
    } finally {
      saving.current = false
      setBusy(false)
      await refresh().catch(() => {})
    }
  }
  async function reopenGrades(e) {
    e.preventDefault()
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setReopening((x) => ({ ...x, error: '' }))
    const { cycle, level, reason } = reopening
    try {
      const result = await api('reopenGrades', { cycleId: cycle.id, stage: level, reason: reason.trim() })
      setReopening(null)
      setMessage(cycle.name + ' · ' + (result.reopened.length > 1 ? 'Pillar and overall grades are' : (level === 'PILLAR' ? 'Pillar' : 'Overall') + ' grades are') + ' back to draft.')
      document.getElementById('cycle-more-' + cycle.id)?.focus()
      await refresh().catch(() => {})
    } catch (err) {
      setReopening((x) => ({ ...x, error: err.message }))
      if (err.status === 409) await refresh().catch(() => {})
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
    const first = indiaToday()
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
                          min={k === 'dateTo' ? draft.dateFrom || undefined : undefined}
                          max={frozen ? undefined : periodLatest}
                          value={draft[k]}
                          onChange={(e) => set(k, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                  {!frozen && (
                    <small>
                      A prior period: it must end before submissions open,
                      that is before Opens on or, without it, before the day
                      the cycle is opened.
                    </small>
                  )}
                  {overlap && (
                    <p className="fa-note" role="status">
                      {overlap}
                    </p>
                  )}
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
                    Leave Opens on empty to accept submissions as soon as
                    the cycle is opened, and Closes on empty to accept them
                    until the cycle is marked Completed.
                  </small>
                  {windowWarnings.length > 0 && (
                    <div className="fa-note" role="status">
                      <strong>This changes when convenors can submit.</strong>
                      <ul>
                        {windowWarnings.map((w) => <li key={w}>{w}</li>)}
                      </ul>
                    </div>
                  )}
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
  // Stages follow the India date, as the submission window does.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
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
      <div className="cy-list">
        {filtered.map((c) => (
          <CycleCard
            key={c.id}
            cycle={c}
            card={cards?.find((card) => card.id === c.id)}
            scoped={Boolean(cards)}
            frameworks={frameworks}
            today={today}
            busy={busy}
            running={running?.cycleId === c.id ? running : null}
            runBlocked={Boolean(running)}
            can={{
              edit: configure || assessment,
              configure,
              publish,
              run: publish || assessment,
              track: Boolean(cards?.some((card) => card.id === c.id)),
            }}
            on={{
              track: () => setTracking(c),
              edit: (start) => edit(c, start),
              run: (kind, retry) => assess(c, kind, retry),
              finalise: (level, token) => finalise(c, level, token),
              reopen: (level) => setReopening({ cycle: c, level, reason: '', error: '' }),
              stop,
              extend: () => setExtending({ cycle: c, closesOn: laterCloseDate(c), error: '' }),
              languages: () => {
                setMessage('')
                setLanguaging(c)
              },
              add: () => {
                setMessage('')
                setAdding(c)
              },
              fixes: () => {
                setMessage('')
                setFixing(c)
              },
              option: () => {
                setMessage('')
                setOptioning(c)
              },
              order: () => {
                setMessage('')
                setOrdering(c)
              },
              limits: () => {
                setMessage('')
                setLimiting(c)
              },
              toggleActive: () => setActive(c),
            }}
          />
        ))}
      </div>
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
      {reopening && (
        <SidePanel title={'Reopen ' + (reopening.level === 'PILLAR' ? 'pillar' : 'overall') + ' grades'} onClose={() => !busy && setReopening(null)}>
          <form className="fa-dialog-body fa-stack" onSubmit={reopenGrades}>
            <p>
              The {reopening.level === 'PILLAR' ? 'pillar' : 'overall'} grades of <strong>{reopening.cycle.name}</strong> go back to draft
              {reopening.level === 'PILLAR' && reopening.cycle.finality?.overall.finalisedAt && ', and the overall grades with them'}.
              Sai viewers no longer see them until they are finalised again. The grades themselves are unchanged.
            </p>
            <label className="fa-field">
              Reason, recorded in the cycle's history
              <textarea required maxLength={500} disabled={busy} value={reopening.reason}
                onChange={(e) => setReopening((x) => ({ ...x, reason: e.target.value, error: '' }))} />
            </label>
            {reopening.error && <p className="fa-error" role="alert">{reopening.error}</p>}
            <div className="fa-line">
              <button type="button" className="fa-action" disabled={busy} onClick={() => setReopening(null)}>Cancel</button>
              <button type="submit" className="fa-action accent" disabled={busy || !reopening.reason.trim()}>{busy ? 'Reopening…' : 'Reopen grades'}</button>
            </div>
          </form>
        </SidePanel>
      )}
      {languaging && (
        <CycleLanguages cycle={languaging} api={api}
          onClose={() => {
            document.getElementById('cycle-more-' + languaging.id)?.focus()
            setLanguaging(null)
          }}
          onSaved={(result) => {
            onSaved(result)
            setMessage(languaging.name + ' · Languages saved.')
            setLanguaging(null)
          }}
          onStale={refresh} />
      )}
      {adding && (
        <CycleDraftAdditions cycle={adding} frameworks={frameworks} api={api} refresh={refresh}
          onClose={() => {
            document.getElementById('cycle-more-' + adding.id)?.focus()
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
      {fixing && (
        <CycleTranslationFixes cycle={fixing} frameworks={frameworks} api={api} refresh={refresh}
          onClose={() => {
            document.getElementById('cycle-more-' + fixing.id)?.focus()
            setFixing(null)
          }}
          onDone={async ({ fixed, version, cleared, reopened, cycles: others }) => {
            setMessage(fixing.name + ' · ' + fixed + (fixed === 1 ? ' translation fix' : ' translation fixes') + ' applied to version ' + version + '.' +
              (cleared ? ' ' + cleared + (cleared === 1 ? ' answer' : ' answers') + ' cleared' +
                (reopened ? ' and ' + reopened + (reopened === 1 ? ' submission' : ' submissions') + ' reopened' : '') + '.' : '') +
              (others.length ? ' Also shown in ' + others.join(', ') + '.' : ''))
            setFixing(null)
            await refresh().catch(() => {})
          }} />
      )}
      {optioning && (
        <CycleOptionAdd cycle={optioning} frameworks={frameworks} api={api} refresh={refresh}
          onClose={() => {
            document.getElementById('cycle-more-' + optioning.id)?.focus()
            setOptioning(null)
          }}
          onDone={async ({ label, question, versions, categories, drafts }) => {
            const copied = drafts.filter((d) => d.action !== 'skip').length
            const skipped = drafts.filter((d) => d.action === 'skip').map((d) => d.name)
            const on = categories.filter((x) => x.on).map((x) => x.name)
            const off = categories.filter((x) => !x.on).map((x) => x.name)
            setMessage(optioning.name + ' · “' + label + '” added to ' + question + ' in version ' + [...new Set(versions)].join(' and ') + '.' +
              (on.length ? ' Switched on for ' + on.join(' and ') + '.' : '') +
              (off.length ? ' Switched off for ' + off.join(' and ') + ' until you give it an outcome in Questions and settings.' : '') +
              (drafts.length ? ' Copied into ' + copied + (copied === 1 ? ' working draft' : ' working drafts') + '.' : '') +
              (skipped.length ? ' Skipped: ' + skipped.join(', ') + '.' : ''))
            setOptioning(null)
            await refresh().catch(() => {})
          }} />
      )}
      {ordering && (
        <CycleOptionOrder cycle={ordering} frameworks={frameworks} api={api} refresh={refresh}
          onClose={() => {
            document.getElementById('cycle-more-' + ordering.id)?.focus()
            setOrdering(null)
          }}
          onDone={async ({ question, field, versions, drafts }) => {
            const copied = drafts.filter((d) => d.action === 'copy').length
            const skipped = drafts.filter((d) => d.action === 'skip').map((d) => d.name)
            setMessage(ordering.name + ' · Answer options of ' + question + (field ? ' › ' + field : '') + ' reordered in version ' +
              versions.join(' and ') + '.' +
              (copied ? ' Copied into ' + copied + (copied === 1 ? ' working draft' : ' working drafts') + '.' : '') +
              (skipped.length ? ' Skipped: ' + skipped.join(', ') + '.' : ''))
            setOrdering(null)
            await refresh().catch(() => {})
          }} />
      )}
      {limiting && (
        <CycleLimits cycle={limiting} frameworks={frameworks} api={api} refresh={refresh}
          onClose={() => {
            document.getElementById('cycle-more-' + limiting.id)?.focus()
            setLimiting(null)
          }}
          onDone={async ({ question, field, versions, cycles: changedCycles, drafts }) => {
            const cleared = changedCycles.reduce((n, x) => n + x.cleared, 0)
            const reopened = changedCycles.reduce((n, x) => n + x.reopened, 0)
            const copied = drafts.filter((d) => d.action === 'copy').length
            const skipped = drafts.filter((d) => d.action === 'skip').map((d) => d.name)
            setMessage(limiting.name + ' · Answer limits of ' + question + (field ? ' › ' + field : '') + ' changed in version ' +
              versions.join(' and ') + '.' +
              (cleared ? ' ' + cleared + (cleared === 1 ? ' answer' : ' answers') + ' cleared' +
                (reopened ? ' and ' + reopened + (reopened === 1 ? ' submission' : ' submissions') + ' reopened' : '') + '.'
                : ' No answer needed clearing.') +
              (copied ? ' Copied into ' + copied + (copied === 1 ? ' working draft' : ' working drafts') + '.' : '') +
              (skipped.length ? ' Skipped: ' + skipped.join(', ') + '.' : ''))
            setLimiting(null)
            await refresh().catch(() => {})
          }} />
      )}
    </section>
  )
}
