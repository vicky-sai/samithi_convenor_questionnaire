import { displayCode } from './data/definition-codes.js'
import { EnglishOriginal, QuestionLanguage, ShowEnglish, useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useEffect, useRef, useState } from 'react'
import { GuidelineList } from './Guidelines.jsx'
import { SidePanel } from './SidePanel.jsx'
import { guidelinesIn, guidelinesVersion, hasGuidelines } from './data/guidelines.js'
import {
  Info,
  Languages,
  BookOpen,
  Circle,
  CircleDashed,
  CircleCheck,
  ListTree,
  ChevronDown,
  ChevronRight,
  Pencil,
  Layers,
  FileText,
  Users,
  Flower2,
  Sprout,
  Flag,
  HandHeart,
  ClipboardList,
  Compass,
  Wallet,
} from 'lucide-react'
import { FieldEditor, AnswerText, QuestionGuidance } from './Fields.jsx'
import { assessmentSummary, clearedValue, fieldPage, fields, matches, materialize, hasAnswer, issue, label, recordIssue, sectionTitle, sourceLocked, startingRecords, visible } from './framework.js'

const englishKey = 'sdf-show-english'
// This device has shown the guidelines, in their current wording, to a convenor who read them.
const guidelinesKey = 'sdf-guidelines-read'
function guidelinesRemembered() {
  try { return localStorage.getItem(guidelinesKey) === guidelinesVersion } catch { return false }
}
const icons = [
  FileText,
  BookOpen,
  Users,
  Flower2,
  Flag,
  Sprout,
  HandHeart,
  ClipboardList,
  Compass,
  Wallet,
  Layers,
]
function SectionStatus({ complete, started }) {
  const Icon = complete ? CircleCheck : started ? CircleDashed : Circle
  return (
    <span className={'sdf-section-status ' + (complete ? 'complete' : started ? 'partial' : '')}>
      <Icon size={15} aria-hidden="true" />
      {complete ? 'Complete' : started ? 'Partially completed' : 'Not started'}
    </span>
  )
}

