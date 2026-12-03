import React, { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  ChevronLeft,
  Globe2,
  KeyRound,
  Smartphone,
} from 'lucide-react'
import { languages } from './data/catalog.js'
import { copy } from './copy.js'
import { Assessment, Report } from './Assessment.jsx'
import {
  FlowTitle,
  Footer,
  Greeting,
  Guide,
  Header,
  Journey,
  LanguageChooser,
  Modal,
  Receipt,
  Verification,
} from './components.jsx'
import { startSound } from './sound.js'

async function api(action, data = {}) {
  const result = await fetch('/api/portal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...data }),
  })
  const body = await result.json()
  if (!result.ok)
    throw Object.assign(
      Error(body.error || 'The request failed. Please retry.'),
      { status: result.status },
    )
  return body
}
function initialLang() {
  try {
    const saved = localStorage.getItem('samithi-language')
    return languages.some((l) => l.id === saved) ? saved : 'en'
  } catch {
    return 'en'
  }
}
export default function App() {
  const [lang, setLocale] = useState(initialLang),
    [page, setPage] = useState('welcome'),
    [modal, setModal] = useState('')
  const [phone, setPhone] = useState(''),
    [otp, setOtp] = useState(''),
    [challenge, setChallenge] = useState(''),
    [error, setError] = useState('')
  const [profile, setProfile] = useState(null),
    [a, setA] = useState(null),
    [report, setReport] = useState([]),
    [busy, setBusy] = useState(false)
  const [returned, setReturned] = useState(false),
    [sound, setSound] = useState(false)
  const playing = useRef(),
    soundChanging = useRef(false),
    pending = useRef(false)
  const t = (key) => copy(lang, key)
  function setLang(id) {
    setLocale(id)
    try {
      localStorage.setItem('samithi-language', id)
    } catch {}
  }
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = ['ur', 'sd', 'ks'].includes(lang)
      ? 'rtl'
      : 'ltr'
  }, [lang])
  function enter(state) {
    setProfile(state.profile)
    if (state.profile.role === 'dp') {
      setReport(state.report)
      setPage('report')
      return
    }
    const record = state.assessment
    setA(record)
    setReturned(record.has_submitted)
    setPage(
      record.has_submitted
        ? 'receipt'
        : Object.keys(record.confirmations).length < 3
          ? 'details'
          : 'form',
    )
  }
  useEffect(() => {
    let live = true
    api('state')
      .then((state) => {
        if (live) enter(state)
      })
      .catch((e) => {
        if (live && e.status !== 401) setError(e.message)
      })
    return () => {
      live = false
      playing.current?.()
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
          enter(await api('state'))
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
  async function toggleSound() {
    if (soundChanging.current) return
    if (playing.current) {
      playing.current()
      playing.current = null
      setSound(false)
      return
    }
    soundChanging.current = true
    try {
      playing.current = await startSound()
      setSound(true)
    } catch (e) {
      setError(e.message)
    } finally {
      soundChanging.current = false
    }
  }
  function go(next) {
    setError('')
    setPage(next)
  }
  const requestOtp = () =>
    run(async () => {
      const r = await api('requestOtp', { phone })
      setChallenge(r.challenge)
      setOtp('')
      setPage('otp')
    })
  const verifyOtp = () =>
    run(async () => {
      await api('verifyOtp', { otp, challenge })
      enter(await api('state'))
    })
  function change(action, data) {
    return run(async () => {
      const r = await api(action, { revision: a.revision, ...data })
      setA(r.assessment)
    })
  }
  const logout = () =>
    run(async () => {
      await api('logout')
      setProfile(null)
      setA(null)
      setReport([])
      setPhone('')
      setOtp('')
      setChallenge('')
      setPage('welcome')
    })
  const title =
    page === 'report' ? 'District overview' : t('newTitle')
  const cardPage = ['welcome', 'phone', 'otp', 'details', 'receipt'].includes(
    page,
  )
  return (
    <>
      <Header
        {...{ lang, sound, profile }}
        onSound={toggleSound}
        onGuide={() => setModal('guide')}
        onLogout={logout}
      />
      <main>
        <div className="page-heading">
          <div>
            <div className="eyebrow">
              <span />
              Convenor Portal
            </div>
            <h1>{title}</h1>
            <p>
              {page === 'welcome'
                ? 'A guided reflection on your Samithi’s journey of service.'
                : profile
                  ? profile.name + ' · ' + profile.samithi
                  : t('greeting')}
            </p>
          </div>
          {page !== 'welcome' && (
            <button
              className="secondary locale-switch"
              onClick={() => setModal('languages')}
            >
              <Globe2 size={16} />
              {languages.find((l) => l.id === lang)?.name}
            </button>
          )}
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
            <button aria-label="Dismiss message" onClick={() => setError('')}>
              ×
            </button>
          </div>
        )}
        {cardPage && (
          <div className="welcome-grid">
            <Greeting lang={lang} />
            {page === 'welcome' && (
              <LanguageChooser
                {...{ lang, setLang }}
                onContinue={() => go('phone')}
                onAll={() => setModal('languages')}
              />
            )}
            {(page === 'phone' || page === 'otp') && (
              <form
                className="card form-card auth"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!busy) (page === 'phone' ? requestOtp : verifyOtp)()
                }}
              >
                <button
                  type="button"
                  className="back"
                  onClick={() => go(page === 'otp' ? 'phone' : 'welcome')}
                >
                  <ChevronLeft size={15} />
                  {t('back')}
                </button>
                <FlowTitle
                  icon={page === 'phone' ? Smartphone : KeyRound}
                  title={page === 'phone' ? t('login') : t('otp')}
                  description={
                    page === 'phone'
                      ? 'Use the mobile number registered with your Samithi.'
                      : t('enter')
                  }
                />
                {page === 'phone' ? (
                  <>
                    <label className="input-label" htmlFor="phone">
                      {t('phone')}
                    </label>
                    <div className="phone-input">
                      <span>+91</span>
                      <input
                        id="phone"
                        autoComplete="tel-national"
                        type="tel"
                        required
                        pattern="[0-9]{10}"
                        inputMode="numeric"
                        value={phone}
                        placeholder="10-digit mobile number"
                        onChange={(e) =>
                          setPhone(
                            e.target.value.replace(/\D/g, '').slice(0, 10),
                          )
                        }
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <p className="phone-hint">+91 {phone}</p>
                    <label className="input-label" htmlFor="otp">
                      {t('otp')}
                    </label>
                    <input
                      id="otp"
                      className="otp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      pattern="[0-9]{6}"
                      maxLength="6"
                      placeholder="000000"
                      value={otp}
                      onChange={(e) =>
                        setOtp(e.target.value.replace(/\D/g, ''))
                      }
                    />
                    <p className="fine">
                      Demo OTP <b>123456</b> · Valid for 5 minutes
                    </p>
                  </>
                )}
                <button
                  className="primary wide"
                  disabled={
                    busy ||
                    (page === 'phone' ? phone.length !== 10 : otp.length !== 6)
                  }
                >
                  {busy ? '…' : page === 'phone' ? t('request') : t('verify')}
                </button>
                {page === 'otp' && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={requestOtp}
                  >
                    Request a fresh code
                  </button>
                )}
                <button
                  type="button"
                  className="guide-link"
                  onClick={() => setModal('guide')}
                >
                  <BookOpen size={16} />
                  View demo accounts
                </button>
              </form>
            )}
            {page === 'details' && (
              <Verification
                {...{ profile, a, busy, t }}
                onSave={(field, value) => change('confirm', { field, value })}
                onContinue={() => go('form')}
              />
            )}
            {page === 'receipt' && <Receipt {...{ a, t, returned }} />}
          </div>
        )}
        {page === 'form' && a && (
          <Assessment
            {...{ a, lang, t, busy }}
            onProfile={() => go('details')}
            save={(id, value) => change('answer', { id, value })}
            onSubmit={() => setModal('submit')}
          />
        )}
        {page === 'report' && (
          <Report
            {...{ profile, report, lang, t, busy }}
            reload={() => run(async () => enter(await api('state')))}
          />
        )}
        {cardPage && (
          <Journey
            step={
              page === 'welcome'
                ? 0
                : ['phone', 'otp', 'details'].includes(page)
                  ? 1
                  : 3
            }
          />
        )}
      </main>
      <Footer />
      {modal === 'languages' && (
        <Modal title={t('choose')} onClose={() => setModal('')}>
          <div className="all-languages">
            {languages.map((l) => (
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
        </Modal>
      )}
      {modal === 'guide' && (
        <Modal title="Demo guide" onClose={() => setModal('')}>
          <Guide
            canPick={!profile}
            onPick={(n) => {
              setModal('')
              setPhone(n)
              go('phone')
            }}
          />
        </Modal>
      )}
      {modal === 'submit' && (
        <Modal
          title={t('submit')}
          onClose={() => {
            if (!busy) setModal('')
          }}
        >
          <p>
            Submitting will close this form and share your grade with your
            District President. You can sign in again to see your receipt.
          </p>
          <div className="question-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setModal('')}
            >
              {t('back')}
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                const ok = await change('submit', {})
                setModal('')
                if (ok) {
                  setReturned(false)
                  go('receipt')
                }
              }}
            >
              {t('submit')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
