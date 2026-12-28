import { cycleStatusLabel } from './data/cycle-dates.js'
import { masterFrameworkId } from './data/cycle-questionnaire.js'
import { SubmissionHistory } from './SubmissionHistory.jsx'
import { adminPermissions } from './data/permissions.js'
import { memberIdentifier } from './data/sai-access.js'
import { api, onMaintenance, selectAccessMode } from './api.js'
import { useAnswerQueue } from './useAnswerQueue.js'
import { QuestionLanguage } from './QuestionLanguage.jsx'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronLeft,
  Globe2,
  KeyRound,
  Ellipsis,
  Smartphone,
} from 'lucide-react'
import { languages } from './data/catalog.js'
import { cycleLanguageIds } from './data/settings.js'
import { copy } from './copy.js'
import { assessmentSummary, unitProfileConfirmed } from './framework.js'
import { Assessment, ResponseList, ReviewCounts } from './Assessment.jsx'
import { SidePanel } from './SidePanel.jsx'
import { FrameworkAdmin } from './FrameworkAdmin.jsx'
import './framework.css'
import {
  FlowTitle,
  Footer,
  Greeting,
  Header,
  IdentitySummary,
  Journey,
  NoCycle,
  PortalIdentity,
  LanguageChooser,
  Receipt,
  Verification,
} from './components.jsx'
import { nothingToFill } from './data/cycle-stage.js'

