import React, { useId, useLayoutEffect, useRef } from 'react'
import {
  BookOpen,
  Check,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Flower2,
  Globe2,
  Languages,
  MapPin,
  NotebookPen,
  ShieldCheck,
  Smartphone,
  Sprout,
  X,
} from 'lucide-react'
import { languages } from './data/catalog.js'
import { copy } from './copy.js'

export function Header({ onGuide, lang, profile, onLogout }) {
  return (
    <header>
      <div className="masthead">
        <div className="brand">
          <img
            src="/media/centenary.png"
            alt="Sri Sathya Sai birth centenary emblem"
          />
          <div>
            <strong>Sri Sathya Sai</strong>
            <span>Seva Organisations, India</span>
          </div>
        </div>
        <nav aria-label="Portal controls">
          {onGuide && <button className="utility" aria-label="Demo guide" onClick={onGuide}>
            <BookOpen size={17} />
            <span>Demo guide</span>
          </button>}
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
export function Greeting({ lang }) {
  return (
    <article
      className="postcard"
      aria-label="Centenary greeting from Prasanthi Nilayam"
    >
      <div className="paper-border" aria-hidden="true" />
      <div className="post-inner">
        <div className="post-origin">
          <span className="origin-star">✧</span> Prasanthi Nilayam
        </div>
        <div className="post-text">
          <h2 className={lang === 'en' ? undefined : 'translated'}>{copy(lang, 'thanks')}</h2>
          <span className="gilt-line">
            <i />✦<i />
          </span>
          <blockquote>“Love All, Serve All.”</blockquote>
          <div className="signature">Sri Sathya Sai Baba</div>
        </div>
        <figure className="photo">
          <img
            src="/media/swami-blessing.webp"
            alt="Bhagawan Sri Sathya Sai Baba raising his right hand in blessing"
          />
          <figcaption>Bhagawan Sri Sathya Sai Baba</figcaption>
        </figure>
        <div className="postmark" aria-hidden="true">
          <span>PRASANTHI</span>
          <strong>100</strong>
          <span>NILAYAM</span>
        </div>
        <div className="post-foot">
          <span className="post-line" /> <Flower2 size={15} />{' '}
          <span>Centenary Greetings</span>
          <span className="post-line" />
        </div>
      </div>
      <div className="airmail" aria-hidden="true" />
    </article>
  )
}
export function LanguageChooser({ lang, setLang, onContinue, onAll }) {
  const popular = ['en', 'hi', 'ta', 'te', 'kn', 'ml']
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
        {copy(lang, 'more')} ({languages.length})<ChevronDown size={14} />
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
      <span>Samithi Development Framework</span>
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
export const demoAccounts = [
  ['9000000100', 'Unregistered', 'See the eligibility message'],
  ['9000000101', 'New convenor', 'Start with an empty form'],
  ['9000000102', 'In progress', 'Resume a half-filled form'],
  ['9000000103', 'Submitted', 'View a submission receipt'],
  ['9000000104', 'District President', 'View assessment cycles'],
  ['9000000105', 'State office', 'View assessment cycles'],
  ['9000000106', 'National office', 'View assessment cycles'],
  ['9000000110', 'Bhajan Mandali', 'Open the Mandali framework'],
]
export function Guide({ onPick, canPick }) {
  return (
    <>
      <p className="muted">
        Use a sample number to explore the portal. The static OTP is{' '}
        <b>123456</b>. SMS delivery is simulated.
      </p>
      <h3>Review Sai Connect access</h3>
      <div className="demo-list">
        {[
          ['DEMO106', 'National officer', 'Compare submissions across states and cycles'],
          ['DEMO105', 'State IT incharge', 'West Bengal districts and units'],
          ['DEMO104', 'District president', 'Kolkata Samithi and Bhajan Mandali'],
          ['DEMO102', 'District coordinator and convenor', 'Bengaluru Urban submissions or the Malleswaram questionnaire'],
          ['DEMO103', 'Shibpur convenor', 'Resume the second review questionnaire'],
        ].map(([id, title, scope]) => <div key={id}>
          <div><strong>{title}</strong><small>{scope}</small></div>
          {canPick ? <button onClick={() => onPick(id)}>{id}</button> : <code>{id}</code>}
        </div>)}
      </div>
      <h3>Other demo accounts</h3>
      <div className="demo-list">
        {demoAccounts.map(([phone, title, desc]) => (
          <div key={phone}>
            <div>
              <strong>{title}</strong>
              <small>{desc}</small>
            </div>
            {canPick ? (
              <button onClick={() => onPick(phone)}>{phone}</button>
            ) : (
              <code>{phone}</code>
            )}
          </div>
        ))}
      </div>
      <p className="fine">
        <ShieldCheck size={15} /> Demo accounts are shared. Saved answers
        reflect the latest session.
      </p>
    </>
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
export function Verification({ profile, a, onSave, busy, t, onContinue }) {
  return (
    <div className="card form-card">
      <FlowTitle
        icon={MapPin}
        title={t('details')}
        description={t('detailsHelp')}
      />
      <div className="verify-list">
        {['state', 'district', 'samithi'].map((f) => (
          <div key={f}>
            <div>
              <small>{t(f)}</small>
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
        <p className="notice">{t('corrections')}</p>
      )}
      <button
        disabled={busy || Object.keys(a.confirmations).length < 3}
        className="primary wide"
        onClick={onContinue}
      >
        {t('continue')}
      </button>
    </div>
  )
}
export function Receipt({ a, t, returned, onView }) {
  return (
    <div className="card form-card receipt">
      <span className="receipt-icon">
        <Sprout size={38} />
      </span>
      <h2>{t('thanks')}!</h2>
      <h3>{t('complete')}</h3>
      <p>
        {returned
          ? t('already')
          : 'Your responses have been saved for your District President.'}
      </p>
      <p className="fine">
        <CircleCheck size={16} />
        {new Date(a.submitted_at).toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}
      </p>
      <button className="secondary" onClick={onView}>View submitted responses</button>
    </div>
  )
}
