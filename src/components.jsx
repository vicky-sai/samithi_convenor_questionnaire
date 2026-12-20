import React, { useId, useLayoutEffect, useRef } from 'react'
import {
  BellRing,
  CalendarClock,
  Check,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Flower2,
  Globe2,
  Languages,
  MapPin,
  NotebookPen,
  RefreshCw,
  ScanSearch,
  Smartphone,
  Sprout,
  UserRound,
  X,
} from 'lucide-react'
import { languages } from './data/catalog.js'
import { categoryName } from './data/tracker-category.js'
import { scopeNames } from './data/sai-access.js'
import { unitProfileConfirmed, unitProfileFields } from './framework.js'
import { levelOf } from './data/admin-levels.js'
import { copy } from './copy.js'

export function Header({ lang, profile, onLogout }) {
  return (
    <header>
      <div className="masthead">
        <div className="brand">
          <img
            src="/media/SSSSO%20Logo%20Latest%20Small.png"
            alt="Sri Sathya Sai Seva Organisations emblem"
          />
          <div>
            <strong>Sri Sathya Sai</strong>
            <span>Seva Organisations, India</span>
          </div>
        </div>
        <nav aria-label="Portal controls">
          {profile && (
            <button className="utility signout" onClick={onLogout}>
              {copy(lang, 'logout')}
            </button>
          )}
        </nav>
      </div>
    </header>
  )
}
// What the diagnostic is for, beside the language choice on the landing page.
const purposes = [
  [NotebookPen, 'Reflect', 'Answer questions about your unit’s members, activities and service.'],
  [ScanSearch, 'Understand', 'See its strengths and the areas to develop, pillar by pillar.'],
  [Sprout, 'Grow', 'Plan the next steps that strengthen your Samithi’s service.'],
]
// An illustrative profile across six pillars, drawn on three rings. It shows no real data.
const ring = (r) => [0, 1, 2, 3, 4, 5].map((k) => {
  const angle = (Math.PI / 3) * k - Math.PI / 2
  return [120 + r * Math.cos(angle), 120 + r * Math.sin(angle)]
})
const shape = (radii) => radii.map((r, k) => ring(r)[k])
const points = (list) => list.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ')
const current = shape([88, 62, 78, 54, 92, 70])
function DiagnosticWheel() {
  return (
    <svg className="intro-wheel" viewBox="0 0 240 240" aria-hidden="true" focusable="false">
      {[100, 70, 40].map((r) => <polygon key={r} className="wheel-ring" points={points(ring(r))} />)}
      {ring(100).map(([x, y], k) => <line key={k} className="wheel-spoke" x1="120" y1="120" x2={x} y2={y} />)}
      <polygon className="wheel-earlier" points={points(shape([60, 50, 58, 40, 66, 52]))} />
      <polygon className="wheel-now" points={points(current)} />
      {current.map(([x, y], k) => <circle key={k} className="wheel-dot" cx={x} cy={y} r="4.5" />)}
    </svg>
  )
}
export function Greeting({ lang }) {
  return (
    <article className="diagnostic-intro" aria-labelledby="diagnostic-intro-title">
      <div className="intro-copy">
        <p className={'intro-greeting' + (lang === 'en' ? '' : ' translated')} lang={lang}>
          {copy(lang, 'thanks')}
        </p>
        <h2 id="diagnostic-intro-title">See where your Samithi stands, and how it can grow.</h2>
        <p className="intro-lead">
          A guided self-review for Samithis and Bhajan Mandalis. Your responses build a clear
          picture of your unit across the developmental pillars.
        </p>
        <ul className="intro-purposes">
          {purposes.map(([Icon, title, text]) => (
            <li key={title}>
              <span className="intro-icon"><Icon size={18} /></span>
              <span>
                <strong>{title}</strong>
                <small>{text}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <DiagnosticWheel />
    </article>
  )
}
// `choices` are the languages available to respondents.
export function LanguageChooser({ lang, setLang, onContinue, onAll, choices = languages }) {
  const popular = ['en', 'hi', 'ta', 'te', 'kn', 'ml'].filter((id) => choices.some((l) => l.id === id))
  const shown = popular.includes(lang)
    ? popular
    : [...popular.slice(0, 5), lang]
  return (
    <section className="language-card card">
      <div className="iconBox">
        <Languages size={23} />
      </div>
      <h2>{copy(lang, 'choose')}</h2>
      <p className="subtext">{copy(lang, 'langHelp')}</p>
      <div
        className="language-grid"
        role="group"
        aria-label="Preferred language"
      >
        {shown.map((id) => {
          const item = languages.find((l) => l.id === id)
          return (
            <button
              lang={id}
              key={id}
              className={'language ' + (lang === id ? 'selected' : '')}
              aria-pressed={lang === id}
              onClick={() => setLang(id)}
            >
              <span>
                <strong>{item.name}</strong>
                <small>{id === 'en' ? 'Default' : item.english}</small>
              </span>
              {lang === id && (
                <span className="checkDot">
                  <Check size={11} strokeWidth={3} />
                </span>
              )}
            </button>
          )
        })}
      </div>
      <button className="more-langs" onClick={onAll}>
        <Globe2 size={15} />
        {copy(lang, 'more')} ({choices.length})<ChevronDown size={14} />
      </button>
      <button className="primary wide" onClick={onContinue}>
        {copy(lang, 'start')}
      </button>
    </section>
  )
}
const journey = [
  [Languages, 'Choose language', 'Make yourself at home'],
  [Smartphone, 'Verify identity', 'Sign in with your OTP'],
  [NotebookPen, 'Share responses', 'Reflect at your own pace'],
  [CircleCheck, 'Submit', 'Complete your form'],
]
export function Journey({ step = 0 }) {
  return (
    <section className="journey">
      <h2>Your journey through the framework</h2>
      <ol>
        {journey.map(([Icon, title, desc], i) => (
          <li key={title} className={i <= step ? 'current' : ''}>
            <span className="journey-icon">
              {i < step ? <Check size={19} /> : <Icon size={20} />}
            </span>
            <div>
              <strong>{title}</strong>
              <small>{desc}</small>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
export function Footer() {
  return (
    <footer>
      <span>
        <Flower2 size={17} /> Sri Sathya Sai Seva Organisations, India
      </span>
      <span>Organisational Diagnostic Framework</span>
    </footer>
  )
}
export function AlertDialog({ title, onClose, children, describedBy, initialFocus }) {
  const dialog = useRef()
  const titleId = useId()
  useLayoutEffect(() => {
    const d = dialog.current
    d.showModal()
    initialFocus?.current?.focus()
    return () => d.close()
  }, [initialFocus])
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal-inner">
        <div className="modal-top">
          <h2 id={titleId}>{title}</h2>
          <button
            autoFocus
            className="icon-button"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function FlowTitle({ icon: Icon = ClipboardList, title, description }) {
  return (
    <>
      <div className="iconBox">
        <Icon size={22} />
      </div>
      <h2>{title}</h2>
      {description && <p className="subtext">{description}</p>}
    </>
  )
}
export function PortalIdentity({ profile, workspace }) {
  const convenor = profile.role === 'convenor'
  const level = profile.role === 'dp' ? 'district' : profile.role
  const localRole = {district: 'District President', state: 'State viewer', national: 'National viewer'}
  const jurisdictions = workspace.jurisdictions || (localRole[level] ? [{
    level, locale: level === 'national' ? profile.samithi : profile[level], designations: [localRole[level]],
  }] : [])
  const detail = (label, value) => value && <div><dt>{label}</dt><dd>{value}</dd></div>
  return <dl className="portal-identity">
    {detail('Signed in as', profile.signedInName || profile.name)}
    {convenor ? <>
      {detail('Designation', workspace.designation || 'Convenor')}
      {detail(categoryName(profile.category) || 'Unit', profile.samithi)}
      {workspace.localeName !== profile.samithi && detail('Assigned locale', workspace.localeName)}
      {detail('District', profile.district)}
      {detail('State', profile.state)}
    </> : jurisdictions.map(jurisdiction => <React.Fragment key={[jurisdiction.level, jurisdiction.scope || jurisdiction.locale].join('/')}>
      {detail('Designation', jurisdiction.designations.join(' · '))}
      {detail(scopeNames[jurisdiction.level] + ' jurisdiction', jurisdiction.scope || jurisdiction.locale)}
      {jurisdiction.scope && jurisdiction.locale !== jurisdiction.scope && detail('Assigned locale', jurisdiction.locale)}
    </React.Fragment>)}
  </dl>
}

// The convenor heading keeps one line: who is signed in, as what, for which unit.
// The full details are under Form options.
// Shown to a convenor with no form started while no cycle of theirs accepts submissions:
// none is open, or each is deactivated, closed or outside its window.
const nextSteps = [
  [BellRing, 'You are notified', 'Your State or District office bearers let you know when the questionnaire is open.'],
  [NotebookPen, 'Share your responses', 'Answer at your own pace. Your progress is saved as you go.'],
  [CircleCheck, 'Submit', 'Review your answers and submit before the cycle closes.'],
]
export function NoCycle({ unit, busy, onCheck }) {
  return (
    <section className="no-cycle" aria-labelledby="no-cycle-title">
      <div className="no-cycle-badge" aria-hidden="true"><CalendarClock size={30} /></div>
      <h2 id="no-cycle-title">No active questionnaire</h2>
      <p className="no-cycle-lead">
        No questionnaire is available for self-appraisal for {unit || 'your unit'} right now.
        Please log in again once you have been notified by your State or District office bearers.
      </p>
      <ol className="no-cycle-steps" aria-label="What happens next">
        {nextSteps.map(([Icon, title, text]) => (
          <li key={title}>
            <span aria-hidden="true"><Icon size={18} /></span>
            <div>
              <strong>{title}</strong>
              <small>{text}</small>
            </div>
          </li>
        ))}
      </ol>
      <div className="no-cycle-actions">
        <button type="button" className="primary" disabled={busy} onClick={onCheck}>
          <RefreshCw size={16} aria-hidden="true" /> Check again
        </button>
        <p>Expected a questionnaire to be open? Please contact your District or State office bearers.</p>
      </div>
    </section>
  )
}
export function IdentitySummary({ profile, workspace }) {
  const text = [profile.signedInName || profile.name, workspace.designation || 'Convenor', profile.samithi]
    .filter(Boolean).join(' · ')
  return <p className="identity-summary" title={text}>
    <UserRound size={15} aria-hidden="true" /><span>{text}</span>
  </p>
}

export function Verification({ profile, a, onSave, busy, saving, t, onContinue }) {
  const ownBody = levelOf(profile.category) !== 'unit'
  return (
    <div className="card form-card">
      <FlowTitle
        icon={MapPin}
        title={t('details')}
        description={t('detailsHelp')}
      />
      <div className="verify-list">
        {/* A district, state or national body shows only the details it has, named by its level. */}
        {unitProfileFields.filter((f) => profile[f] || !ownBody).map((f) => (
          <div key={f}>
            <div>
              <small>{f === 'samithi' && profile.category === 'bhajan-mandali' ? 'Bhajan Mandali' : f === 'samithi' && ownBody ? categoryName(profile.category) : t(f)}</small>
              <strong>{profile[f]}</strong>
            </div>
            <div className="binary">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  disabled={busy}
                  className={a.confirmations[f] === v ? 'selected' : ''}
                  aria-pressed={a.confirmations[f] === v}
                  onClick={() => onSave(f, v)}
                >
                  {t(v ? 'yes' : 'no')}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {Object.values(a.confirmations).includes(false) && (
        <p className="notice" role="status">{t('corrections')}</p>
      )}
      <button
        disabled={busy || saving || !unitProfileConfirmed(a.confirmations, a.unit)}
        className="primary wide"
        onClick={onContinue}
      >
        {t('continue')}
      </button>
    </div>
  )
}
export function Receipt({ a, t, lang, cycleName, cycleSelector, onView }) {
  return (
    <div className="card form-card receipt">
      <span className="receipt-icon">
        <Sprout size={38} />
      </span>
      <h2>{t('thanks')}!</h2>
      <h3>{t('complete')} · {cycleName}</h3>
      <p>Thank you for taking the time to complete this reflection. Your responses will help you strengthen your {categoryName(a.unit.category) || 'unit'}. The outcome will be shared with you directly or through your District President.</p>
      <p>May Swami guide your {categoryName(a.unit.category) || 'unit'} in putting His message into practice. Through service and self-transformation, may each of us realise our own innate divinity.</p>
      <p className="fine">
        <CircleCheck size={16} />
        {new Date(a.submitted_at).toLocaleDateString(lang, {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}
      </p>
      <div className="receipt-actions">
        {cycleSelector}
        <p>{cycleSelector
          ? 'Choose an assessment cycle to revisit an earlier form. For a submitted cycle, open the responses below.'
          : 'You can return here to read the answers you submitted for this cycle.'}</p>
        <button className="secondary" onClick={onView}>View submitted responses</button>
      </div>
    </div>
  )
}
