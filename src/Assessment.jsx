import { displayCode } from './data/definition-codes.js'
import { QuestionLanguage, useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  CircleCheck,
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
import { issue, label, progress, sectionTitle } from './framework.js'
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
export function Assessment({
  a,
  catalog,
  lang,
  t,
  busy,
  save,
  onSubmit,
  onProfile,
  onDirty,
}) {
  const dictionary = useQuestionDictionary()
  const { items, done, percent } = progress(catalog, a.answers, a.source),
    doneIds = new Set(done.map((q) => q.id))
  const last = items.findIndex((q) => q.id === a.cursor)
  const first =
    [
      ...items.slice(Math.max(0, last)),
      ...items.slice(0, Math.max(0, last)),
    ].find((q) => !doneIds.has(q.id))?.id || 'review'
  const [current, setCurrent] = useState(() =>
    Object.keys(a.edits).length || a.unit.phone === '9000000102'
      ? first
      : 'overview',
  )
  const q = items.find((q) => q.id === current),
    idx = items.indexOf(q)
  const [draft, setDraft] = useState(),
    [dirty, setDirty] = useState(false),
    [failed, setFailed] = useState(false),
    [attemptedNext, setAttemptedNext] = useState(false),
    [editingReview, setEditingReview] = useState(false)
  const seq = useRef(0),
    timer = useRef(),
    sent = useRef(false),
    saveRef = useRef(save)
  const heading = useRef(null)
  const moved = useRef(false)
  saveRef.current = save
  const stored = q && a.answers[q.id],
    value = dirty ? draft : stored
  const problem = q && issue(q, value, a.source, a.answers, false)
  const completeIssue = q && issue(q, value, a.source, a.answers)
  const feedback = problem || (attemptedNext && completeIssue)
  function update(v) {
    seq.current++
    setDraft(v)
    setDirty(true)
    setFailed(false)
  }
  useEffect(() => {
    if (!dirty || busy || failed || problem || !q || sent.current) return
    const snapshot = seq.current
    timer.current = setTimeout(async () => {
      sent.current = true
      const ok = await saveRef.current(q.id, draft)
      sent.current = false
      if (seq.current === snapshot) {
        if (ok) setDirty(false)
        else setFailed(true)
      }
    }, 350)
    return () => clearTimeout(timer.current)
  }, [dirty, draft, busy, failed, problem, q?.id])
  useEffect(() => {
    onDirty(dirty)
    return () => onDirty(false)
  }, [dirty, onDirty])
  useEffect(() => {
    if (!dirty) return
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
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
    setDirty(false)
    setFailed(false)
  }
  const locked = dirty || busy
  const sections = catalog.sections.filter((s) =>
    items.some((i) => s.id === i.section),
  )
  const fallback =
    lang !== 'en' &&
    items.some((q) => !q.label[lang] && !Object.hasOwn(dictionary, q.label.en))
  return (
    <section className="sdf-flow">
      <div className="card sdf-top">
        <div>
          <strong>Overall progress</strong>
          <span>
            {percent}% {t('done')}
          </span>
        </div>
        <progress aria-label="Overall progress" value={percent} max="100" />
        <small>
          {done.length} / {items.length} cards complete · Framework v{a.version}{' '}
          · {a.source.provider}
        </small>
        <small>
          Reporting period · {a.source.period.from} – {a.source.period.to}
        </small>
        {a.source.status === 'unlinked' && (
          <small>
            Ask your administrator to link this unit to its Sai Connect Samithi ID to load its data.
          </small>
        )}
        {fallback && (
          <small>English appears wherever a translation is pending.</small>
        )}
      </div>
      {current === 'overview' && (
        <div className="card section-nav sdf-nav">
          <h2 ref={heading} tabIndex={-1}>Your framework</h2>
          <button className="primary" onClick={() => go(first)}>
            {first === 'review' ? t('review') : 'Continue form'}
          </button>
          <div className="section-links">
            <button onClick={onProfile}>
              <CircleCheck />
              <span>
                Verified unit details<small>{a.unit.samithi}</small>
              </span>
              <ChevronRight />
            </button>
            {sections.map((s, i) => {
              const group = items.filter((q) => q.section === s.id),
                count = group.filter((q) => doneIds.has(q.id)).length,
                Icon = icons[i] || BookOpen
              return (
                <button
                  key={s.id}
                  onClick={() =>
                    go((group.find((q) => !doneIds.has(q.id)) || group[0]).id)
                  }
                >
                  <Icon />
                  <span>
                    {sectionTitle(s, lang, dictionary)}
                    <small>
                      {count} of {group.length} cards complete
                    </small>
                  </span>
                  {count === group.length ? <Check /> : <ChevronRight />}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {q && (
        <article className="card sdf-question" key={q.id}>
          <button
            className="back"
            disabled={locked}
            onClick={() => go('overview')}
          >
            ‹ All sections
          </button>
          <div className="sdf-kicker">
            {sectionTitle(
              sections.find((s) => s.id === q.section),
              lang,
              dictionary,
            )}{' '}
            · {displayCode(q)}
          </div>
          <small>
            Card {idx + 1} of {items.length}
            {!q.required && ' · Optional'}
          </small>
          <h2 ref={heading} tabIndex={-1}>{label(q.label, lang, dictionary)}</h2>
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
          <small aria-live="polite">
            {failed
              ? 'Save failed. Your edit is still here.'
              : problem
                ? 'Edit the highlighted response to save.'
                : dirty || busy
                  ? t('saving')
                  : stored !== undefined || a.edits[q.id]
                    ? t('saved')
                    : ''}
          </small>
          {failed && (
            <button className="secondary" onClick={() => setFailed(false)}>
              Retry save
            </button>
          )}
          {dirty && !busy && (failed || problem) && (
            <button
              className="text-button"
              onClick={() => {
                setDirty(false)
                setFailed(false)
              }}
            >
              Discard unsaved edit
            </button>
          )}
          <div className="sdf-actions">
            <button
              className="secondary"
              disabled={locked}
              onClick={() => go(items[idx - 1]?.id || 'overview')}
            >
              {t('previous')}
            </button>
            <button
              className="primary"
              disabled={locked}
              onClick={() => {
                if (completeIssue) setAttemptedNext(true)
                else go(editingReview ? 'review' : items[idx + 1]?.id || 'review')
              }}
            >
              {editingReview || idx === items.length - 1 ? t('review') : t('next')}
            </button>
          </div>
        </article>
      )}
      {current === 'review' && (
        <div className="card sdf-question">
          <button className="back" onClick={() => go('overview')}>
            ‹ All sections
          </button>
          <h2 ref={heading} tabIndex={-1}>{t('review')}</h2>
          <ResponseContent
            {...{ catalog, record: a, lang }}
            edit={(id) => {
              go(id)
              setEditingReview(true)
            }}
          />
          <button
            className="primary wide"
            disabled={busy}
            onClick={first === 'review' ? onSubmit : () => go(first)}
          >
            {first === 'review' ? t('submit') : t('continue')}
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
  const { items } = progress(catalog, record.answers, record.source)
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
