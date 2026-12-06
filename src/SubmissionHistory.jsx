import React, { useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, FileText, Search } from 'lucide-react'
import { api } from './api.js'
import { SubmissionReader } from './SubmissionReader.jsx'
import { cycleStatusLabel } from './data/cycle-dates.js'
import './submission-tracker.css'

import { categoryName } from './data/tracker-category.js'
const zero = { required: 0, submitted: 0, pending: 0, percent: 0 }
export function CycleStats({ categories = {} }) {
  return (
    <table className="st-stats">
      <caption className="sr-only">
        Submission progress by unit category
      </caption>
      <thead>
        <tr>
          <th scope="col">Units</th>
          {['Required', 'Submitted', 'Pending', 'Complete'].map((k) => (
            <th scope="col" key={k}>
              {k}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[
          ['samithi', 'Samithis'],
          ['bhajan-mandali', 'Bhajan Mandalis'],
        ].map(([key, name]) => {
          const c = categories[key] || zero
          return (
            <tr key={key}>
              <th scope="row">{name}</th>
              <td>{c.required}</td>
              <td>{c.submitted}</td>
              <td>{c.pending}</td>
              <td>{c.percent}%</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
function Status({ value }) {
  return (
    <span
      className={'st-status st-' + value.toLowerCase().replaceAll(' ', '-')}
    >
      {value}
    </span>
  )
}
function Branch({ nodes, depth = 0, onView }) {
  return (
    <div className={'st-tree st-depth-' + depth}>
      {nodes.map((node) =>
        node.children ? (
          <details key={node.id} open={depth === 0 || undefined}>
            <summary>
              <ChevronRight size={16} />
              <strong>{node.name}</strong>
              <small>
                {node.submitted} / {node.required} submitted · {node.percent}%
              </small>
            </summary>
            <Branch nodes={node.children} depth={depth + 1} onView={onView} />
          </details>
        ) : (
          <div key={node.id} className="st-unit">
            <div>
              <strong>{node.name}</strong>
              <small>{categoryName(node.category)}</small>
            </div>
            <Status value={node.status} />
            {node.assessmentId && (
              <button
                className="st-link"
                onClick={() => onView(node.assessmentId)}
              >
                {node.status === 'Submitted'
                  ? 'View submission'
                  : 'View previous submission'}
              </button>
            )}
          </div>
        ),
      )}
    </div>
  )
}
const emptyFilters = {
  state: '',
  district: '',
  category: '',
  status: '',
  search: '',
}

export function CycleTracker({ cycle, onBack, lang = 'en' }) {
  const [filters, setFilters] = useState(emptyFilters),
    [result, setResult] = useState(null),
    [error, setError] = useState(''),
    [assessment, setAssessment] = useState(null),
    [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    setError('')
    const timer = setTimeout(
      () => {
        api('cycleTracker', { cycleId: cycle.id, filters }).then(
          (data) => {
            if (current) setResult({ filters, data })
          },
          (e) => {
            if (current) setError(e.message)
          },
        )
      },
      filters.search ? 160 : 0,
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [cycle.id, filters, attempt])
  if (assessment)
    return (
      <SubmissionReader
        assessmentId={assessment}
        cycleId={cycle.id}
        lang={lang}
        onBack={() => setAssessment(null)}
      />
    )
  const data = result?.data,
    loading = filters !== result?.filters
  const select = (key, name, items) => (
    <label>
      {name}
      <select
        aria-label={name}
        value={filters[key]}
        onChange={(e) =>
          setFilters({
            ...filters,
            [key]: e.target.value,
            ...(key === 'state'
              ? { district: '', category: '' }
              : key === 'district'
                ? { category: '' }
                : {}),
          })
        }
      >
        <option value="">
          All{' '}
          {name === 'Status'
            ? 'statuses'
            : name === 'Category'
              ? 'categories'
              : name.toLowerCase() + 's'}
        </option>
        {items.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <section className="st-panel">
      <button className="st-link st-back" onClick={onBack}>
        <ArrowLeft size={16} />
        Assessment cycles
      </button>
      <header>
        <h2>{cycle.name}</h2>
        <p>
          {cycle.dateFrom} – {cycle.dateTo}
        </p>
      </header>
      <div className="st-filters">
        <label className="st-search">
          <span>
            <Search size={14} /> Unit name
          </span>
          <input
            type="search"
            value={filters.search}
            placeholder="Search units"
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          />
        </label>
        {select('state', 'State', data?.states || [])}
        {select('district', 'District', data?.districts || [])}
        {select(
          'category',
          'Category',
          (data?.categories || []).map((id) => ({
            id,
            name: categoryName(id),
          })),
        )}
        {select(
          'status',
          'Status',
          ['Not Started', 'In Progress', 'Submitted'].map((id) => ({
            id,
            name: id,
          })),
        )}
        {Object.values(filters).some(Boolean) && (
          <button className="st-link" onClick={() => setFilters(emptyFilters)}>
            Clear filters
          </button>
        )}
      </div>
      {error ? (
        <p role="alert">
          {error}{' '}
          <button className="st-link" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : loading ? (
        <p role="status">Loading units…</p>
      ) : (
        <>
          <p className="st-totals" aria-live="polite">
            {data.summary.submitted} of {data.summary.required} submitted ·{' '}
            {data.summary.pending} pending · {data.summary.percent}% complete
          </p>
          {data.tree.length ? (
            <Branch nodes={data.tree} onView={setAssessment} />
          ) : (
            <p>No covered units match this selection in your jurisdiction.</p>
          )}
        </>
      )}
    </section>
  )
}

export function SubmissionHistory({ state, lang }) {
  const [cycle, setCycle] = useState(null),
    [cards, setCards] = useState(state.cards),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0)
  useEffect(() => {
    if (state.cards) {
      setCards(state.cards)
      return
    }
    let current = true
    setError('')
    api('trackerCycles').then(
      (r) => {
        if (current) setCards(r.cards)
      },
      (e) => {
        if (current) setError(e.message)
      },
    )
    return () => {
      current = false
    }
  }, [state.cards, attempt])
  if (cycle)
    return (
      <CycleTracker
        key={cycle.id}
        cycle={cycle}
        lang={lang}
        onBack={() => setCycle(null)}
      />
    )
  return (
    <section className="st-panel">
      <header>
        <h2>Submission tracker</h2>
        {state.scopeLabel && <p>{state.scopeLabel}</p>}
      </header>
      {error ? (
        <p role="alert">
          {error}{' '}
          <button className="st-link" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : !cards ? (
        <p role="status">Loading assessment cycles…</p>
      ) : !cards.length ? (
        <p>No confirmed assessment coverage in your jurisdiction.</p>
      ) : (
        <div className="st-cards">
          {cards.map((c) => (
            <article className="st-card" key={c.id}>
              <h3>{c.name}</h3>
              <small>
                {c.dateFrom} – {c.dateTo} · {cycleStatusLabel(c.status)}
              </small>
              <CycleStats categories={c.categories} />
              <button className="st-action" onClick={() => setCycle(c)}>
                <FileText size={15} />
                View Submissions
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
