import React, { useState } from 'react'
import { ResponseList } from './Assessment.jsx'
import { api } from './api.js'

function group(rows, key) {
  const groups = new Map()
  for (const row of rows) {
    const { id, name } = row[key]
    if (!groups.has(id)) groups.set(id, { id, name, rows: [] })
    groups.get(id).rows.push(row)
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))
}
export function SubmissionHistory({ state, lang }) {
  const [opened, setOpened] = useState(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false)
  const [tracking, setTracking] = useState(false)
  async function view(row) {
    setError('')
    setLoading(true)
    try {
      setOpened({
        ...(await api('submissionDetail', { assessmentId: row.assessmentId })),
        row,
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  function branch(rows, levels) {
    if (!levels.length)
      return rows.map((row) => (
        <article key={row.assessmentId} className="fa-record">
          <div className="fa-record-info">
            <b>{row.cycleName}</b>
            <small>
              {row.dateFrom} – {row.dateTo}
            </small>
            {tracking && (
              <small>
                {row.trackerStatus.toLowerCase().replaceAll('_', ' ')}
              </small>
            )}
            {row.submittedAt && (
              <small>
                At submission · {row.originalState} · {row.originalDistrict} ·{' '}
                {row.originalUnit}
              </small>
            )}
          </div>
          {row.submittedAt && (
            <button
              className="fa-action"
              disabled={loading}
              onClick={() => view(row)}
            >
              View responses
            </button>
          )}
        </article>
      ))
    const [key, ...rest] = levels
    return group(rows, key).map((g) => (
      <details key={g.id} className="submission-branch">
        <summary>
          {g.name}{' '}
          <small>
            {g.rows.length}{' '}
            {tracking
              ? g.rows.length === 1
                ? 'assessment'
                : 'assessments'
              : g.rows.length === 1
                ? 'submission'
                : 'submissions'}
          </small>
        </summary>
        {branch(g.rows, rest)}
      </details>
    ))
  }
  return (
    <section
      className="card submission-history"
      aria-label="Submission history"
    >
      {error && <p role="alert">{error}</p>}
      {opened ? (
        <>
          <button className="text-button" onClick={() => setOpened(null)}>
            Back to submissions
          </button>
          <h2>{opened.row.unit.name}</h2>
          <p>
            {opened.row.cycleName} · {opened.row.dateFrom} – {opened.row.dateTo}
          </p>
          <ResponseList
            record={opened.record}
            catalog={opened.catalog}
            lang={lang}
          />
        </>
      ) : (
        <>
          <nav className="fa-tabs" aria-label="Submissions">
            <button aria-pressed={!tracking} onClick={() => setTracking(false)}>
              Submission history
            </button>
            <button aria-pressed={tracking} onClick={() => setTracking(true)}>
              Submission tracker
            </button>
          </nav>
          <h2>{tracking ? 'Submission tracker' : 'Submission history'}</h2>
          <p>{state.scopeLabel}</p>
          {!(tracking ? state.tracker : state.submissions).length ? (
            <p>
              {tracking
                ? 'No participating units in your current scope.'
                : 'No submitted questionnaires in your current scope.'}
            </p>
          ) : (
            branch(
              tracking ? state.tracker : state.submissions,
              state.groupLevels,
            )
          )}
        </>
      )}
    </section>
  )
}
