import { displayCode } from './data/definition-codes.js'
import { QuestionLanguage, useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Circle,
  CircleDashed,
  CircleCheck,
  ListTree,
  ChevronRight,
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
import { assessmentSummary, hasAnswer, issue, label, sectionTitle, sourceLocked, visible } from './framework.js'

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

export function ReviewCounts({ summary }) {
  return (
    <p className="sdf-review-counts">
      <strong>{summary.filled.size} filled</strong>
      <strong>{summary.skipped.length} skipped</strong>
      <span>{summary.items.length} cards in total</span>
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
  saveFailed,
  onSubmit,
  onProfile,
  onInvalidEdit,
}) {
  const dictionary = useQuestionDictionary()
  const summary = assessmentSummary(catalog, a)
  const { items, completed, remaining, percent } = summary
  const skipped = new Set(summary.skipped.map((q) => q.id))
  const last = items.findIndex((q) => q.id === a.cursor)
  const ordered = [...items.slice(Math.max(0, last)), ...items.slice(0, Math.max(0, last))]
  const first = ordered.find((q) => !completed.has(q.id) && !skipped.has(q.id) && !sourceLocked(q, a.source))?.id ||
    remaining[0]?.id || 'review'
  const [current, setCurrent] = useState(() =>
    Object.keys(a.edits).length || a.skipped?.length || a.unit.phone === '9000000102'
      ? first : 'overview',
  )
  const q = items.find((item) => item.id === current)
  const idx = items.indexOf(q)
  const [invalidEdit, setInvalidEdit] = useState(null)
  const [attemptedNext, setAttemptedNext] = useState(false)
  const [editingReview, setEditingReview] = useState(false)
  const heading = useRef(null)
  const moved = useRef(false)
  const value = invalidEdit ? invalidEdit.value : q && a.answers[q.id]
  const completeIssue = q && issue(q, value, a.source, a.answers)
  const feedback = invalidEdit?.message || (attemptedNext && completeIssue)
  function update(next) {
    const message = issue(q, next, a.source, a.answers, false)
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
    heading.current.focus({ preventScroll: true })
    if (window.matchMedia('(max-width: 740px)').matches) {
      heading.current.closest('.card').scrollIntoView({ block: 'start' })
    } else {
      window.scrollTo({ top: 0 })
    }
  }, [current])
  function go(id) {
    moved.current = id !== current
    setCurrent(id)
    setAttemptedNext(false)
    setEditingReview(false)
    setInvalidEdit(null)
  }
  const locked = !!invalidEdit || busy
  const sections = catalog.sections.filter((s) =>
    items.some((i) => s.id === i.section),
  )
  const fallback =
    lang !== 'en' &&
    items.some((q) => !q.label[lang] && !Object.hasOwn(dictionary, q.label.en))
  return (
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
      {current === 'overview' && (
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
          <button
            className="secondary sdf-all-sections"
            disabled={locked}
            onClick={() => go('overview')}
          >
            <ListTree size={18} aria-hidden="true" /> All sections
          </button>
          <div className="sdf-kicker">
            {sectionTitle(
              sections.find((s) => s.id === q.section),
              lang,
              dictionary,
            )}
          </div>
          <small>
            {displayCode(q)} · Card {idx + 1} of {items.length}
            {!q.required && ' · Optional'}
          </small>
          <h2 className="sdf-question-title" ref={heading} tabIndex={-1}>{label(q.label, lang, dictionary)}</h2>
          <QuestionGuidance q={q} lang={lang} />
          <FieldEditor
            {...{ q, value, source: a.source, lang }}
            change={update}
          />
          {feedback && (
            <p className="error" role="alert">
              {feedback}
            </p>
          )}
          {invalidEdit && (
            <button className="text-button" onClick={() => setInvalidEdit(null)}>Discard invalid edit</button>
          )}
          <div className="sdf-actions">
            <button
              className="secondary"
              disabled={locked}
              onClick={() => go(items[idx - 1]?.id || 'overview')}
            >
              {t('previous')}
            </button>
            {!sourceLocked(q, a.source) && (
              <button className="text-button" disabled={busy} onClick={() => {
                enqueue('skip', q.id)
                go(editingReview ? 'review' : items[idx + 1]?.id || 'review')
              }}>
                {invalidEdit ? 'Discard invalid edit and skip' : 'Skip for now'}
              </button>
            )}
            <button
              className="primary"
              disabled={locked}
              onClick={() => {
                if (completeIssue) setAttemptedNext(true)
                else {
                  if (skipped.has(q.id)) enqueue('answer', q.id, value)
                  go(editingReview ? 'review' : items[idx + 1]?.id || 'review')
                }
              }}
            >
              {editingReview || idx === items.length - 1 ? t('review') : t('next')}
            </button>
          </div>
        </article>
      )}
      {current === 'review' && (
        <div className="card sdf-question">
          <button className="secondary sdf-all-sections" onClick={() => go('overview')}>
            <ListTree size={18} aria-hidden="true" /> All sections
          </button>
          <h2 ref={heading} tabIndex={-1}>{t('review')}</h2>
          <ReviewCounts summary={summary} />
          {remaining.length > 0 && (
            <p>{remaining.length} {remaining.length === 1 ? 'card needs' : 'cards need'} attention before you can submit.</p>
          )}
          {summary.skipped.length > 0 && (
            <button className="secondary" onClick={() => { go(summary.skipped[0].id); setEditingReview(true) }}>
              Revisit skipped cards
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
            {remaining.length ? 'Go to an incomplete card' : t('submit')}
          </button>
        </div>
      )}
    </section>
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
  const items = visible(catalog, record.answers, record.source)
  return (
    <div className="sdf-response-list">
      {catalog.sections
        .filter((s) => items.some((q) => q.section === s.id))
        .map((s) => (
          <details key={s.id}>
            <summary>{sectionTitle(s, lang, dictionary)}</summary>
            {items
              .filter((q) => q.section === s.id)
              .map((q) => (
                <article key={q.id}>
                  <strong>
                    {displayCode(q)} · {label(q.label, lang, dictionary)}
                  </strong>
                  {record.skipped?.includes(q.id) && <small className="sdf-skipped">Skipped for now</small>}
                  <div>
                    <AnswerText
                      {...{
                        q,
                        lang,
                        value: record.answers[q.id],
                        source: record.source,
                      }}
                    />
                  </div>
                  {edit && (
                    <button className="text-button" onClick={() => edit(q.id)}>
                      Edit response
                    </button>
                  )}
                </article>
              ))}
          </details>
        ))}
    </div>
  )
}
