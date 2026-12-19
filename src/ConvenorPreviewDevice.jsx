import React, { useEffect, useRef, useState } from 'react'
import { Check, Ellipsis, Globe2 } from 'lucide-react'
import { Assessment, ResponseList, ReviewCounts } from './Assessment.jsx'
import { CyclePeriod } from './App.jsx'
import { Footer, IdentitySummary, Receipt, Verification } from './components.jsx'
import { QuestionLanguage } from './QuestionLanguage.jsx'
import { SidePanel } from './SidePanel.jsx'
import { copy } from './copy.js'
import { languages } from './data/catalog.js'
import { assessmentSummary, unitProfileConfirmed } from './framework.js'
import { confirmedForm, convenorView, previewEdit, startForm } from './convenor-preview.js'

const ignore = () => {}

// The convenor's screens inside the phone of the framework preview. The framework
// editor sends the catalogue and the Sai Connect data; the answers stay in this window.
export default function ConvenorPreviewDevice() {
  const [input, setInput] = useState(null)
  const [record, setRecord] = useState(null)
  const [run, setRun] = useState(null)
  const [page, setPage] = useState('details')
  const [modal, setModal] = useState('')
  const [failure, setFailure] = useState('')
  const [lang, setLang] = useState('en')
  const latest = useRef(null)
  const started = useRef(null)
  const framed = window.parent !== window
  useEffect(() => {
    document.title = 'Convenor preview'
    if (!framed) return
    function receive(event) {
      if (
        event.source !== window.parent ||
        event.origin !== location.origin ||
        event.data?.type !== 'convenor-preview'
      )
        return
      const next = event.data
      setInput(next)
      if (next.run === started.current) return
      started.current = next.run
      let form = startForm(next.catalog, next.source, next.unit)
      if (next.startAt) form = confirmedForm(form)
      const view = convenorView(next.catalog, form)
      latest.current = form
      setRecord(form)
      setRun(next.run)
      setPage(next.startAt ? 'form' : 'details')
      setModal('')
      setFailure('')
      window.parent.postMessage(
        {
          type: 'convenor-preview-status',
          run: next.run,
          hidden:
            Boolean(next.startAt) &&
            !assessmentSummary(view.catalog, view.assessment).items.some((q) => q.id === next.startAt),
        },
        location.origin,
      )
    }
    window.addEventListener('message', receive)
    window.parent.postMessage({ type: 'convenor-preview-ready' }, location.origin)
    return () => window.removeEventListener('message', receive)
  }, [framed])
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  if (!framed)
    return (
      <main className="convenor-workspace">
        <p>Open the convenor preview from Frameworks in the portal administration.</p>
      </main>
    )
  if (!input || !record)
    return (
      <main className="convenor-workspace">
        <p role="status">Loading the preview…</p>
      </main>
    )
  const view = convenorView(input.catalog, record)
  const a = view.assessment
  const t = (key) => copy(lang, key)
  const profile = { role: 'convenor', ...record.unit }
  const cycle = { name: 'Preview', dateFrom: input.period?.from, dateTo: input.period?.to }
  // As the server applies an edit, against the latest form in this window.
  function enqueue(action, id, value) {
    try {
      const next = previewEdit(latest.current, view.bound, action, id, value)
      latest.current = next
      setRecord(next)
      setFailure('')
      return true
    } catch (error) {
      setFailure(error.message)
      return false
    }
  }
  return (
    <>
      <main className="convenor-workspace">
        <div className="convenor-heading">
          <div>
            <h1>{t('newTitle')}</h1>
            <IdentitySummary profile={profile} workspace={{}} />
            <CyclePeriod cycle={cycle} lang={lang} showName />
          </div>
          <button
            className="secondary convenor-options"
            aria-label="Form options"
            title="Form options"
            aria-haspopup="dialog"
            onClick={() => setModal('formOptions')}
          >
            <Ellipsis size={22} />
          </button>
        </div>
        {failure && (
          <div className="error sdf-save-error" role="alert">
            <p>Your changes are still on this page. {failure}</p>
            <button className="text-button" onClick={() => setFailure('')}>
              Dismiss
            </button>
          </div>
        )}
        {['details', 'receipt'].includes(page) && (
          <div className="welcome-grid">
            {page === 'details' && (
              <Verification
                {...{ profile, a, t }}
                busy={false}
                saving={false}
                onSave={(field, value) => enqueue('confirm', field, value)}
                onContinue={() =>
                  unitProfileConfirmed(latest.current.confirmations, latest.current.unit) &&
                  setPage('form')
                }
              />
            )}
            {page === 'receipt' && (
              <Receipt {...{ a, t, lang }} cycleName={cycle.name} onView={() => setModal('submittedResponses')} />
            )}
          </div>
        )}
        {page === 'form' && (
          <QuestionLanguage locale={lang} release={view.catalog.translationReleaseId}>
            <Assessment
              key={run}
              onInvalidEdit={ignore}
              catalog={view.catalog}
              {...{ a, lang, t }}
              busy={false}
              onProfile={() => setPage('details')}
              enqueue={enqueue}
              saveFailed={!!failure}
              onSubmit={() => setModal('submit')}
              initialQuestion={input.startAt || undefined}
              noGuidelines={(input.level || 'unit') !== 'unit'}
            />
          </QuestionLanguage>
        )}
      </main>
      <Footer />
      {modal === 'formOptions' && (
        <SidePanel dismissOnBackdrop title="Form options" onClose={() => setModal('')}>
          <div className="fa-dialog-body convenor-options-list">
            <p>{cycle.name}</p>
            <button className="secondary" onClick={() => setModal('languages')}>
              <Globe2 size={16} /> {t('choose')} · {languages.find((l) => l.id === lang)?.name}
            </button>
          </div>
        </SidePanel>
      )}
      {modal === 'languages' && (
        <SidePanel dismissOnBackdrop title={t('choose')} onClose={() => setModal('')}>
          <div className="fa-dialog-body all-languages">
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
        </SidePanel>
      )}
      {modal === 'submit' && (
        <SidePanel dismissOnBackdrop title={t('submit')} onClose={() => setModal('')}>
          <div className="fa-dialog-body">
            <CyclePeriod cycle={cycle} lang={lang} />
            <ReviewCounts summary={assessmentSummary(view.catalog, a)} />
            <p>
              Submitting will save this version of your responses for authorised office bearers. You can
              sign in again to view your submitted responses.
            </p>
          </div>
          <div className="fa-dialog-foot">
            <button className="secondary" onClick={() => setModal('')}>
              {t('back')}
            </button>
            <button
              className="primary"
              disabled={!!failure}
              onClick={() => {
                const ok = enqueue('submit')
                setModal('')
                if (ok) setPage('receipt')
              }}
            >
              {t('submit')}
            </button>
          </div>
        </SidePanel>
      )}
      {modal === 'submittedResponses' && (
        <SidePanel dismissOnBackdrop title={t('submittedResponses')} onClose={() => setModal('')}>
          <div className="fa-dialog-body">
            <p>
              {a.unit.samithi} · {cycle.name}
            </p>
            <CyclePeriod cycle={cycle} lang={lang} />
            <ResponseList catalog={view.catalog} record={a} lang={lang} />
          </div>
        </SidePanel>
      )}
    </>
  )
}