export function ReviewCounts({ summary, lang = 'en' }) {
  const dictionary = useQuestionDictionary()
  const count = (phrase,n) => label(phrase,lang,dictionary).replace('{count}',n)
  return (
    <p className="sdf-review-counts">
      <strong>{count('Completed answers: {count}',summary.filled.size)}</strong>
      <strong>{count('Skipped questions: {count}',summary.skipped.length)}</strong>
      <span>{count('Total questions: {count}',summary.items.length)}</span>
    </p>
  )
}
export function Assessment({
  a,
  catalog,
  lang,
  t,
  busy,
  enqueue,
  // Sends the answer waiting on this card; called whenever the respondent moves on.
  onMove,
  saveFailed,
  onSubmit,
  onProfile,
  onInvalidEdit,
  earlier = null,
  // The framework preview opens a question's own card.
  initialQuestion,
  // A convenor's own form remembers on this device that the guidelines were read. The
  // administrators' preview shows them each time it starts, as a new convenor sees them.
  rememberGuidelines = false,
  // The preview of a District, State or National framework, which runs on a sample Samithi.
  noGuidelines = false,
}) {
  const dictionary = useQuestionDictionary()
  const summary = assessmentSummary(catalog, a)
  const { items, completed, remaining, percent } = summary
  const skipped = new Set(summary.skipped.map((q) => q.id))
  const last = items.findIndex((q) => q.id === a.cursor)
  const ordered = [...items.slice(Math.max(0, last)), ...items.slice(0, Math.max(0, last))]
  const first = ordered.find((q) => !completed.has(q.id) && !skipped.has(q.id) && !sourceLocked(q, a.source))?.id ||
    remaining[0]?.id || 'review'
  const start = () =>
    initialQuestion ?? (Object.keys(a.edits).length || a.skipped?.length || a.unit.phone === '9000000102'
      ? first : 'overview')
  // A Samithi or Bhajan Mandali form opens on its guidelines until the convenor has read them.
  const guide = !noGuidelines && hasGuidelines(a.unit?.category) ? guidelinesIn(lang) : null
  const [current, setCurrent] = useState(() =>
    guide && initialQuestion == null && !(rememberGuidelines && guidelinesRemembered()) ? 'guidelines' : start(),
  )
  const [guidelinesRead, setGuidelinesRead] = useState(false)
  const [guidelinesOpen, setGuidelinesOpen] = useState(false)
  const q = items.find((item) => item.id === current)
  const idx = items.indexOf(q)
  const [fieldId, setFieldId] = useState(null)
  const [recordPage, setRecordPage] = useState(0)
  const [clearedRows, setClearedRows] = useState(null)
  const [invalidEdit, setInvalidEdit] = useState(null)
  const [attemptedNext, setAttemptedNext] = useState(false)
  const [editingReview, setEditingReview] = useState(false)
  // The original English under a translated question. It stays on from card to card,
  // and this browser remembers it, until the convenor turns it off.
  const [english, setEnglish] = useState(() => {
    try { return localStorage.getItem(englishKey) === 'on' } catch { return false }
  })
  function toggleEnglish() {
    const next = !english
    setEnglish(next)
    try { localStorage.setItem(englishKey, next ? 'on' : 'off') } catch { /* not remembered */ }
  }
  const heading = useRef(null)
  const moved = useRef(false)
  const value = invalidEdit ? invalidEdit.value : q && a.answers[q.id]
  // Limits can read earlier questions' answers, so every check gets the whole form.
  const limitContext = { answers: a.answers, questions: catalog.questions }
  const completeIssue = q && issue(q, value, a.source, a.answers, true, limitContext)
  const grouped = q?.type === 'group' && !q.allowAddRecords
  const specialAnswer = value?.unknown || value?.notApplicable
  const row = grouped ? materialize(q, specialAnswer ? undefined : value, a.source) || {} : {}
  const orderedFields = grouped ? fields(q) : []
  const cards = orderedFields.filter(f => matches(f.when, row, a.source))
  const position = fieldPage(orderedFields, cards, fieldId)
  const currentField = cards[position]
  // A list shows one record per screen; Previous and Next move between its records.
  const paging = q?.type === 'records' && !specialAnswer && !sourceLocked(q, a.source)
  const shownRows = clearedRows ?? value
  const records = paging ? (Array.isArray(shownRows) ? shownRows : startingRecords(q, a.source)) : []
  const record = Math.max(0, Math.min(recordPage, records.length - 1))
  const moreRecords = paging && record < records.length - 1
  const L = text => label(text, lang, dictionary)
  // The unit's answer from its previous cycle, shown read-only for reference.
  const earlierQuestion = q && earlier?.catalog.questions.find((x) => x.id === q.id)
  const earlierValue = earlierQuestion && earlier.record.answers[q.id]
  function step(index) {
    onMove?.()
    setFieldId(cards[index]?.id)
    setAttemptedNext(false)
    heading.current?.focus({ preventScroll: true })
  }
  function showRecord(index) {
    onMove?.()
    setRecordPage(index)
    setAttemptedNext(false)
    reveal()
  }
  // Bring the top of the card into view, as when a new question opens.
  function reveal() {
    if (!heading.current) return
    heading.current.focus({ preventScroll: true })
    if (window.matchMedia('(max-width: 740px)').matches) {
      heading.current.closest('.card').scrollIntoView({ block: 'start' })
    } else {
      window.scrollTo({ top: 0 })
    }
  }

  function update(next) {
    setClearedRows(null)
    const message = issue(q, next, a.source, a.answers, false, limitContext)
    if (message) {
      setInvalidEdit({ value: next, message })
    } else {
      setInvalidEdit(null)
      enqueue('answer', q.id, next)
    }
  }
  useEffect(() => {
    onInvalidEdit(!!invalidEdit)
    return () => onInvalidEdit(false)
  }, [invalidEdit, onInvalidEdit])
  useEffect(() => {
    if (!moved.current || !heading.current) return
    moved.current = false
    reveal()
  }, [current])
  function go(id) {
    onMove?.()
    moved.current = id !== current
    setCurrent(id)
    setFieldId(null)
    setRecordPage(0)
    setClearedRows(null)
    setAttemptedNext(false)
    setEditingReview(false)
    setInvalidEdit(null)
  }
  const locked = !!invalidEdit || busy
  function beginAfterGuidelines() {
    if (rememberGuidelines) {
      try { localStorage.setItem(guidelinesKey, guidelinesVersion) } catch { /* asked again next time */ }
    }
    go(start())
  }
  const sections = catalog.sections.filter((s) =>
    items.some((i) => s.id === i.section),
  )
  const fallback =
    lang !== 'en' &&
    items.some((q) => !q.label[lang] && !Object.hasOwn(dictionary, q.label.en))
  return (
    <>
    <section className="sdf-flow">
      <div className="card sdf-top">
        <strong>{percent}%</strong>
        <progress
          aria-label="Overall progress"
          aria-valuetext={percent + '%, ' + completed.size + ' / ' + items.length + ' cards complete'}
          value={percent}
          max={100}
        />
        <span>{completed.size} / {items.length} cards complete</span>
      </div>
      {current === 'guidelines' && guide && (
        <div className="card sdf-question sdf-guidelines">
          <p className="sdf-guidelines-kicker" lang={lang}>{guide.kicker}</p>
          <h2 ref={heading} tabIndex={-1} lang={lang}>{guide.title}</h2>
          <GuidelineList guide={guide} lang={lang} />
          <label className="sdf-guidelines-read" lang={lang}>
            <input type="checkbox" checked={guidelinesRead} onChange={(e) => setGuidelinesRead(e.target.checked)} />
            {guide.read}
          </label>
          <button className="primary wide" disabled={!guidelinesRead} onClick={beginAfterGuidelines}>
            {t('continue')}
          </button>
        </div>
      )}
      {/* A card that is no longer shown, as in a preview whose question was hidden, opens the overview. */}
      {(current === 'overview' || (!q && current !== 'review' && current !== 'guidelines')) && (
        <div className="card section-nav sdf-nav">
          <h2 ref={heading} tabIndex={-1}>Your framework</h2>
          <button className="primary" onClick={() => go(first)}>
            {first === 'review' ? t('review') : 'Continue form'}
          </button>
          {first !== 'review' && (
            <button className="secondary sdf-review-link" onClick={() => go('review')}>{t('review')}</button>
          )}
          {fallback && <small>English appears wherever a translation is pending.</small>}
          <div className="section-links">
            {guide && (
              <button onClick={() => setGuidelinesOpen(true)}>
                <Info />
                <span lang={lang}>
                  {guide.title}
                  <small>{guide.keep}</small>
                </span>
                <ChevronRight />
              </button>
            )}
            <button onClick={onProfile} disabled={busy}>
              <CircleCheck />
              <span>
                Verified unit details<small>{a.unit.samithi}</small>
                <SectionStatus complete />
              </span>
              <ChevronRight />
            </button>
            {sections.map((s, i) => {
              const group = items.filter((q) => q.section === s.id),
                count = group.filter((q) => completed.has(q.id)).length,
                Icon = icons[i] || BookOpen
              return (
                <button
                  key={s.id}
                  onClick={() =>
                    go((group.find((q) => !completed.has(q.id)) || group[0]).id)
                  }
                >
                  <Icon />
                  <span>
                    {sectionTitle(s, lang, dictionary)}
                    <small>
                      {count} of {group.length} cards complete
                    </small>
                    <SectionStatus complete={count === group.length}
                      started={count > 0 || group.some((q) => skipped.has(q.id) || hasAnswer(a.answers[q.id]))} />
                  </span>
                  <ChevronRight />
                </button>
              )
            })}
          </div>
        </div>
      )}
      {q && (
        <article className="card sdf-question" key={q.id}>
          <div className="sdf-card-tools">
            <button
              className="secondary sdf-all-sections"
              disabled={locked}
              onClick={() => go('overview')}
            >
              <ListTree size={18} aria-hidden="true" /> {L('All sections')}
            </button>
            {lang !== 'en' && (
              <button type="button" role="switch" aria-checked={english} className="sdf-english-switch"
                title="Show the original English wording under the question" onClick={toggleEnglish}>
                <Languages size={16} aria-hidden="true" />
                English
                <span className="sdf-switch-track" aria-hidden="true" />
              </button>
            )}
          </div>
          <ShowEnglish value={lang !== 'en' && english}>
          <div className="sdf-kicker">
            {sectionTitle(
              sections.find((s) => s.id === q.section),
              lang,
              dictionary,
            )}
          </div>
          <div className="sdf-question-meta">
            <small>
              {displayCode(q)} · {L('Question {current} of {total}').replace('{current}',idx+1).replace('{total}',items.length)}
              {!q.required && ' · '+L('Optional')}
            </small>
            {guide && (
              <button type="button" className="text-button sdf-guidelines-open" onClick={() => setGuidelinesOpen(true)}>
                <Info size={15} aria-hidden="true" /> <span lang={lang}>{guide.open}</span>
              </button>
            )}
          </div>
          <h2 lang={lang} className="sdf-question-title" ref={heading} tabIndex={-1}>{label(q.label, lang, dictionary)}</h2>
          <EnglishOriginal value={q.label} lang={lang} className="sdf-english-title" />
          <QuestionGuidance q={q} lang={lang} />
          {earlierValue != null && (
            <details className="sdf-earlier">
              <summary>{L('Answer given in {cycle}').replace('{cycle}', earlier.cycleName)}</summary>
              <div>
                <AnswerText q={earlierQuestion} value={earlierValue} source={earlier.record.source} lang={lang} />
              </div>
            </details>
          )}
          {currentField && <p className="sdf-field-count">{L('Field {current} of {total}').replace('{current}', position + 1).replace('{total}', cards.length)}</p>}
          <FieldEditor {...{ q, source: a.source, lang }} value={clearedRows ?? value} change={update}
            pageField={currentField?.id} siblings={a.answers} definitions={catalog.questions}
            recordPage={paging ? record : undefined} onRecordPage={paging ? showRecord : undefined}
            validate complete={attemptedNext} />
          </ShowEnglish>
          {!sourceLocked(q, a.source) && (hasAnswer(value) || invalidEdit || a.edits[q.id]) &&
            <button type="button" className="text-button" disabled={busy} onClick={() => {
              if (q.type === 'records' || q.type === 'group') {
                setClearedRows(clearedValue(q, a.source, clearedRows ?? value))
              }
              enqueue('clear', q.id)
              setInvalidEdit(null)
              setAttemptedNext(false)
            }}>{L('Clear response')}</button>}
          {invalidEdit && (
            <button className="text-button" onClick={() => setInvalidEdit(null)}>{L('Discard invalid edit')}</button>
          )}
          <div className="sdf-actions">
            <button
              className="secondary"
              disabled={busy || (!!invalidEdit && position === 0 && !(paging && record > 0))}
              onClick={() => paging && record > 0 ? showRecord(record - 1)
                : position > 0 ? step(position - 1) : go(items[idx - 1]?.id || 'overview')}
            >
              {t('previous')}
            </button>
            {!sourceLocked(q, a.source) && (
              <button className="text-button" disabled={busy} onClick={() => {
                enqueue('skip', q.id)
                go(editingReview ? 'review' : items[idx + 1]?.id || 'review')
              }}>
                {L(invalidEdit ? 'Discard invalid edit and skip' : 'Skip for now')}
              </button>
            )}
            <button
              className="primary"
              disabled={busy || (!!invalidEdit && !currentField && !moreRecords)}
              onClick={() => {
                if (moreRecords) {
                  if (completeIssue && recordIssue(q, records[record], record, a.source, true, limitContext)) setAttemptedNext(true)
                  else showRecord(record + 1)
                  return
                }
                if (!specialAnswer && currentField && position < cards.length - 1) {
                  if ((q.required || hasAnswer(row)) && issue(currentField, row[currentField.id], a.source, row, true, limitContext)) setAttemptedNext(true)
                  else step(position + 1)
                  return
                }
                if (completeIssue) {
                  const bad = cards.findIndex(f => issue(f, row[f.id], a.source, row, true, limitContext))
                  if (bad >= 0) setFieldId(cards[bad].id)
                  const badRecord = records.findIndex((r, i) => recordIssue(q, r, i, a.source, true, limitContext))
                  if (badRecord >= 0) setRecordPage(badRecord)
                  setAttemptedNext(true)
                }
                else {
                  if (skipped.has(q.id)) enqueue('answer', q.id, value)
                  go(editingReview ? 'review' : items[idx + 1]?.id || 'review')
                }
              }}
            >
              {moreRecords || (!specialAnswer && position < cards.length - 1) ? t('next') : editingReview || idx === items.length - 1 ? t('review') : t('next')}
            </button>
          </div>
        </article>
      )}
      {current === 'review' && (
        <div className="card sdf-question">
          <button className="secondary sdf-all-sections" onClick={() => go('overview')}>
            <ListTree size={18} aria-hidden="true" /> {L('All sections')}
          </button>
          <h2 ref={heading} tabIndex={-1}>{t('review')}</h2>
          <ReviewCounts summary={summary} lang={lang} />
          {remaining.length > 0 && (
            <p>{L('Questions to complete before submitting: {count}').replace('{count}',remaining.length)}</p>
          )}
          {summary.skipped.length > 0 && (
            <button className="secondary" onClick={() => { go(summary.skipped[0].id); setEditingReview(true) }}>
              {L('Revisit skipped cards')}
            </button>
          )}
          <ResponseContent
            {...{ catalog, record: a, lang }}
            edit={(id) => {
              go(id)
              setEditingReview(true)
            }}
          />
          <button
            className="primary wide"
            disabled={busy || (!remaining.length && saveFailed)}
            onClick={remaining.length ? () => { go(remaining[0].id); setEditingReview(true) } : onSubmit}
          >
            {remaining.length ? L('Go to an incomplete card') : t('submit')}
          </button>
        </div>
      )}
    </section>
    {/* Outside the form's section, so the drawer keeps its own heading and button styles. */}
    {guidelinesOpen && guide && (
      <SidePanel dismissOnBackdrop title={guide.title} onClose={() => setGuidelinesOpen(false)}
        className={'sdf-guidelines-drawer' + (lang === 'en' ? '' : ' sdf-guidelines-regional')}>
        <div className="fa-dialog-body">
          <div className="sdf-guidelines-panel">
            <p className="sdf-guidelines-keep" lang={lang}>{guide.keep}</p>
            <GuidelineList guide={guide} lang={lang} />
          </div>
        </div>
      </SidePanel>
    )}
    </>
  )
}
export function ResponseList(props) {
  return (
    <QuestionLanguage locale={props.lang} release={props.catalog.translationReleaseId}>
      <ResponseContent {...props} />
    </QuestionLanguage>
  )
}
function ResponseContent({ catalog, record, lang, edit }) {
  const dictionary = useQuestionDictionary()
  const L = (text) => label(text, lang, dictionary)
  const items = visible(catalog, record.answers, record.source)
  const { completed } = assessmentSummary(catalog, record)
  const list = useRef(null)
  return (
    <div className="sdf-response-list" ref={list}>
      <div className="sdf-review-tools">{['Expand all', 'Collapse all'].map((text,i) =>
        <button type="button" className="text-button" key={text} onClick={() => {
          for (const section of list.current.querySelectorAll('details')) section.open = i === 0
        }}>{L(text)}</button>)}</div>
      {catalog.sections
        .filter((s) => items.some((q) => q.section === s.id))
        .map((s) => {
          const group = items.filter((q) => q.section === s.id)
          const done = group.filter((q) => completed.has(q.id)).length
          return (
            <details key={s.id}>
              <summary>
                <span className="sdf-response-section">{sectionTitle(s, lang, dictionary)}</span>
                <span className={'sdf-section-count' + (done === group.length ? ' complete' : '')}
                  aria-label={done + ' of ' + group.length}>
                  {done === group.length && <CircleCheck size={14} aria-hidden="true" />}
                  {done}/{group.length}
                </span>
                <ChevronDown className="sdf-response-chevron" size={18} aria-hidden="true" />
              </summary>
              <div className="sdf-response-items">
                {group.map((q) => (
                  <article key={q.id} className="sdf-response">
                    <div className="sdf-response-meta">
                      <span className="sdf-response-code">{displayCode(q)}</span>
                      {record.skipped?.includes(q.id) && <span className="sdf-skipped">{L('Skipped for now')}</span>}
                    </div>
                    <strong className="sdf-response-question">{L(q.label)}</strong>
                    <div className="sdf-response-answer">
                      <AnswerText
                        {...{
                          q,
                          lang,
                          value: record.answers[q.id],
                          source: record.source,
                        }}
                        review
                      />
                    </div>
                    {edit && (
                      <button className="secondary sdf-response-edit" onClick={() => edit(q.id)}>
                        <Pencil size={15} aria-hidden="true" /> {L('Edit response')}
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </details>
          )
        })}
    </div>
  )
}
