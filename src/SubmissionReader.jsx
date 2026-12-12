import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronRight,
  Download,
  MapPin,
  Printer,
} from 'lucide-react'
import { api } from './api.js'
import { QuestionLanguage, useQuestionDictionary } from './QuestionLanguage.jsx'
import { AnswerText } from './Fields.jsx'
import {
  fields,
  label,
  matches,
  present,
  sectionTitle,
  sourceValue,
  total,
  visible,
} from './framework.js'
import { displayCode } from './data/definition-codes.js'
import { languages } from './data/catalog.js'
import { categoryName } from './data/tracker-category.js'

function ResponseValue({ q, value, record, lang, inherited }) {
  const dict = useQuestionDictionary()
  const L = (v) => label(v, lang, dict)
  const original =
    q.sourceMode === 'manual'
      ? undefined
      : (sourceValue(q, record.source) ?? inherited)
  const structured = q.type === 'records' || q.type === 'group'
  const special = value?.notApplicable
    ? 'Not Applicable'
    : value?.unknown
      ? 'Unable to Ascertain'
      : !present(value) ||
          (q.type === 'multi' && !(value.selection ?? value).length)
        ? 'Not Answered'
        : null
  if (special) return <span className="st-blank">{L(special)}</span>
  if (structured) {
    const rows = Array.isArray(value) ? value : [value],
      cols = fields(q).filter((f) =>
        rows.some((r) => matches(f.when, r || {}, record.source)),
      )
    if (!rows.length)
      return <span className="st-blank">{L('No entries recorded')}</span>
    const cell = (f, row, i) => (
      <ResponseValue
        q={f}
        value={row?.[f.id]}
        record={record}
        lang={lang}
        inherited={
          q.sourceMode === 'parallel'
            ? undefined
            : (Array.isArray(original) ? original[i] : original)?.[f.id]
        }
      />
    )
    const rowTotal = (row) =>
      q.totalLabel && (
        <span className="st-value">
          {total(
            row,
            fields(q).map((f) => f.id),
          ) ?? L('Not Answered')}
          <small>{L('System-calculated')}</small>
        </span>
      )
    if (!Array.isArray(value))
      return (
        <dl className="st-field-values">
          {cols.map((f) => (
            <div key={f.id}>
              <dt>{L(f.label) || f.id}</dt>
              <dd>{cell(f, value, 0)}</dd>
            </div>
          ))}
          {q.totalLabel && (
            <div>
              <dt>{L(q.totalLabel)}</dt>
              <dd>{rowTotal(value)}</dd>
            </div>
          )}
        </dl>
      )
    return (
      <div className="st-table-scroll" tabIndex={0} aria-label={L(q.label)}>
        <table className="st-records">
          <thead>
            <tr>
              <th scope="col">#</th>
              {cols.map((f) => (
                <th key={f.id} scope="col">
                  {L(f.label) || f.id}
                </th>
              ))}
              {q.totalLabel && <th scope="col">{L(q.totalLabel)}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <th scope="row">{i + 1}</th>
                {cols.map((f) => (
                  <td key={f.id}>
                    {matches(f.when, row || {}, record.source)
                      ? cell(f, row, i)
                      : L('Not Applicable')}
                  </td>
                ))}
                {q.totalLabel && <td>{rowTotal(row)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  const origin = q.totalOf?.length
    ? 'System-calculated'
    : q.sourceMode !== 'parallel' &&
        present(original) &&
        JSON.stringify(value) === JSON.stringify(original)
      ? 'Sai Connect'
      : 'Manually entered'
  return (
    <span className="st-value">
      <span>
        <AnswerText q={q} value={value} lang={lang} source={record.source} />
      </span>
      <small>{L(origin)}</small>
    </span>
  )
}
const periodDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const submittedDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
})

function SubmissionCover({ detail, children }) {
  const { header: h, record } = detail
  const status =
    h.assessmentStatus?.toLowerCase().replaceAll('_', ' ') || 'Not recorded'
  return (
    <header className="st-cover">
      <div className="st-cover-top">
        <div>
          <p className="st-edition">
            Revision {h.revisionNo} <span>·</span> Framework v{record.version}
          </p>
          <div className="st-unit-title">
            <h2>{h.unitName}</h2>
            <span
              aria-label={'Current status: ' + status}
              className={'st-status st-' + status.replaceAll(' ', '-')}
            >
              {status[0].toUpperCase() + status.slice(1)}
            </span>
          </div>
          <p className="st-place">
            <MapPin size={15} aria-hidden="true" />
            {[categoryName(h.category), h.districtName, h.stateName]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="st-cover-options" data-reader-control>
          {children}
        </div>
      </div>
      <dl>
        <div>
          <dt>Assessment cycle</dt>
          <dd>{h.cycleName}</dd>
        </div>
        <div>
          <dt>Reference period</dt>
          <dd>
            {periodDate.formatRange(new Date(h.dateFrom), new Date(h.dateTo))}
          </dd>
        </div>
        <div>
          <dt>Submitted on</dt>
          <dd>
            {h.submittedAt
              ? submittedDate.format(new Date(h.submittedAt)) + ' IST'
              : 'Not recorded'}
          </dd>
        </div>
        <div>
          <dt>Submitted by</dt>
          <dd>{h.submittedBy || 'Not recorded'}</dd>
        </div>
      </dl>
    </header>
  )
}
function ReadingContent({ detail, lang, exportFile, busy, documentRef }) {
  const { record, catalog, outcomes, findings } = detail,
    dict = useQuestionDictionary(),
    root = useRef(null)
  const L = (v) => label(v, lang, dict)
  // What an outcome or finding is about: a question, a pillar, or the overall grade.
  const outcomeSubject = (o) =>
    o.stage === 'Question'
      ? L(catalog.questions.find((q) => q.id === o.target)?.label) || o.target
      : o.stage === 'Pillar'
        ? sectionTitle(catalog.sections.find((s) => s.id === o.target), lang, dict) || o.target
        : o.stage === 'Overall'
          ? ''
          : o.target
  const items = visible(catalog, record.answers, record.source)
  const sections = catalog.sections.filter((s) =>
    items.some((q) => q.section === s.id),
  )
  const [expanded, setExpanded] = useState(sections.length === 1)
  function syncExpanded() {
    if (root.current)
      setExpanded(!root.current.querySelector('details:not([open])'))
  }
  function expand(open) {
    root.current.querySelectorAll('details').forEach((el) => (el.open = open))
  }
  const question = (q) => (
    <article className="st-answer" key={q.id}>
      <h4>
        <small>{displayCode(q)}</small>
        {L(q.label)}
      </h4>
      {q.sourceMode === 'parallel' &&
        present(sourceValue(q, record.source)) && (
          <div className="st-reference">
            Sai Connect ·{' '}
            <AnswerText
              q={q}
              value={sourceValue(q, record.source)}
              source={record.source}
              lang={lang}
            />
          </div>
        )}
      <div className="st-response">
        <ResponseValue
          q={q}
          value={record.answers[q.id]}
          record={record}
          lang={lang}
        />
      </div>
    </article>
  )
  return (
    <>
      <div className="st-reading-bar" data-reader-control>
        <label>
          <select
            aria-label="Go to section"
            defaultValue=""
            onChange={(e) => {
              const panel =
                root.current.querySelectorAll('.st-section')[
                  Number(e.target.value)
                ]
              if (panel) {
                panel.open = true
                panel.scrollIntoView({ block: 'start' })
                panel.querySelector('summary').focus({ preventScroll: true })
              }
              e.target.value = ''
            }}
          >
            <option value="" disabled>
              Go to section
            </option>
            {sections.map((s, i) => (
              <option value={i} key={s.id}>
                {sectionTitle(s, lang, dict)}
              </option>
            ))}
          </select>
        </label>
        {sections.length > 0 && (
          <button
            className="st-reading-action"
            onClick={() => expand(!expanded)}
          >
            {expanded ? (
              <ChevronsDownUp size={15} />
            ) : (
              <ChevronsUpDown size={15} />
            )}{' '}
            {expanded ? 'Collapse all' : 'Expand all'}
          </button>
        )}
        {(detail.canExport || detail.canWorkbook) && (
          <div className="st-export-actions">
            {detail.canWorkbook && <button disabled={busy} className="st-action" onClick={() => exportFile('workbook',documentRef.current)}>Download Excel</button>}
            <button hidden={!detail.canExport}
              disabled={busy}
              className="st-reading-action"
              onClick={() => exportFile('print', documentRef.current)}
            >
              <Printer size={15} />
              Print
            </button>
            <button hidden={!detail.canExport}
              disabled={busy}
              className="st-action"
              onClick={() => exportFile('pdf', documentRef.current)}
            >
              <Download size={15} />
              Download PDF
            </button>
          </div>
        )}
      </div>
      <div ref={root} className="st-sections" onToggleCapture={syncExpanded}>
        {sections.map((s, index) => {
          const groups = []
          for (const q of items.filter((q) => q.section === s.id)) {
            const name = L(q.subsection)
            if (groups.at(-1)?.name !== name)
              groups.push({ name, questions: [] })
            groups.at(-1).questions.push(q)
          }
          return (
            <details
              className="st-section"
              key={s.id}
              open={index === 0 || undefined}
            >
              <summary>
                <ChevronRight size={17} aria-hidden="true" />
                {sectionTitle(s, lang, dict)}
              </summary>
              {groups.map((g, i) =>
                g.name ? (
                  <details className="st-subsection" open key={i}>
                    <summary>{g.name}</summary>
                    {g.questions.map(question)}
                  </details>
                ) : (
                  <React.Fragment key={i}>
                    {g.questions.map(question)}
                  </React.Fragment>
                ),
              )}
            </details>
          )
        })}
        {!!outcomes.length && (
          <section className="st-outcomes">
            <h3>Assessment outcomes</h3>
            {outcomes.map((o) => (
              <p key={o.stage + o.target}>
                {[o.stage, outcomeSubject(o)].filter(Boolean).join(' · ')} — {o.outcome}
                {o.draft && ' (draft)'}
                {o.reason && <small> · {o.reason}</small>}
              </p>
            ))}
          </section>
        )}
        {!!findings.length && (
          <section className="st-outcomes">
            <h3>Developmental findings</h3>
            {findings.map((f, i) => (
              <p key={i}>{f.stage ? [f.stage + (f.draft ? ' (draft)' : ''), outcomeSubject(f)].filter(Boolean).join(' · ') + ' · ' + f.text : f.text}</p>
            ))}
          </section>
        )}
      </div>
    </>
  )
}
export function SubmissionReader({ assessmentId, cycleId, onBack, lang }) {
  const documentRef = useRef(null)
  const [revisionNo, setRevision] = useState(null),
    [locale, language] = useState(lang),
    [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    setData(null)
    setError('')
    api('submissionDetail', { assessmentId, cycleId, revisionNo }).then(
      (r) => {
        if (current) setData(r)
      },
      (e) => {
        if (current) setError(e.message)
      },
    )
    return () => {
      current = false
    }
  }, [assessmentId, cycleId, revisionNo, attempt])
  async function exportFile(output, node) {
    setBusy(true)
    setError('')
    try {
      const revision = await api('submissionDetail', {
        assessmentId,
        cycleId,
        revisionNo: data.header.revisionNo,
        output,
      })
      if (!node.isConnected) return
      if (output === 'workbook') {
        const {submissionSheets,appendSubmission,downloadWorkbook} = await import('./submission-workbook.js')
        const sheets = submissionSheets()
        appendSubmission(sheets,revision)
        downloadWorkbook(sheets, revision.header.unitName+' - '+cycleId+' - revision '+revision.header.revisionNo)
        return
      }
      const { exportReading } = await import('./submission-export.js')
      await exportReading(
        node,
        output,
        [
          data.header.unitName,
          cycleId,
          'revision-' + data.header.revisionNo,
        ].join('-'),
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const allowed = languages.filter(
      (l) => l.id === 'en' || data?.locales.includes(l.id),
    ),
    selected = allowed.some((l) => l.id === locale) ? locale : 'en'
  return (
    <section className="st-panel st-reader">
      <button className="st-link st-back" disabled={busy} onClick={onBack}>
        <ArrowLeft size={16} />
        Submission tracker
      </button>
      {error && (
        <p role="alert">
          {error}{' '}
          <button className="st-link" onClick={() => retry((n) => n + 1)}>
            Reload submission
          </button>
        </p>
      )}
      {data ? (
        <div className="st-document" ref={documentRef} lang={selected}>
          <SubmissionCover detail={data}>
            <label>
              Language
              <select
                disabled={busy}
                aria-label="Questionnaire language"
                value={selected}
                onChange={(e) => language(e.target.value)}
              >
                {allowed.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            {data.revisions.length > 1 && (
              <label>
                Submitted revision
                <select
                  disabled={busy}
                  value={data.header.revisionNo}
                  onChange={(e) => setRevision(Number(e.target.value))}
                >
                  {data.revisions.map((r) => (
                    <option key={r.number} value={r.number}>
                      Revision {r.number} · {r.submittedAt?.slice(0, 10)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </SubmissionCover>
          {busy && (
            <p role="status" data-reader-control>
              Preparing document…
            </p>
          )}
          <QuestionLanguage
            locale={selected}
            release={data.catalog.translationReleaseId}
          >
            <ReadingContent
              detail={data}
              lang={selected}
              documentRef={documentRef}
              exportFile={exportFile}
              busy={busy}
            />
          </QuestionLanguage>
        </div>
      ) : (
        !error && <p role="status">Loading submitted revision…</p>
      )}
    </section>
  )
}
