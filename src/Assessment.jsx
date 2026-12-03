import React, { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  BarChart3,
  FileUser,
  LayoutGrid,
  Flag,
  Sprout,
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Flower2,
  Landmark,
  ListChecks,
  Save,
  Sparkles,
  Users,
} from 'lucide-react'
import { navigation, sections } from './data/catalog.js'
import { progress, visibleQuestions, isFilled } from './assessment.js'

const icons = [BarChart3, Users, Flower2, Flag, Sprout]
export function Progress({ answers, t }) {
  const { done, total, percent } = progress(answers)
  return (
    <div className="progress">
      <div>
        <b>
          {percent}% {t('done')}
        </b>
        <small>
          {done} / {total} {t('questions')}
        </small>
      </div>
      <progress max="100" value={percent} aria-label="Form completion" />
    </div>
  )
}
export function Assessment({ a, lang, t, busy, save, onSubmit, onProfile }) {
  const items = visibleQuestions(a.answers)
  const [current, setCurrent] = useState(
    () => items.find((q) => !isFilled(a.answers[q.id]))?.id || 'review',
  )
  const [overview, setOverview] = useState(() => !Object.keys(a.answers).length)
  const layout = useRef(null)
  function navigate(id) {
    setCurrent(id)
    setOverview(false)
    if (window.matchMedia('(max-width: 740px)').matches) {
      requestAnimationFrame(() =>
        layout.current?.querySelector('.question-card h2')?.focus(),
      )
    }
  }
  function showOverview() {
    setOverview(true)
    requestAnimationFrame(() =>
      layout.current?.querySelector('.section-nav h2')?.focus(),
    )
  }
  const q = items.find((q) => q.id === current)
  const review = !q
  const [draft, setDraft] = useState('')
  const [textFailed, setTextFailed] = useState(false)
  const send = useRef(save)
  send.current = save
  const stored = q ? a.answers[q.id] || '' : ''
  const dirty = q?.type === 'text' && draft.trim() !== stored
  useEffect(() => {
    setDraft(stored)
    setTextFailed(false)
  }, [current])
  useEffect(() => {
    if (
      !q ||
      q.type !== 'text' ||
      !dirty ||
      !draft.trim() ||
      busy ||
      textFailed
    )
      return
    const timer = setTimeout(async () => {
      if (!(await send.current(q.id, draft.trim()))) setTextFailed(true)
    }, 500)
    return () => clearTimeout(timer)
  }, [current, dirty, draft, busy, textFailed])
  const locked = busy || dirty
  const index = items.findIndex((x) => x.id === current)
  const section = sections.find((s) => s.id === q?.section)
  const sectionItems = items.filter((item) => item.section === q?.section)
  const chapterComplete =
    sectionItems.length > 0 &&
    sectionItems.every((item) => isFilled(a.answers[item.id]))
  function firstInSection(id) {
    const group = items.filter((x) => x.section === id)
    navigate((group.find((x) => !isFilled(a.answers[x.id])) || group[0]).id)
  }
  return (
    <div
      ref={layout}
      className={
        'assessment-layout ' + (overview ? 'show-overview' : 'show-question')
      }
    >
      <aside className="card section-nav">
        <h2 tabIndex={-1}>{navigation.pillars[lang]}</h2>
        <Progress answers={a.answers} t={t} />
        <div className="section-links">
          <button onClick={onProfile} disabled={locked}>
            <FileUser size={20} />
            <span>
              {navigation.profile[lang]}
              <small>
                {t('samithi')} · {t('district')}
              </small>
            </span>
            <CircleCheck size={17} />
          </button>
          {sections.map((s, i) => {
            const group = items.filter((x) => x.section === s.id)
            const done = group.filter((x) => isFilled(a.answers[x.id])).length
            const Icon = icons[i] || BookOpen
            return (
              <button
                className={s.id === q?.section ? 'active' : ''}
                disabled={locked}
                key={s.id}
                onClick={() => firstInSection(s.id)}
              >
                <Icon size={19} />
                <span>
                  {s.label[lang]}
                  <small>
                    {done} / {group.length} {t('questions')}
                  </small>
                </span>
                {done === group.length ? (
                  <CircleCheck size={16} />
                ) : (
                  <ChevronRight size={16} />
                )}
              </button>
            )
          })}
          <button
            className={review ? 'active' : ''}
            onClick={() => navigate('review')}
            disabled={locked}
          >
            <ListChecks size={19} />
            {t('review')}
          </button>
        </div>
      </aside>
      <button
        className="mobile-pillars secondary"
        disabled={locked}
        onClick={showOverview}
      >
        <LayoutGrid size={17} />
        {navigation.pillars[lang]}
      </button>
      {review ? (
        <section className="card question-card">
          <div className="iconBox">
            <ClipboardCheck size={24} />
          </div>
          <h2 tabIndex={-1}>{t('review')}</h2>
          <p className="subtext">{t('reviewHelp')}</p>
          <div className="review-list">
            {sections.map((s) => {
              const group = items.filter((x) => x.section === s.id)
              return (
                <details key={s.id}>
                  <summary>
                    {s.label[lang]}{' '}
                    <small>
                      {group.filter((x) => isFilled(a.answers[x.id])).length}/
                      {group.length}
                    </small>
                  </summary>
                  {group.map((x) => (
                    <button key={x.id} onClick={() => navigate(x.id)}>
                      <span>
                        <small className="topic-label">{x.topic[lang]}</small>
                        {x.label[lang]}
                        <b>
                          {x.options.find((o) => o.id === a.answers[x.id])
                            ?.label[lang] ||
                            a.answers[x.id] ||
                            '—'}
                        </b>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </details>
              )
            })}
          </div>
          <button
            className="primary wide"
            disabled={busy || progress(a.answers).percent !== 100}
            onClick={onSubmit}
          >
            {t('submit')}
          </button>
        </section>
      ) : (
        <section className="card question-card">
          <div className="question-meta">
            <span>
              <Sparkles size={15} /> {section.label[lang]}
            </span>
            <small>
              {sectionItems.findIndex((x) => x.id === q.id) + 1} /{' '}
              {sectionItems.length}
            </small>
          </div>
          <ol className="question-steps" aria-label={section.label[lang]}>
            {sectionItems.map((item, i) => (
              <li
                key={item.id}
                aria-current={item.id === q.id ? 'step' : undefined}
                className={
                  item.id === q.id
                    ? 'current-step'
                    : isFilled(a.answers[item.id])
                      ? 'answered-step'
                      : ''
                }
              >
                <span>
                  {item.id !== q.id && isFilled(a.answers[item.id]) ? (
                    <Check size={13} aria-label={t('saved')} />
                  ) : (
                    i + 1
                  )}
                </span>
              </li>
            ))}
          </ol>
          <div className="topic-label">{q.topic[lang]}</div>
          <h2 tabIndex={-1}>{q.label[lang]}</h2>
          {q.type === 'text' ? (
            <>
              <label className="input-label" htmlFor="text-answer">
                {t('response')}
              </label>
              <textarea
                id="text-answer"
                rows="4"
                maxLength="300"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setTextFailed(false)
                }}
              />
              <small>{draft.length} / 300</small>
              {dirty && !draft.trim() && (
                <p>Enter a response to save this field.</p>
              )}
              {textFailed && (
                <button onClick={() => setTextFailed(false)}>Retry save</button>
              )}
            </>
          ) : q.type === 'select' ? (
            <select
              aria-label={t('response')}
              disabled={busy}
              value={stored}
              onChange={(e) => save(q.id, e.target.value)}
            >
              <option value="" disabled>
                {t('select')}
              </option>
              {q.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label[lang]}
                </option>
              ))}
            </select>
          ) : (
            <div role="group" aria-label={t('response')}>
              {q.type === 'scale' && (
                <input
                  className="score-slider"
                  type="range"
                  aria-label={q.label[lang]}
                  aria-valuetext={
                    q.options.find((o) => o.id === stored)?.label[lang] ||
                    t('select')
                  }
                  min="0"
                  max={q.options.length - 1}
                  step="1"
                  disabled={busy}
                  value={Math.max(
                    0,
                    q.options.findIndex((o) => o.id === stored),
                  )}
                  onChange={(e) =>
                    save(q.id, q.options[Number(e.target.value)].id)
                  }
                />
              )}
              <div className={q.type === 'scale' ? 'scale choices' : 'choices'}>
                {q.options.map((o) => (
                  <button
                    disabled={busy}
                    className={stored === o.id ? 'selected' : ''}
                    aria-pressed={stored === o.id}
                    key={o.id}
                    onClick={() => save(q.id, o.id)}
                  >
                    {q.type !== 'scale' && (
                      <span className="radio">{stored === o.id && <i />}</span>
                    )}
                    {o.label[lang]}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="save-status" aria-live="polite">
            {busy || dirty ? <Save size={15} /> : <CheckCheck size={16} />}{' '}
            {busy ? t('saving') : dirty ? 'Unsaved response' : t('saved')}
          </p>
          {chapterComplete && q.id === sectionItems.at(-1).id && (
            <div className="milestone" role="status">
              <CircleCheck size={19} />
              <strong>
                {section.label[lang]} · 100% {t('done')}
              </strong>
            </div>
          )}
          <div className="question-actions">
            <button
              className="secondary"
              disabled={locked || index <= 0}
              onClick={() => navigate(items[index - 1].id)}
            >
              {t('previous')}
            </button>
            <button
              className="primary"
              disabled={locked || !isFilled(stored)}
              onClick={() => navigate(items[index + 1]?.id || 'review')}
            >
              {items[index + 1] ? t('next') : t('review')}
            </button>
          </div>
          <p className="fine">{t('note')}</p>
        </section>
      )}
    </div>
  )
}
export function Report({ profile, report, lang, t, reload, busy }) {
  const [filter, setFilter] = useState('all')
  const rows = report.filter(
    (row) =>
      filter === 'all' ||
      (filter === 'submitted' ? row.has_submitted : !row.has_submitted),
  )
  return (
    <section className="report" aria-label="District development report">
      <div className="card district-summary">
        <div className="report-title">
          <div>
            <div className="eyebrow">District President</div>
            <h2>{profile.district}</h2>
            <p className="subtext">{profile.state}</p>
          </div>
          <button disabled={busy} className="secondary" onClick={reload}>
            Refresh
          </button>
        </div>
        <div className="report-tools">
          <strong>
            {report.filter((row) => row.has_submitted).length} of{' '}
            {report.length} Samithis submitted
          </strong>
          <label>
            Submission status
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All Samithis</option>
              <option value="submitted">Submitted</option>
              <option value="drafts">Open forms</option>
            </select>
          </label>
        </div>
      </div>
      <div className="samithi-grid">
        {rows.map((row) => (
          <SamithiCard key={row.phone} row={row} lang={lang} t={t} />
        ))}
      </div>
      {!rows.length && (
        <p className="card empty-report" role="status">
          No Samithis match this status.
        </p>
      )}
    </section>
  )
}

function SamithiCard({ row, lang, t }) {
  const { percent } = progress(row.answers)
  const corrections = Object.keys(row.confirmations).filter(
    (k) => row.confirmations[k] === false,
  )
  const status = row.has_submitted
    ? 'Submitted'
    : percent
      ? 'In progress'
      : 'Not started'
  const change =
    row.grade && row.prior_score != null
      ? row.grade.percent - row.prior_score
      : null
  const items = visibleQuestions(row.answers)
  return (
    <article className="card samithi-card" aria-label={row.samithi}>
      <div className="samithi-heading">
        <span className="samithi-icon">
          <Landmark size={21} />
        </span>
        <span
          className={
            'submission-status ' + (row.has_submitted ? 'submitted' : '')
          }
        >
          {status}
        </span>
      </div>
      <h3>{row.samithi}</h3>
      <p className="convenor-name">{row.name} · Convenor</p>
      <Progress answers={row.answers} t={t} />
      <div className="grade-line">
        <span>Demo grade</span>
        <strong>
          {row.grade
            ? row.grade.band + ' · ' + row.grade.percent + '%'
            : 'Pending'}
        </strong>
      </div>
      {corrections.length > 0 && (
        <p className="notice">
          Marked for correction: {corrections.map(t).join(', ')}
        </p>
      )}
      <details className="samithi-disclosure">
        <summary aria-label={'Responses for ' + row.samithi}>
          View responses
          <ChevronRight size={17} />
        </summary>
        <div className="report-detail">
          {!corrections.length && <p>Details marked for correction: None</p>}
          {row.grade && (
            <p>
              {change === null
                ? 'First assessment under this rubric. This score establishes the baseline.'
                : change === 0
                  ? 'Score unchanged since the previous assessment.'
                  : 'Score ' +
                    (change > 0 ? 'increased' : 'decreased') +
                    ' by ' +
                    Math.abs(change) +
                    ' percentage points from the previous assessment (' +
                    row.prior_score +
                    '%).'}
            </p>
          )}
          {sections.map((section) => (
            <details key={section.id}>
              <summary>
                {section.label[lang]}
                {row.grade && <b>{row.grade.sections[section.id]}%</b>}
              </summary>
              {items
                .filter((q) => q.section === section.id)
                .map((q) => (
                  <p key={q.id}>
                    <small className="topic-label">{q.topic[lang]}</small>
                    {q.label[lang]}
                    <b>
                      {q.options.find((o) => o.id === row.answers[q.id])?.label[
                        lang
                      ] ||
                        row.answers[q.id] ||
                        '—'}
                    </b>
                  </p>
                ))}
            </details>
          ))}
        </div>
      </details>
    </article>
  )
}
