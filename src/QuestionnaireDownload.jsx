// Download or print a framework version's questionnaire as an A4 report with no
// responses: a version as stored, or a published version as one cycle shows it.
import React, { useEffect, useRef, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { languages } from './data/catalog.js'
import { loadQuestionDictionary } from './QuestionLanguage.jsx'
import { QuestionnaireDocument, versionName } from './QuestionnaireDocument.jsx'
import { documentFileName } from './data/questionnaire-document.js'

const groups = [
  ['PUBLISHED', 'Active version'],
  ['ARCHIVED', 'Earlier versions'],
  ['DRAFT', 'Working drafts'],
]
const generatedOn = () =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date())

// `cycles` are the admin's cycles; those binding `master` to a category can be chosen.
export default function QuestionnaireDownload({ api, editions = [], selectedId, cycles = [], master, categoryName }) {
  const [view, setView] = useState('version')
  const [versionId, setVersionId] = useState(
    editions.some((v) => v.id === selectedId) ? selectedId : editions[0]?.id,
  )
  const cycleChoices = cycles.flatMap((cycle) =>
    Object.entries(cycle.bindingSources || {})
      .filter(([, source]) => source === master)
      .map(([category]) => ({ key: cycle.id + '\n' + category, cycle, category })),
  )
  const [cycleKey, setCycleKey] = useState(cycleChoices[0]?.key || '')
  const [lang, setLang] = useState('en')
  const [choices, setChoices] = useState(true)
  const [assessment, setAssessment] = useState(false)
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [job, setJob] = useState(null)
  const stage = useRef(null)
  const choice = cycleChoices.find((c) => c.key === cycleKey)
  const ready = view === 'cycle' ? Boolean(choice) : versionId != null

  async function start(output) {
    if (busy || !ready) return
    setBusy(output)
    setError('')
    setStatus('Reading the questionnaire…')
    try {
      const doc = await api('questionnaireDocument', view === 'cycle'
        ? { documentView: 'cycle', documentCycle: choice.cycle.id, documentCategory: choice.category }
        : { documentView: 'version', documentVersion: versionId })
      const dictionary = lang === 'en' ? {} : await loadQuestionDictionary(lang, doc.catalog.translationReleaseId)
      setStatus(output === 'print' ? 'Opening the print dialog…' : 'Preparing the PDF…')
      setJob({ doc, dictionary, output, lang, choices, assessment, generatedOn: generatedOn() })
    } catch (err) {
      setError(err.message || 'The questionnaire could not be read.')
      setBusy('')
      setStatus('')
    }
  }

  // Once the document is on the page, copy it out for printing or the PDF.
  useEffect(() => {
    if (!job) return
    let live = true
    ;(async () => {
      try {
        const { exportReport } = await import('./report-export.js')
        const doc = job.doc
        const name = [doc.framework?.name, versionName(doc.version)].filter(Boolean).join(' · ')
        const scope = doc.cycle ? ' · ' + doc.cycle.name + ' · ' + doc.category?.name : ''
        await exportReport(stage.current?.firstElementChild, job.output, {
          title: 'Questionnaire · ' + name + scope,
          footer: 'Questionnaire - ' + name + scope,
          fileName: 'Questionnaire-' + documentFileName({ ...doc, language: job.lang }) + (job.choices ? '' : '-questions-only'),
          onProgress: (page, pages) => live && setStatus('Preparing page ' + page + ' of ' + pages + '…'),
        })
      } catch (err) {
        if (live) setError(err.message || 'The document could not be prepared.')
      } finally {
        if (live) {
          setBusy('')
          setStatus('')
          setJob(null)
        }
      }
    })()
    return () => {
      live = false
    }
  }, [job])

  return (
    <div className="fa-dialog-body fa-stack">
      <p className="fa-note">
        An A4 document of the questions and answer choices, with no responses, to share
        or review outside the portal.
      </p>
      <fieldset className="fa-checks" disabled={Boolean(busy)}>
        <legend>Questionnaire to show</legend>
        <label className="fa-tick">
          <input type="radio" name="qd-view" checked={view === 'version'} onChange={() => setView('version')} />
          A framework version, as stored
        </label>
        <label className="fa-tick">
          <input type="radio" name="qd-view" checked={view === 'cycle'} disabled={!cycleChoices.length}
            onChange={() => setView('cycle')} />
          A published version as an assessment cycle shows it
        </label>
      </fieldset>
      {view === 'version' ? (
        <label className="fa-field">
          <span>Framework version or draft</span>
          <select value={versionId ?? ''} disabled={Boolean(busy)} onChange={(e) => setVersionId(Number(e.target.value))}>
            {groups.map(([status, name]) => {
              const list = editions.filter((v) => v.status === status)
              return list.length > 0 && (
                <optgroup key={status} label={name}>
                  {list.map((v) => <option key={v.id} value={v.id}>{versionName({ ...v, number: v.version })}</option>)}
                </optgroup>
              )
            })}
          </select>
          {editions.find((v) => v.id === versionId)?.status === 'DRAFT' && (
            <small>A working draft can still change; the document is marked as a draft.</small>
          )}
        </label>
      ) : (
        <label className="fa-field">
          <span>Assessment cycle and category</span>
          <select value={cycleKey} disabled={Boolean(busy)} onChange={(e) => setCycleKey(e.target.value)}>
            {cycleChoices.map((c) => (
              <option key={c.key} value={c.key}>
                {c.cycle.name} · {categoryName(c.category)} · Version {c.cycle.bindings?.[c.category]}
                {c.cycle.status === 'draft' ? ' · Draft cycle' : ''}
              </option>
            ))}
          </select>
          <small>Shows only the questions, answer choices and settings this cycle uses for the category.</small>
        </label>
      )}
      <label className="fa-field">
        <span>Language</span>
        <select value={lang} disabled={Boolean(busy)} onChange={(e) => setLang(e.target.value)}>
          {languages.map((l) => (
            <option key={l.id} value={l.id}>{l.id === 'en' ? 'English' : l.english + ' · ' + l.name}</option>
          ))}
        </select>
        {lang !== 'en' && <small>Wording not yet translated is shown in English.</small>}
      </label>
      <fieldset className="fa-checks" disabled={Boolean(busy)}>
        <legend>Content</legend>
        <label className="fa-tick">
          <input type="radio" name="qd-content" checked={choices} onChange={() => setChoices(true)} />
          Questions and answer choices
        </label>
        <label className="fa-tick">
          <input type="radio" name="qd-content" checked={!choices} onChange={() => setChoices(false)} />
          Questions only
        </label>
      </fieldset>
      <label className="fa-tick">
        <input type="checkbox" checked={assessment} disabled={Boolean(busy)} onChange={(e) => setAssessment(e.target.checked)} />
        Include assessment details (classification, rules and notes)
      </label>
      <div className="fa-actions">
        <button type="button" className="fa-action accent" disabled={Boolean(busy) || !ready} onClick={() => start('pdf')}>
          <Download size={16} aria-hidden="true" />
          {busy === 'pdf' ? 'Preparing…' : 'Download PDF'}
        </button>
        <button type="button" className="fa-action" disabled={Boolean(busy) || !ready} onClick={() => start('print')}>
          <Printer size={16} aria-hidden="true" />
          Print
        </button>
      </div>
      {status && <p role="status" className="fa-note">{status}</p>}
      {error && <p role="alert" className="fa-error">{error}</p>}
      {job && (
        <div ref={stage} hidden aria-hidden="true">
          <QuestionnaireDocument
            doc={job.doc}
            lang={job.lang}
            dictionary={job.dictionary}
            includeChoices={job.choices}
            includeAssessment={job.assessment}
            generatedOn={job.generatedOn}
          />
        </div>
      )}
    </div>
  )
}