function initialLang() {
  try {
    const saved = localStorage.getItem('samithi-language')
    return languages.some((l) => l.id === saved) ? saved : 'en'
  } catch {
    return 'en'
  }
}
// The reporting period stands out: it is the period every answer describes.
export function CyclePeriod({ cycle, lang, showName = false }) {
  if (!cycle) return null
  const format = new Intl.DateTimeFormat(lang, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
  const date = (value) => <time dateTime={value}>{format.format(new Date(value))}</time>
  const period = cycle.dateFrom && cycle.dateTo
  const notes = [
    showName && cycle.name,
    cycle.opensOn && <>Opens {date(cycle.opensOn)}</>,
    cycle.closesOn && <>Closes {date(cycle.closesOn)}</>,
  ].filter(Boolean)
  if (!period && !notes.length) return null
  return <div className="cycle-period">
    {period && <p className="cycle-period-range">
      <span>Reporting period</span>
      <strong>{date(cycle.dateFrom)} – {date(cycle.dateTo)}</strong>
    </p>}
    {notes.length > 0 && <small>
      {notes.map((note, i) => <React.Fragment key={i}>{i > 0 && ' · '}{note}</React.Fragment>)}
    </small>}
  </div>
}

export default function App() {
  const [lang, setLocale] = useState(initialLang),
    [page, setPage] = useState('welcome'),
    [modal, setModal] = useState('')
  const [phone, setPhone] = useState(''),
    [credential, setCredential] = useState(''),
    [challenge, setChallenge] = useState(''),
    [error, setError] = useState('')
  const [profile, setProfile] = useState(null),
    [savedAssessment, setSavedAssessment] = useState(null),
    [workspace, setWorkspace] = useState(null),
    [method, setMethod] = useState('otp'),
    [invalidEdit, setInvalidEdit] = useState(false),
    [busy, setBusy] = useState(false),
    // Set when another system administrator holds maintenance mode: offers to take it over.
    [takeOver, setTakeOver] = useState(null),
    // The languages available to respondents; all of them until the portal says otherwise.
    [available, setAvailable] = useState(null)
  // A cycle with a language list of its own offers its respondents that list instead.
  const offered = cycleLanguageIds(profile?.role === 'convenor' ? workspace?.cycle?.languages : null, available)
  const offeredKey = offered?.join(' ')
  const choices = offered ? languages.filter((l) => offered.includes(l.id)) : languages
  const pending = useRef(false)
  // The latest copy of the open form, after another save moved it on.
  async function latestForm() {
    const state = await api('state', {
      unit: workspace?.selectedUnit,
      cycleId: workspace?.cycle?.id,
      editionId: workspace?.selectedEditionId,
      level: workspace?.frameworkLevel,
    })
    return state.assessment && state.assessment.id === savedAssessment?.id ? state.assessment : null
  }
  const { view: a, enqueue, sendNow, pending: savingAnswers, problem: failure, retry, leaveOut, reloadPage } =
    useAnswerQueue(savedAssessment, workspace?.catalog, setSavedAssessment, latestForm)
  const submitted = a?.has_submitted ? {record:a, catalog:workspace.catalog} : workspace?.previousSubmission
  const dirty = savingAnswers || invalidEdit
  // Another page or panel opened: send the answer waiting on the form.
  useEffect(() => {
    sendNow()
  }, [page, modal])
  useEffect(() => {
    if (failure) setModal((current) => current === 'submit' ? '' : current)
  }, [failure])
  const t = (key) => copy(lang, key)
  function setLang(id) {
    setLocale(id)
    try {
      localStorage.setItem('samithi-language', id)
    } catch {}
  }
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  useEffect(() => {
    let live = true
    api('languages')
      .then((r) => live && Array.isArray(r.languages) && setAvailable(r.languages))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  // A language that is no longer available falls back to English, keeping the saved choice
  // for when it returns, as it does in another cycle that offers it.
  useEffect(() => {
    if (!offered) return
    if (!offered.includes(lang)) return setLocale('en')
    if (lang !== 'en') return
    const saved = initialLang()
    if (saved !== 'en' && offered.includes(saved)) setLocale(saved)
  }, [offeredKey, lang])
  useEffect(() => {
    if (!workspace) return
    try {
      sessionStorage.setItem('sdf-cycle-selection', JSON.stringify({
        unit: workspace.selectedUnit,
        cycleId: workspace.cycle?.id,
        editionId: workspace.selectedEditionId,
      }))
    } catch {}
  }, [workspace?.selectedUnit, workspace?.cycle?.id, workspace?.selectedEditionId, workspace?.profile.phone])
  const updateViewerScope = useCallback((accessMode, scope) => {
    setWorkspace(current => current?.profile.role === 'viewer' && current.accessMode === accessMode
      ? { ...current, jurisdictions: scope.jurisdictions, scopeLabel: scope.scopeLabel }
      : current)
  }, [])
  useEffect(() => {
    onMaintenance((maintenance) => setTakeOver(maintenance.takeOver ? maintenance : null))
    return () => onMaintenance(null)
  }, [])
  function enter(state) {
    setTakeOver(null)
    setProfile(state.profile)
    selectAccessMode(state.accessMode)
    setWorkspace(state)
    if (['viewer','access'].includes(state.profile.role)) { setPage(state.profile.role); return }
    if (state.profile.role !== 'convenor') {
      setPage(
        state.rights.some((right) => Object.hasOwn(adminPermissions, right))
          ? 'admin'
          : 'report',
      )
      return
    }
    const record = state.assessment
    setSavedAssessment(record)
    if (!record || (!state.cycle.writable && !record.has_submitted)) {
      setPage('cycleReview')
      return
    }
    setPage(
      record.has_submitted
        ? 'receipt'
        : !unitProfileConfirmed(record.confirmations, record.unit)
          ? 'details'
          : 'form',
    )
  }
  useEffect(() => {
    let live = true
    let selection = {}
    try {
      selection = JSON.parse(
        sessionStorage.getItem('sdf-cycle-selection') || '{}',
      )
    } catch {}
    api('state', selection)
      .catch((e) => {
        if ((selection?.cycleId || selection?.editionId) && [403, 404].includes(e.status))
          return api('state')
        throw e
      })
      .then((state) => {
        if (live) enter(state)
      })
      .catch((e) => {
        if (live && e.status !== 401) setError(e.message)
      })
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [page])
  async function run(work) {
    if (pending.current) return false
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await work()
      return true
    } catch (e) {
      setError(e.message || 'Unable to connect. Please try again.')
      if (e.status === 409) {
        try {
          enter(
            await api('state', {
              unit: workspace?.selectedUnit,
              cycleId: workspace?.cycle?.id,
              editionId: workspace?.selectedEditionId,
              level: workspace?.frameworkLevel,
            }),
          )
        } catch {}
      }
      if (e.status === 401 && profile) {
        setProfile(null)
        setPage('phone')
        setChallenge('')
      }
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  function go(next) {
    setCredential('')
    setError('')
    setPage(next)
  }
  const requestOtp = () =>
    run(async () => {
      const r = await api('requestOtp', { phone:phone.trim() })
      setChallenge(r.challenge)
      setMethod(r.method || (r.operator ? 'operator' : 'otp'))
      setCredential('')
      setPage('otp')
    })
  const passwordLogin = method === 'password'
  const operator = method === 'operator'
  const memberCode = method === 'memberCode'
  // An admin profile with a code a system administrator issued, for when SMS is down.
  const adminCode = method === 'adminCode'
  const verifyCredential = () =>
    run(async () => {
      const verified = passwordLogin
        ? await api('verifyPassword', {
            password: credential,
            challenge,
            includeWorkspace: true,
          })
        : await api('verifyOtp', { otp: credential, challenge, includeWorkspace: memberCode || method === 'saiOtp' })
      setCredential('')
      selectAccessMode(null)
      try {
        enter(verified.workspace || (await api('state')))
      } catch (e) {
        if (e.status === 403) {
          setChallenge('')
          setPage('phone')
        }
        throw e
      }
    })
  function submitAssessment() {
    return run(async () => {
      const r = await api('submit', {
        unit: a.unit.phone,
        cycleId: workspace.cycle?.id,
        revision: a.revision,
      })
      setSavedAssessment(r.assessment)
    })
  }
  const logout = () =>
    run(async () => {
      await api('logout')
      try {
        sessionStorage.removeItem('sdf-cycle-selection')
      } catch {}
      selectAccessMode(null)
      setTakeOver(null)
      setProfile(null)
      setSavedAssessment(null)
      setWorkspace(null)
      setPhone('')
      setCredential('')
      setChallenge('')
      setPage('welcome')
    })
  // Another system administrator holds maintenance mode: take it over, or switch it off.
  const changeMaintenance = (mode) =>
    run(async () => {
      await api('maintenance', { mode })
      setTakeOver(null)
      // Answers not yet saved stay on the page, and Retry save sends them.
      if (!dirty) enter(await api('state'))
    })
  const cycleApi = (action, data = {}) =>
    api(action, { cycleId: workspace.cycle?.id, editionId: workspace.selectedEditionId, level: workspace.frameworkLevel, ...data })
  function questionSaved(edit) {
    setWorkspace((current) => ({
      ...current,
      masterEditions: current.masterEditions?.map((v) =>
        v.id === current.selectedEditionId ? { ...v, revision: edit.revision } : v),
      frameworks: current.frameworks.map((f) => {
        if (f.id !== (current.masterId || masterFrameworkId)) return f
        const draft = f.draft || f.live
        return {
          ...f,
          draftRevision: edit.revision,
          draft: {
            ...draft,
            questions: draft.questions.map((q) =>
              q.id === edit.id ? edit.entry : q,
            ),
          },
        }
      }),
      indicatorCodes: [
        ...new Set([...(current.indicatorCodes || []), ...edit.codes]),
      ],
      ...(current.audit && { audit: [edit.audit, ...current.audit] }),
    }))
  }
  function cycleSaved({ id, cycles, auditEvent }) {
    const previous = workspace.cycle
    const selected = cycles.find((c) => c.id === previous?.id) || cycles[0]
    setWorkspace((current) => {
      if (current?.profile.phone !== workspace.profile.phone) return current
      const cycle = cycles.find((c) => c.id === current.cycle?.id) || selected
      const includeEvent = current.audit && auditEvent && cycle.id === id
      return {
        ...current,
        cycles,
        cycle,
        ...(includeEvent && { audit: [auditEvent, ...current.audit] }),
      }
    })
  }
  const switchCycle = (cycleId) =>
    run(async () => {
      const state = await api('state', {
        unit: workspace.selectedUnit,
        editionId: workspace.selectedEditionId,
        level: workspace.frameworkLevel,
        cycleId,
      })
      enter(state)
      if (modal === 'formOptions') setModal('')
    })
  const renderCycleSelector = (legacyOnly = false) => profile && workspace?.cycle && (
    <label className="sdf-unit-switch sdf-cycle-switch">
      {profile.role === 'convenor' ? 'Change cycle' : 'Assessment cycle'}
      <select
        disabled={dirty || busy}
        value={legacyOnly && workspace.cycle.captureId ? '' : workspace.cycle.id}
        onChange={(e) => switchCycle(e.target.value)}
      >
        {legacyOnly && workspace.cycle.captureId && <option value="" disabled>Select an earlier cycle</option>}
        {workspace.cycles.filter(c => !legacyOnly || (!c.captureId && c.status !== 'draft')).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      {(!legacyOnly || !workspace.cycle.captureId) && <small>
        {workspace.cycle.dateFrom} – {workspace.cycle.dateTo} ·{' '}
        {cycleStatusLabel(workspace.cycle.status)}
        {workspace.cycle.deactivated
          ? ' · Deactivated'
          : workspace.cycle.status === 'open' && !workspace.cycle.writable
            ? ' · Outside submission window'
            : ''}
      </small>}
    </label>
  )
  const cycleSelector = renderCycleSelector()
  const unitSelector = profile && workspace?.units?.length > 1 && (
    <label className="sdf-unit-switch">
      Authorised unit
      <select
        disabled={dirty || busy}
        value={workspace.selectedUnit}
        onChange={(e) =>
          run(async () => {
            const unit = e.target.value
            try {
              enter(await cycleApi('state', { unit }))
            } catch (err) {
              if (err.status !== 404) throw err
              enter(await api('state', { unit }))
            }
          })
        }
      >
        {workspace.units.map((u) => (
          <option key={u.phone} value={u.phone}>
            {u.samithi}
          </option>
        ))}
      </select>
    </label>
  )
  const title = page === 'viewer' ? 'Submissions' : page === 'access' ? 'Choose your role' : page === 'admin' ? 'Administration' : page === 'report' ? (workspace?.rights.includes('responses') ? 'Submissions' : 'Assessment cycles') : t('newTitle')
  const convenor = profile?.role === 'convenor'
  // The newest open cycle opens first. Say so when other cycles also accept answers.
  // No form and no cycle accepting submissions: the convenor is told no questionnaire is active.
  const idle = convenor && page === 'cycleReview' && nothingToFill(workspace, a)
  const otherOpenCycles = convenor && workspace?.cycle
    ? workspace.cycles.filter((c) => c.writable && c.id !== workspace.cycle.id)
    : []
  const isViewer = page === 'viewer' || page === 'report'
  const languageButton = <button type="button" className="secondary locale-switch"
    aria-label={t('choose')} onClick={() => setModal('languages')}>
    <Globe2 size={16} />{languages.find(l => l.id === lang)?.name}
  </button>
  const cardPage = ['welcome', 'phone', 'otp', 'details', 'receipt'].includes(
    page,
  )
  return (
    <>
      {!convenor && <Header
        {...{ lang, profile }}
        onLogout={() =>
          dirty
            ? setError('Save or discard your current edit before signing out.')
            : logout()
        }
      />}
      <main className={convenor ? 'convenor-workspace' : page === 'admin' ? 'admin-page' : undefined}>
        {convenor ? (
          <div className="convenor-heading">
            <div>
              <h1>{title}</h1>
              <IdentitySummary profile={profile} workspace={workspace} />
              {!idle && <CyclePeriod cycle={workspace.cycle} lang={lang} showName />}
              {otherOpenCycles.length > 0 && (
                <div className="notice sdf-other-cycles" role="status">
                  <p>
                    <strong>
                      {otherOpenCycles.length === 1
                        ? 'Another assessment cycle is also open for your unit.'
                        : otherOpenCycles.length + ' other assessment cycles are also open for your unit.'}
                    </strong>{' '}
                    {workspace.cycle.writable
                      ? 'You are answering for ' + workspace.cycle.name + '. Check that this is the cycle you want to submit.'
                      : 'You are viewing ' + workspace.cycle.name + '.'}
                  </p>
                  <div className="sdf-other-cycle-actions">
                    {otherOpenCycles.map((c) => (
                      <button key={c.id} type="button" className="secondary" disabled={dirty || busy} onClick={() => switchCycle(c.id)}>
                        Switch to {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <button className="secondary convenor-options" aria-label="Form options" title="Form options"
              aria-haspopup="dialog" onClick={() => setModal('formOptions')}>
              <Ellipsis size={22} />
            </button>
          </div>
        ) : <div className="page-heading">
          <div>
            {page === 'admin' && <div className="eyebrow"><span />Organisational Diagnostic Framework</div>}
            <h1>{title}</h1>
            {isViewer ? <PortalIdentity profile={profile} workspace={workspace} /> : <p>
              {page === 'welcome'
                ? 'Reflect on how your Samithi or Bhajan Mandali serves Bhagawan’s vision of self-realisation through self-transformation.'
                : profile
                  ? [profile.name, profile.samithi].filter(Boolean).join(' · ')
                  : t('greeting')}
            </p>}
          </div>
          {profile && languageButton}
        </div>}
        {!convenor && !['admin','viewer'].includes(page) && !(page==='report' && workspace?.rights.includes('responses')) && cycleSelector}
        {!convenor && unitSelector}
        {failure && (
          <div className="error sdf-save-error" role="alert">
            <p>{failure.message}</p>
            {failure.kind === 'signin'
              ? <button className="secondary" onClick={reloadPage}>Sign in again</button>
              : <button className="secondary" onClick={retry}>{failure.kind === 'offline' ? 'Try now' : 'Try again'}</button>}
            {failure.kind === 'refused' &&
              <button className="text-button" onClick={leaveOut}>Leave this answer out</button>}
            {failure.kind === 'blocked' &&
              <button className="text-button" onClick={reloadPage}>Reload the page</button>}
          </div>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
            <button aria-label="Dismiss message" onClick={() => setError('')}>
              ×
            </button>
          </div>
        )}
        {takeOver && (
          <div className="notice sdf-maintenance" role="status">
            <p>
              {takeOver.by} switched on maintenance mode, so only they can use the portal. As a system administrator,
              you can take it over, or switch it off for everyone.
            </p>
            <div className="sdf-maintenance-actions">
              <button type="button" className="secondary" disabled={busy} onClick={() => changeMaintenance('takeOver')}>
                Take over maintenance mode
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => changeMaintenance('off')}>
                Switch off maintenance mode
              </button>
            </div>
          </div>
        )}
        {!takeOver && workspace?.maintenance?.mine && (
          <div className="notice sdf-maintenance" role="status">
            <p>Maintenance mode is on. Only you can use the portal until you switch it off under Settings.</p>
          </div>
        )}
        {cardPage && (
          <div className={['phone','otp'].includes(page) ? 'signin-layout' : 'welcome-grid'}>
            {page === 'welcome' && <Greeting lang={lang} />}
            {page === 'welcome' && (
              <LanguageChooser
                {...{ lang, setLang }}
                onContinue={() => go('phone')}
                onAll={() => setModal('languages')}
                choices={choices}
              />
            )}
            {(page === 'phone' || page === 'otp') && (
              <form
                className="card form-card auth"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!busy)
                    (page === 'phone' ? requestOtp : verifyCredential)()
                }}
              >
                <div className="signin-tools">
                  <button type="button" className="back" onClick={() => go(page === 'otp' ? 'phone' : 'welcome')}>
                    <ChevronLeft size={15} />{t('back')}
                  </button>
                  {languageButton}
                </div>
                <FlowTitle
                  icon={page === 'phone' ? Smartphone : KeyRound}
                  title={
                    page === 'phone'
                      ? t('login')
                      : passwordLogin
                        ? 'Admin sign-in'
                        : memberCode ? 'Member sign-in code' : adminCode ? 'Admin sign-in code' : t('otp')
                  }
                  description={
                    page === 'phone'
                      ? 'Enter your 6-digit Sai Connect ID or registered mobile number.'
                      : passwordLogin
                        ? 'Enter your admin password.'
                        : operator
                          ? 'Enter the access code supplied by your portal operator.'
                          : memberCode ? 'Enter the six-digit sign-in code shared privately by your portal administrator.'
                          : adminCode ? 'Enter the six-digit sign-in code a system administrator shared with you privately. It is valid for 10 minutes.'
                          : method === 'saiOtp' ? 'Enter the six-digit code sent by SMS to your registered mobile. It is valid for 5 minutes.' : 'Enter the demo code below.'
                  }
                />
                {page === 'phone' ? (
                  <>
                    <label className="input-label" htmlFor="phone">
                      Sai Connect ID or mobile number
                    </label>
                    <div className="phone-input">

                      <input
                        id="phone"
                        autoComplete="username"
                        type="text"
                        inputMode="tel"
                        required
                        maxLength={18}
                        value={phone}
                        placeholder="Sai Connect ID or 10-digit mobile number"
                        onChange={(e) => {
                          setPhone(e.target.value)
                          setError('')
                        }}
                      />
                    </div>
                  </>
                ) : passwordLogin ? (
                  <>
                    <p className="phone-hint">{phone}</p>
                    <label className="input-label" htmlFor="admin-password">
                      Admin password
                    </label>
                    <input
                      id="admin-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      className="otp"
                      value={credential}
                      onChange={(e) => setCredential(e.target.value)}
                    />
                  </>
                ) : (
                  <>
                    <p className="phone-hint">{phone}</p>
                    <label className="input-label" htmlFor="otp">
                      {memberCode || adminCode ? 'Sign-in code' : t('otp')}
                    </label>
                    <input
                      id="otp"
                      className="otp"
                      inputMode={operator ? 'text' : 'numeric'}
                      autoComplete="one-time-code"
                      required
                      pattern={operator ? '[0-9a-f]{16}' : '[0-9]{6}'}
                      maxLength={operator ? 16 : 6}
                      placeholder={operator ? 'Operator code' : '000000'}
                      value={credential}
                      onChange={(e) =>
                        setCredential(
                          operator
                            ? e.target.value.trim().toLowerCase()
                            : e.target.value.replace(/\D/g, ''),
                        )
                      }
                    />
                    {!operator && !memberCode && !adminCode && method !== 'saiOtp' && (
                      <p className="fine">Demo OTP <b>123456</b> · Valid for 5 minutes</p>
                    )}
                  </>
                )}
                <button
                  className="primary wide"
                  disabled={
                    busy ||
                    (page === 'phone'
                      ? !memberIdentifier(phone)
                      : passwordLogin
                        ? credential.length === 0
                        : credential.length !== (operator ? 16 : 6))
                  }
                >
                  {busy
                    ? page === 'phone'
                      ? 'Checking account…'
                      : 'Signing in…'
                    : page === 'phone'
                      ? t('continue')
                      : passwordLogin
                        ? 'Sign in'
                        : t('verify')}
                </button>
                {page === 'otp' && !passwordLogin && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={requestOtp}
                  >
                    Request a fresh code
                  </button>
                )}
              </form>
            )}
            {page === 'details' && (
              <Verification
                {...{ profile, a, busy, t }}
                saving={savingAnswers || Boolean(failure)}
                onSave={(field, value) => enqueue('confirm', field, value)}
                onContinue={() => unitProfileConfirmed(savedAssessment.confirmations, savedAssessment.unit) && go('form')}
              />
            )}
            {page === 'receipt' && <Receipt {...{ a, t, lang }} cycleName={workspace.cycle.name} cycleSelector={workspace.cycles.length > 1 && cycleSelector} onView={() => setModal('submittedResponses')} />}
          </div>
        )}
        {workspace?.accessModes?.length>1 && <label className="sdf-unit-switch">Role and jurisdiction
          <select value={workspace.accessMode || ''} disabled={busy||dirty} onChange={e=>run(async()=>{
            const mode=e.target.value
            enter(await api('state',{accessMode:mode}))
          })}><option value="" disabled>Choose a role</option>{workspace.accessModes.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
        {(page==='viewer' || (page==='report' && workspace?.rights.includes('responses'))) && <SubmissionHistory key={workspace.accessMode} state={workspace} lang={lang} onViewerScope={updateViewerScope}/>}
        {idle && (
          <NoCycle unit={profile?.samithi} busy={busy} lang={lang}
            onCheck={() => run(async () => enter(await api('state', { unit: workspace.selectedUnit })))} />
        )}
        {page === 'cycleReview' && !idle && (a || workspace.cycle) && (
          <section className="sdf-flow">
            <h2>{a ? 'Saved responses' : workspace.cycle ? 'No form started' : 'No participating cycles are active'}</h2>
            <p>{workspace.cycle?.deactivated ? 'This cycle has been deactivated. Submissions are not accepted.' : workspace.cycle ? 'This cycle is outside its data-entry window.' : 'There is no open cycle for your unit right now.'}</p>
            {a && (
              <ResponseList
                catalog={workspace.catalog}
                record={a}
                lang={lang}
              />
            )}
          </section>
        )}
        {page === 'form' && a && (
          <QuestionLanguage locale={lang} release={workspace.catalog.translationReleaseId}>
            <Assessment
              key={[workspace.accessMode,a.id].join('/')}
              onInvalidEdit={setInvalidEdit}
              catalog={workspace.catalog}
              {...{ a, lang, t, busy }}
              onProfile={() => go('details')}
              enqueue={enqueue}
              onMove={sendNow}
              saveFailed={!!failure}
              onSubmit={() => setModal('submit')}
              earlier={workspace.previousCycle}
              rememberGuidelines
            />
          </QuestionLanguage>
        )}
        {page === 'admin' && (
          <FrameworkAdmin
            state={workspace}
            api={cycleApi}
            cycleSelector={cycleSelector}
            legacyCycleSelector={renderCycleSelector(true)}
            onCycleSaved={cycleSaved}
            onQuestionSaved={questionSaved}
            onMaintenance={(maintenance) => setWorkspace((current) => current && { ...current, maintenance })}
            refresh={async (editionId = workspace.selectedEditionId, level = workspace.frameworkLevel) =>
              setWorkspace(await cycleApi('state', { editionId, level }))}
          />
        )}
        {cardPage && !convenor && (
          <Journey step={page === 'welcome' ? 0 : 1} />
        )}
      </main>
      <Footer />
      {modal === 'submittedResponses' && convenor && submitted && (
        <SidePanel dismissOnBackdrop title={t('submittedResponses')} onClose={() => setModal('')}>
          <div className="fa-dialog-body">
            <p>{submitted.record.unit.samithi} · {workspace.cycle.name}</p>
            <CyclePeriod cycle={workspace.cycle} lang={lang} />
            <ResponseList catalog={submitted.catalog} record={submitted.record} lang={lang}/>
          </div>
        </SidePanel>
      )}
      {modal === 'previousCycle' && convenor && workspace.previousCycle && (
        <SidePanel dismissOnBackdrop title={t('previousAnswers')} onClose={() => setModal('')}>
          <div className="fa-dialog-body">
            <p>{workspace.previousCycle.record.unit?.samithi} · {workspace.previousCycle.cycleName}</p>
            <small>Read-only, for reference. These answers are not copied into this cycle.</small>
            <ResponseList catalog={workspace.previousCycle.catalog} record={workspace.previousCycle.record} lang={lang}/>
          </div>
        </SidePanel>
      )}
      {modal === 'formOptions' && convenor && (
        <SidePanel dismissOnBackdrop title="Form options" onClose={() => setModal('')}>
          <div className="fa-dialog-body convenor-options-list">
            <section className="convenor-identity" aria-label="Signed-in details">
              <h3>Signed-in details</h3>
              <PortalIdentity profile={profile} workspace={workspace} />
            </section>
            {workspace.cycles.length > 1 ? cycleSelector : <p>{workspace.cycle?.name}</p>}
            {unitSelector}
            {!a?.has_submitted && workspace.previousSubmission && (
              <button className="secondary" onClick={() => setModal('submittedResponses')}>View last submitted responses</button>
            )}
            {workspace.previousCycle && (
              <button className="secondary" onClick={() => setModal('previousCycle')}>View answers from {workspace.previousCycle.cycleName}</button>
            )}
            {a?.source?.status === 'unlinked' && (
              <small>Ask your administrator to link this unit to its Sai Connect Samithi ID to load its data.</small>
            )}
            <button className="secondary" onClick={() => setModal('languages')}>
              <Globe2 size={16} /> {t('choose')} · {languages.find((l) => l.id === lang)?.name}
            </button>
            <button className="text-button" disabled={dirty || busy} onClick={async () => {
              if (await logout()) setModal('')
            }}>{t('logout')}</button>
          </div>
        </SidePanel>
      )}
      {modal === 'languages' && (
        <SidePanel dismissOnBackdrop title={t('choose')} onClose={() => setModal('')}>
          <div className="fa-dialog-body all-languages">
            {choices.map((l) => (
              <button
                key={l.id}
                className={'language ' + (l.id === lang ? 'selected' : '')}
                onClick={() => {
                  setLang(l.id)
                  setModal('')
                }}
              >
                <span>
                  <strong lang={l.id}>{l.name}</strong>
                  <small>{l.english}</small>
                </span>
                {l.id === lang && <Check size={15} />}
              </button>
            ))}
          </div>
        </SidePanel>
      )}
      {modal === 'submit' && (
        <SidePanel
          dismissOnBackdrop
          title={t('submit')}
          onClose={() => {
            if (!busy) setModal('')
          }}
        >
          <div className="fa-dialog-body">
            <CyclePeriod cycle={workspace.cycle} lang={lang} />
            <ReviewCounts summary={assessmentSummary(workspace.catalog, a)} />
            <p>
              Submitting will save this version of your responses for authorised
              office bearers. You can sign in again to view your submitted responses.
            </p>
          </div>
          <div className="fa-dialog-foot">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setModal('')}
            >
              {t('back')}
            </button>
            <button
              className="primary"
              disabled={busy || dirty || !!failure}
              onClick={async () => {
                const ok = await submitAssessment()
                setModal('')
                if (ok) go('receipt')
              }}
            >
              {t('submit')}
            </button>
          </div>
        </SidePanel>
      )}
    </>
  )
}
