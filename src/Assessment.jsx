import React, { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Flower2,
  HeartHandshake,
  Landmark,
  ListChecks,
  Save,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react'
import { sections } from './data/catalog.js'
import { progress, visibleQuestions, isFilled } from './assessment.js'

const icons = [BookOpen, Users, HeartHandshake, Flower2, Shield, Landmark]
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
      <progress max="100" value={percent} aria-label="Assessment completion" />
    </div>
  )
}
export function Assessment({ a, lang, t, busy, save, onSubmit }) {
  const items = visibleQuestions(a.answers)
  const [current, setCurrent] = useState(
    () => items.find((q) => !isFilled(a.answers[q.id]))?.id || 'review',
  )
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
    setCurrent((group.find((x) => !isFilled(a.answers[x.id])) || group[0]).id)
  }
  return (
    <div className="assessment-layout">
      <aside className="card section-nav">
        <h2>{lang === 'en' ? 'Your sections' : t('newTitle')}</h2>
        <Progress answers={a.answers} t={t} />
        <div className="section-links">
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
                <span>{s.label[lang]}</span>
                {done === group.length ? (
                  <CircleCheck size={16} />
                ) : (
                  <small>
                    {done}/{group.length}
                  </small>
                )}
              </button>
            )
          })}
          <button
            className={review ? 'active' : ''}
            onClick={() => setCurrent('review')}
            disabled={locked}
          >
            <ListChecks size={19} />
            {t('review')}
          </button>
        </div>
      </aside>
      {review ? (
        <section className="card question-card">
          <div className="iconBox">
            <ClipboardCheck size={24} />
          </div>
          <h2>{t('review')}</h2>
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
                    <button key={x.id} onClick={() => setCurrent(x.id)}>
                      <span>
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
          <h2>{q.label[lang]}</h2>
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
              onClick={() => setCurrent(items[index - 1].id)}
            >
              {t('previous')}
            </button>
            <button
              className="primary"
              disabled={locked || !isFilled(stored)}
              onClick={() => setCurrent(items[index + 1]?.id || 'review')}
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
  const [selected, setSelected] = useState(null)
  const [filter, setFilter] = useState('all')
  const rows = report.filter(
    (r) =>
      filter === 'all' ||
      (filter === 'submitted' ? r.has_submitted : !r.has_submitted),
  )
  const row = report.find((r) => r.phone === selected)
  const change =
    row?.grade && row.prior_score != null
      ? row.grade.percent - row.prior_score
      : null
  return (
    <section className="card report">
      <div className="report-title">
        <div>
          <div className="eyebrow">District President</div>
          <h2>{profile.district}</h2>
          <p className="subtext">
            {profile.state} · {report.filter((r) => r.has_submitted).length} of{' '}
            {report.length} submitted
          </p>
        </div>
        <button disabled={busy} className="secondary" onClick={reload}>
          Refresh
        </button>
      </div>
      <label className="input-label">
        Submission status{' '}
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All Samithis</option>
          <option value="submitted">Submitted</option>
          <option value="drafts">Open forms</option>
        </select>
      </label>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Samithi</th>
              <th>Progress</th>
              <th>Demo grade</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.phone}>
                <td>
                  <strong>{r.samithi}</strong>
                  <small>{r.name}</small>
                </td>
                <td>
                  {r.has_submitted
                    ? 'Submitted'
                    : progress(r.answers).percent + '%'}
                </td>
                <td>{r.grade?.band || 'Pending'}</td>
                <td>
                  <button
                    className="text-button"
                    onClick={() => setSelected(r.phone)}
                  >
                    View
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>No Samithis match this status.</p>}
      </div>
      {row && (
        <div className="report-detail">
          <h3>
            {row.samithi} · {row.name}
          </h3>
          <p>
            Details marked for correction:{' '}
            {Object.keys(row.confirmations)
              .filter((k) => row.confirmations[k] === false)
              .join(', ') || 'None'}
          </p>
          {row.grade && (
            <div>
              <p>
                <b>
                  {row.grade.band} · {row.grade.percent}%
                </b>
                Demo rubric v1
              </p>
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
            </div>
          )}
          {sections.map((s) => (
            <details key={s.id}>
              <summary>
                {s.label[lang]}{' '}
                {row.grade && <small>{row.grade.sections[s.id]}%</small>}
              </summary>
              {visibleQuestions(row.answers)
                .filter((q) => q.section === s.id)
                .map((q) => (
                  <p key={q.id}>
                    {q.label[lang]}{' '}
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
      )}
    </section>
  )
}
