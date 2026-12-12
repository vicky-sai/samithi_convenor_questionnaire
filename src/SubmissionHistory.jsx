import React, { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  FileText,
  Globe2,
  Map as MapIcon,
  MapPin,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { api } from './api.js'
import { SidePanel } from './SidePanel.jsx'
import { SubmissionReader } from './SubmissionReader.jsx'
import { cycleStatusLabel } from './data/cycle-dates.js'
import './submission-tracker.css'

import { categoryName, categoryPlural } from './data/tracker-category.js'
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
        {/* Unit cycles list Samithis and Bhajan Mandalis; a district, state or national cycle lists its level. */}
        {(Object.keys(categories).length
          ? Object.keys(categories)
          : ['samithi', 'bhajan-mandali']
        ).map((key) => {
          const name = categoryPlural(key)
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
const levels = {
  national: { label: 'National', icon: Globe2 },
  state: { label: 'State', icon: MapIcon },
  district: { label: 'District', icon: MapPin },
}
function Branch({ nodes, depth = 0, onView, onReopen, expandMatches, treeRef, selection, onToggle }) {
  return (
    <div className={'st-tree st-depth-' + depth} ref={treeRef}>
      {nodes.map((node) => {
        const level = levels[node.level]
        const Icon = level?.icon
        return node.children ? (
          <details
            key={node.level + ':' + node.id}
            data-level={node.level}
            open={
              depth === 0 || nodes.length === 1 || expandMatches || undefined
            }
          >
            <summary>
              <ChevronRight
                className="st-chevron"
                size={15}
                aria-hidden="true"
              />
              <span className="st-level-icon">
                <Icon size={17} aria-hidden="true" />
              </span>
              <span className="st-node-name">
                <strong>{node.name}</strong>
                <small>{level.label}</small>
              </span>
              <span className="st-node-count">
                {node.submitted} / {node.required} submitted
              </span>
              <span className="st-node-percent">{node.percent}%</span>
            </summary>
            <Branch
              nodes={node.children}
              depth={depth + 1}
              selection={selection}
              onToggle={onToggle}
              onView={onView}
              onReopen={onReopen}
              expandMatches={expandMatches}
            />
          </details>
        ) : (
          <div key={node.id} className="st-unit">
            <div className="st-unit-info">
              {selection && node.assessmentId && node.status === 'Submitted' ? (
                <label className="st-unit-choice">
                  <input type="checkbox" aria-label={node.name} checked={selection.has(node.assessmentId)} onChange={() => onToggle(node)} />
                  <span className="st-unit-text"><strong>{node.name}</strong><small>{categoryName(node.category)}</small></span>
                </label>
              ) : (
                <span className="st-unit-text"><strong>{node.name}</strong><small>{categoryName(node.category)}</small></span>
              )}
            </div>
            <Status value={node.status} />
            {node.assessmentId && (
              <div className="st-unit-actions">
                {onView && node.answersHidden && <small>Answers not shown at your level</small>}
                {onView && !node.answersHidden && (
                  <button className="st-link" onClick={event => onView(node.assessmentId, event.currentTarget)}>
                    {node.status === 'Submitted' ? 'View submission' : 'View previous submission'}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                )}
                {onReopen && node.status === 'Submitted' && (
                  <button className="st-link" aria-label={'Reopen submission for ' + node.name} onClick={() => onReopen(node)}>
                    Reopen
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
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

function submittedUnits(nodes) {
  return nodes.flatMap(node => node.children ? submittedUnits(node.children)
    : node.assessmentId && node.status === 'Submitted' ? [node] : [])
}

export function CycleTracker({ cycle, onBack, lang = 'en', canReopen = false, canRead = true, onChanged }) {
  const filterId = useId()
  const treeRef = useRef(null)
  const [exportProgress, setExportProgress] = useState('')
  async function exportCycle() {
    setExportProgress('Preparing workbook…')
    setNotice('')
    try {
      const {revisions} = await api('workbookRevisions',{cycleId:cycle.id})
      if (!revisions.length) { setNotice('No submitted revisions to export.'); return }
      const {submissionSheets,appendSubmission,downloadWorkbook} = await import('./submission-workbook.js')
      const sheets = submissionSheets()
      for (const [index, revision] of revisions.entries()) {
        setExportProgress('Exporting submission '+(index+1)+' of '+revisions.length)
        const detail = await api('submissionDetail',{cycleId:cycle.id,...revision,output:'workbook'})
        appendSubmission(sheets,detail)
      }
      downloadWorkbook(sheets,cycle.name+' - submissions')
    } catch(e) { setNotice(e.message) } finally { setExportProgress('') }
  }
  const [treeLevel, setTreeLevel] = useState('all')
  function setBranchesOpen(open) {
    const tree = treeRef.current
    for (const branch of tree.querySelectorAll('details[data-level]')) {
      if (treeLevel !== 'all' && branch.dataset.level !== treeLevel) continue
      branch.open = open
      if (open && treeLevel !== 'all') {
        let parent = branch.parentElement.closest('details')
        while (parent && tree.contains(parent)) {
          parent.open = true
          parent = parent.parentElement.closest('details')
        }
      }
    }
  }
  const returnFocus = useRef(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, updateFilters] = useState(emptyFilters),
    [result, setResult] = useState(null),
    [error, setError] = useState(''),
    [assessment, setAssessment] = useState(null),
    [attempt, retry] = useState(0)
  const [selection, setSelection] = useState(null)
  const [reopenTargets, setReopenTargets] = useState(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [notice, setNotice] = useState('')
  function setFilters(next) {
    updateFilters(next)
    setSelection(current => current && new Map())
    setNotice('')
  }
  function toggleUnit(unit) {
    setSelection(current => {
      const next = new Map(current)
      if (next.has(unit.assessmentId)) next.delete(unit.assessmentId)
      else next.set(unit.assessmentId, unit)
      return next
    })
  }
  function confirmReopen(units) {
    setSaveError('')
    setReason('')
    setReopenTargets(units)
  }
  async function reopen(event) {
    event.preventDefault()
    if (saving || !reopenTargets?.length || !reason.trim()) return
    setSaving(true)
    setSaveError('')
    try {
      const { reopened } = await api('reopenSubmissions', {
        cycleId: cycle.id, reason,
        selections: reopenTargets.map(({ assessmentId, revision }) => ({ assessmentId, revision })),
      })
      setNotice(reopened + (reopened === 1 ? ' submission reopened.' : ' submissions reopened.'))
      setReopenTargets(null)
      setSelection(current => {
        if (!current) return null
        const remaining = new Map(current)
        for (const unit of reopenTargets) remaining.delete(unit.assessmentId)
        return remaining.size ? remaining : null
      })
      setReason('')
      setResult(null)
      retry(n => n + 1)
      await onChanged?.()
    } catch (e) {
      setSaveError(e.message)
      if ([403, 404, 409].includes(e.status)) {
        setReopenTargets(null)
        setSelection(null)
        setResult(null)
        retry(n => n + 1)
      }
    } finally {
      setSaving(false)
    }
  }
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
  const data = result?.data,
    loading = filters !== result?.filters
  const filterCount = ['state', 'district', 'category', 'status'].filter(
    (key) => filters[key],
  ).length
  const narrowed = Boolean(filterCount || filters.search.trim())
  const dates = new Intl.DateTimeFormat(lang, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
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
    <>
      {assessment && (
        <SubmissionReader
          assessmentId={assessment}
          cycleId={cycle.id}
          lang={lang}
          onBack={() => {
            setAssessment(null)
            requestAnimationFrame(() => returnFocus.current?.focus())
          }}
        />
      )}
      <section className="st-panel st-tracker" hidden={Boolean(assessment)}>
        <button className="st-link st-back" onClick={onBack}>
          <ArrowLeft size={16} />
          Assessment cycles
        </button>
        <header className="st-cycle-heading">
          <h2>{cycle.name}</h2>
          {data?.canWorkbook && <button className="st-action" disabled={!!exportProgress} onClick={exportCycle}>Download all submissions (Excel)</button>}
          {exportProgress && <small role="status">{exportProgress}</small>}
          <p>
            <CalendarDays size={15} aria-hidden="true" />
            {dates.formatRange(
              new Date(cycle.dateFrom),
              new Date(cycle.dateTo),
            )}
          </p>
          {cycle.deactivated && <p role="note">This cycle is deactivated. Its submissions are read-only and are left out of question assessment and progress figures.</p>}
        </header>
        {data && !error && (
          <dl
            className="st-metrics"
            aria-label={
              narrowed ? 'Filtered submission progress' : 'Submission progress'
            }
          >
            {[
              [narrowed ? 'Matching units' : 'Required', data.summary.required],
              ['Submitted', data.summary.submitted],
              ['Pending', data.summary.pending],
            ].map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{loading ? '…' : count}</dd>
              </div>
            ))}
            <div className="st-completion">
              <dt>Completion</dt>
              <dd>
                {loading ? '…' : data.summary.percent + '%'}
                <span className="st-meter" aria-hidden="true">
                  <i
                    style={{
                      width: (loading ? 0 : data.summary.percent) + '%',
                    }}
                  />
                </span>
              </dd>
            </div>
          </dl>
        )}
        <div className="st-toolbar">
          <h3>Organisational units</h3>
          <label className="st-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Unit name"
              value={filters.search}
              placeholder="Search by unit name"
              onChange={(e) =>
                setFilters({ ...filters, search: e.target.value })
              }
            />
          </label>
          <button
            className="st-action st-filter-button"
            aria-expanded={filtersOpen}
            aria-controls={filterId}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            Filters{filterCount > 0 && <span>{filterCount}</span>}
          </button>
        </div>
        <div id={filterId} className="st-filters" hidden={!filtersOpen}>
          {data?.levels.includes('state') && select('state', 'State', data.states)}
          {(!data || data.levels.includes('district')) &&
            select('district', 'District', data?.districts || [])}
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
        </div>
        {narrowed && (
          <div className="st-applied">
            <span>
              {[
                filters.search.trim() && `“${filters.search.trim()}”`,
                data?.states.find((s) => String(s.id) === filters.state)?.name,
                data?.districts.find((d) => String(d.id) === filters.district)
                  ?.name,
                filters.category && categoryName(filters.category),
                filters.status,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <button
              className="st-link"
              onClick={() => setFilters(emptyFilters)}
            >
              Clear filters
            </button>
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        {saveError && !reopenTargets && <p role="alert">{saveError}</p>}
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
            {data.tree.length ? (
              <>
                <div
                  className="st-level-actions"
                  role="group"
                  aria-label="Hierarchy controls"
                >
                  <select
                    aria-label="Hierarchy level"
                    value={treeLevel}
                    onChange={(e) => setTreeLevel(e.target.value)}
                  >
                    <option value="all">All levels</option>
                    {data.levels.map((level) => (
                      <option key={level} value={level}>
                        {levels[level].label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="st-link"
                    onClick={() => setBranchesOpen(true)}
                  >
                    Expand all
                  </button>
                  <button
                    type="button"
                    className="st-link"
                    onClick={() => setBranchesOpen(false)}
                  >
                    Collapse all
                  </button>
                </div>
                {canReopen && cycle.writable && data.summary.submitted > 0 && (
                  <div className="st-reopen-actions" role="group" aria-label="Reopen submissions">
                    {selection ? (
                      <>
                        <button className="st-link" onClick={() => {
                          const matches = submittedUnits(data.tree)
                          setSelection(new Map(matches.map(unit => [unit.assessmentId, unit])))
                        }}>
                          Select all {data.summary.submitted} matching {data.summary.submitted === 1 ? 'submission' : 'submissions'}
                        </button>
                        <button className="st-action" disabled={!selection.size} onClick={() => confirmReopen([...selection.values()])}>
                          Reopen selected ({selection.size})
                        </button>
                        <button className="st-link" onClick={() => {
                          setSelection(null)
                          setReason('')
                        }}>Cancel selection</button>
                      </>
                    ) : (
                      <button className="st-action" onClick={() => {
                        setNotice('')
                        setSaveError('')
                        setSelection(new Map())
                      }}>Reopen submissions</button>
                    )}
                  </div>
                )}
                <Branch
                  treeRef={treeRef}
                  nodes={data.tree}
                  selection={selection}
                  onToggle={toggleUnit}
                  onReopen={canReopen && cycle.writable && (unit => confirmReopen([unit]))}
                  onView={canRead && ((id, button) => {
                    returnFocus.current = button
                    setAssessment(id)
                  })}
                  expandMatches={narrowed}
                />
              </>
            ) : (
              <p className="st-empty" role="status">
                {narrowed
                  ? 'No units match your search and filters.'
                  : 'No covered units in your jurisdiction for this cycle.'}
              </p>
            )}
          </>
        )}
      </section>
      {reopenTargets && (
        <SidePanel title={reopenTargets.length === 1 ? 'Reopen submission' : 'Reopen selected submissions'} onClose={() => !saving && setReopenTargets(null)}>
          <form onSubmit={reopen} aria-busy={saving}>
            <div className="fa-dialog-body fa-stack">
              <p>{cycle.name} · {reopenTargets.length} selected</p>
              <ul className="st-reopen-units">{reopenTargets.map(unit => <li key={unit.assessmentId}>{unit.name}</li>)}</ul>
              <p>{reopenTargets.length === 1
                ? 'The convenor can edit and submit again. The previous submitted revision remains available.'
                : 'The convenors can edit and submit again. The previous submitted revisions remain available.'}</p>
              <label className="fa-field">Reason for reopening
                <textarea required maxLength={2000} disabled={saving} value={reason} onChange={e => setReason(e.target.value)} />
              </label>
              {reopenTargets.length > 1 && <small>The same reason is recorded for each selected submission.</small>}
              {saveError && <p className="fa-error" role="alert">{saveError}</p>}
            </div>
            <div className="fa-dialog-foot">
              <button type="button" className="fa-action" disabled={saving} onClick={() => setReopenTargets(null)}>Cancel</button>
              <button className="fa-action accent" disabled={saving || !reason.trim()}>{saving ? 'Reopening…' : 'Confirm reopen'}</button>
            </div>
          </form>
        </SidePanel>
      )}
    </>
  )
}

export function SubmissionHistory({ state, lang, onChanged, onLegacy, onViewerScope }) {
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
        if (!current) return
        setCards(r.cards)
        if (r.jurisdictions) onViewerScope?.(state.accessMode, r)
      },
      (e) => {
        if (current) setError(e.message)
      },
    )
    return () => {
      current = false
    }
  }, [state.cards, state.accessMode, onViewerScope, attempt])
  if (cycle)
    return (
      <CycleTracker
        key={cycle.id}
        cycle={state.cycles?.find(c => c.id === cycle.id) || cycle}
        canReopen={Boolean(state.rights?.includes('reopen'))}
        canRead={Boolean(state.canReadSubmissions || state.rights?.includes('responses'))}
        onChanged={onChanged}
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
                {c.dateFrom} – {c.dateTo} · {cycleStatusLabel(c.status)}{c.deactivated && ' · Deactivated'}
              </small>
              {c.deactivated ? <small>Submissions are read-only and are not counted.</small> : <CycleStats categories={c.categories} />}
              <button className="st-action" onClick={() => setCycle(c)}>
                <FileText size={15} />
                View Submissions
              </button>
            </article>
          ))}
        </div>
      )}
      {onLegacy && <button className="st-link" onClick={onLegacy}>Submissions from cycles without a snapshot</button>}
    </section>
  )
}
