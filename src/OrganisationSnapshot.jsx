import { useConfirmation } from './Confirmation.jsx'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Camera,
  ArrowLeft,
  Link2,
  Trash2,
  Archive,
  ArchiveRestore,
} from 'lucide-react'

import { cycleStatusLabel } from './data/cycle-dates.js'
import { eligible, coverageTree } from './data/organisation-coverage.js'
import { levelCount, levelNoun } from './data/admin-levels.js'

const categories = { samithi: 'Samithis', 'bhajan-mandali': 'Bhajan Mandalis' }
function Check({ label, selected, total, change, disabled }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current.indeterminate = selected > 0 && selected < total
  }, [selected, total])
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={total > 0 && selected === total}
      disabled={disabled || !total}
      onChange={(e) => change(e.target.checked)}
    />
  )
}
function Changes({ rows }) {
  return rows.length ? (
    <ul>
      {rows.map((r, i) => (
        <li key={i}>
          <strong>{r.name}</strong> · {r.attribute}
          {' · '}
          {r.before ?? r.beforeValue ?? '—'} → {r.after ?? r.afterValue ?? '—'}
        </li>
      ))}
    </ul>
  ) : (
    <p>No changes.</p>
  )
}
const emptyFilter = {
  name: '',
  state: '',
  district: '',
  category: '',
  included: '',
}
function branchSummary(kind, counts) {
  const parts = []
  function add(n, singular, plural) {
    parts.push(n + ' ' + (n === 1 ? singular : plural))
  }
  if (kind === 'national') add(counts.state, 'state', 'states')
  if (kind !== 'district') add(counts.district, 'district', 'districts')
  add(counts.samithi, 'Samithi', 'Samithis')
  add(counts['bhajan-mandali'], 'Bhajan Mandali', 'Bhajan Mandalis')
  add(counts.samithi + counts['bhajan-mandali'], 'total unit', 'total units')
  return parts.join(' · ')
}
function Hierarchy({
  rows,
  selected,
  toggle,
  editable,
  busy,
  preview = false,
  level: participant = 'unit',
}) {
  const [filter, setFilter] = useState(emptyFilter)
  const [level, setLevel] = useState('all')
  const [expanded, setExpanded] = useState(
    () =>
      new Set(
        rows
          .filter(
            (r) =>
              r.kind !== 'unit' && (r.kind === 'national' || rows.length <= 80),
          )
          .map((r) => r.unitId),
      ),
  )
  const tree = useMemo(
    () => coverageTree(rows, filter, selected, participant),
    [rows, filter, selected, participant],
  )
  const filtered = Object.values(filter).some(Boolean)
  const counts = useMemo(() => {
    const totals = {
      national: 0,
      state: 0,
      district: 0,
      samithi: 0,
      'bhajan-mandali': 0,
    }
    for (const row of rows)
      totals[row.kind === 'unit' ? row.category : row.kind]++
    return totals
  }, [rows])
  const branches = rows.filter((r) => tree.children.has(r.unitId))
  function expandLevel(open) {
    const next = new Set(expanded)
    const parents = new Map(branches.map((r) => [r.unitId, r.parentId]))
    for (const row of branches) {
      if (level !== 'all' && row.kind !== level) continue
      if (!open) next.delete(row.unitId)
      else
        for (let id = row.unitId; id != null; id = parents.get(id)) next.add(id)
    }
    setExpanded(next)
  }
  const options = {
    state: rows
      .filter((r) => r.kind === 'state')
      .map((r) => [r.unitId, r.name]),
    district: rows
      .filter(
        (r) =>
          r.kind === 'district' &&
          (!filter.state || String(r.stateId) === filter.state),
      )
      .map((r) => [r.unitId, r.name]),
    category: Object.entries(categories),
    included: [
      ['yes', 'Included'],
      ['no', 'Excluded'],
    ],
  }
  function branch(row) {
    if (!tree.visible.has(row.unitId)) return null
    const children = tree.children.get(row.unitId) || []
    const ids = tree.leaves.get(row.unitId) || []
    const count = ids.filter((id) => selected.has(id)).length
    const open = filtered || expanded.has(row.unitId)
    const kind =
      row.kind === 'unit'
        ? row.category === 'samithi'
          ? 'Samithi'
          : 'Bhajan Mandali'
        : row.kind
    return (
      <li key={row.unitId}>
        <div className={'org-node org-' + row.kind}>
          {children.length ? (
            <button
              type="button"
              className="org-expand"
              aria-expanded={open}
              aria-label={(open ? 'Collapse ' : 'Expand ') + row.name}
              disabled={filtered}
              onClick={() =>
                setExpanded((old) => {
                  const next = new Set(old)
                  if (next.has(row.unitId)) next.delete(row.unitId)
                  else next.add(row.unitId)
                  return next
                })
              }
            >
              {open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
            </button>
          ) : (
            <span className="org-leaf-mark" aria-hidden="true" />
          )}
          {!preview && (
            <Check
              label={'Include ' + row.name}
              selected={count}
              total={ids.length}
              change={(on) => toggle(ids, on)}
              disabled={!editable || busy}
            />
          )}
          <span className="org-node-label">
            <strong>{row.name}</strong>
            <small>
              {kind}
              {row.active === 0
                ? ' · Inactive'
                : row.kind === participant && !row.binding
                  ? ' · No framework'
                  : ''}
            </small>
            {tree.branchCounts.has(row.unitId) && (
              <small className="org-branch-counts">
                {branchSummary(row.kind, tree.branchCounts.get(row.unitId))}
              </small>
            )}
          </span>
          {!preview && children.length > 0 && (
            <span
              className="org-count"
              aria-label={
                count + ' of ' + ids.length + ' eligible units selected'
              }
            >
              {count} / {ids.length}
            </span>
          )}
        </div>
        {open && children.length > 0 && <ul>{children.map(branch)}</ul>}
      </li>
    )
  }
  return (
    <section
      className="org-card org-hierarchy"
      aria-label="Organisational hierarchy"
    >
      <div className="org-section-heading">
        <h3>Organisational hierarchy</h3>
        <div className="org-tree-controls">
          <select
            aria-label="Hierarchy level"
            value={level}
            disabled={filtered}
            onChange={(e) => setLevel(e.target.value)}
          >
            <option value="all">All levels</option>
            <option value="national">National</option>
            <option value="state">States</option>
            <option value="district">Districts</option>
          </select>
          {[true, false].map((open) => (
            <button
              key={String(open)}
              type="button"
              className="org-link"
              disabled={filtered || !branches.length}
              onClick={() => expandLevel(open)}
            >
              {open ? 'Expand' : 'Collapse'}
              {level === 'all' ? ' all' : ''}
            </button>
          ))}
        </div>
      </div>
      <p className="org-totals">
        {counts.national} national · {counts.state}{' '}
        {counts.state === 1 ? 'state' : 'states'} · {counts.district}{' '}
        {counts.district === 1 ? 'district' : 'districts'} · {counts.samithi}{' '}
        {counts.samithi === 1 ? 'Samithi' : 'Samithis'} ·{' '}
        {counts['bhajan-mandali']}{' '}
        {counts['bhajan-mandali'] === 1 ? 'Bhajan Mandali' : 'Bhajan Mandalis'}
      </p>
      <label className="fa-field">
        Find an organisation
        <input
          type="search"
          placeholder="Search by name"
          value={filter.name}
          onChange={(e) => setFilter({ ...filter, name: e.target.value })}
        />
      </label>
      <details className="org-filters">
        <summary>Filter organisations</summary>
        <div className="fa-cols">
          {Object.entries(options)
            .filter(([key]) => !preview || key !== 'included')
            .map(([key, items]) => (
              <label className="fa-field" key={key}>
                {key === 'included'
                  ? 'Coverage'
                  : key[0].toUpperCase() + key.slice(1)}
                <select
                  value={filter[key]}
                  onChange={(e) =>
                    setFilter({
                      ...filter,
                      [key]: e.target.value,
                      ...(key === 'state' && { district: '' }),
                    })
                  }
                >
                  <option value="">All</option>
                  {items.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
        </div>
      </details>
      {filtered && (
        <div className="org-filter-note">
          {!preview && (
            <small>
              Branch selections include eligible units hidden by filters.
            </small>
          )}
          <button className="org-link" onClick={() => setFilter(emptyFilter)}>
            Clear filters
          </button>
        </div>
      )}
      {tree.visible.size ? (
        <ul className="org-tree">
          {(tree.children.get(null) || []).map(branch)}
        </ul>
      ) : (
        <p>No matching organisations.</p>
      )}
    </section>
  )
}
function captureTime(c) {
  const stamp = new Date(c.captured.replace(' ', 'T') + 'Z')
  return (
    stamp.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    }) + ' IST'
  )
}
function captureLabel(c) {
  return (
    (c.name ? c.name + ' · ' : '') + 'Snapshot ' + c.id + ' · ' + captureTime(c) +
    (c.archivedAt ? ' · Archived' : '')
  )
}

function SnapshotList({
  captures,
  drafts,
  failures,
  open,
  resume,
  busy,
  create,
  remove,
  archive,
}) {
  // Archived snapshots are listed separately. They stay linkable and keep their history.
  const [archived, setArchived] = useState(false)
  const shown = captures.filter((s) => Boolean(s.archivedAt) === archived)
  const archivedCount = captures.filter((s) => s.archivedAt).length
  const entries = archived ? shown : [...drafts.map((s) => ({ ...s, pending: true })), ...shown]
  const showActions = (remove && shown.some((s) => !s.cycles.length)) || (archive && shown.length > 0)
  return (
    <section className="org-card" aria-label="Snapshot register">
      {create && !archived && (
        <div className="org-register-actions">
          <button className="primary" disabled={busy} onClick={create}>
            <Camera size={17} aria-hidden="true" />
            Capture a new snapshot
          </button>
        </div>
      )}
      <div className="fa-line" role="group" aria-label="Snapshot lists">
        <button type="button" className="fa-action" aria-pressed={!archived} onClick={() => setArchived(false)}>
          Snapshots
        </button>
        <button type="button" className="fa-action" aria-pressed={archived} onClick={() => setArchived(true)}>
          Archive ({archivedCount})
        </button>
      </div>
      {archived && <p>Archived snapshots keep their links and history, and can still be selected for a cycle.</p>}
      {entries.length ? (
        <div className="org-register">
          <table>
            <thead>
              <tr>
                <th>Snapshot</th>
                <th>Status</th>
                <th>Captured hierarchy</th>
                <th>Linked assessment cycles</th>
                {showActions && (
                  <th className="org-register-action">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {entries.map((s) => (
                <tr key={(s.pending ? 'review-' : 'saved-') + s.id}>
                  <td>
                    <button
                      className="org-link"
                      disabled={busy}
                      onClick={() =>
                        s.pending ? resume(s.id) : open(s.id, '')
                      }
                    >
                      {s.pending
                        ? 'Review capture'
                        : s.name || 'Snapshot ' + s.id}
                    </button>
                    <small>
                      {s.name && 'Snapshot ' + s.id + ' · '}
                      {captureTime(s)} ·{' '}
                      {s.sourceMode === 'sample'
                        ? 'Sample hierarchy'
                        : 'Sai Connect'}
                    </small>
                    {s.description && <small>{s.description}</small>}
                  </td>
                  <td data-label="Status">
                    <span
                      className={
                        'org-status ' +
                        (s.pending ? 'org-pending' : 'org-final')
                      }
                    >
                      {s.pending ? 'Awaiting review' : s.archivedAt ? 'Archived' : 'Finalized'}
                    </span>
                  </td>
                  <td data-label="Captured hierarchy">
                    <dl className="org-stat-grid">
                      {[
                        ['States', s.states],
                        ['Districts', s.districts],
                        ['Samithis', s.samithis],
                        ['Bhajan Mandalis', s.mandalis],
                      ].map(([name, n]) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{n}</dd>
                        </div>
                      ))}
                    </dl>
                    <small>{s.units} functional units</small>
                  </td>
                  <td data-label="Linked assessment cycles">
                    {s.pending ? (
                      s.cycleName ? (
                        'Pending link to ' + s.cycleName
                      ) : (
                        'Unlinked'
                      )
                    ) : s.cycles.length ? (
                      <ul className="org-cycle-links">
                        {s.cycles.map((c) => (
                          <li key={c.id}>
                            {c.currentLink ? (
                              <>
                                <button
                                  className="org-link"
                                  disabled={busy}
                                  onClick={() => open(s.id, c.id)}
                                >
                                  {c.name}
                                </button>
                                <small>{cycleStatusLabel(c.status)}</small>
                              </>
                            ) : (
                              <small>{c.name} · Previous snapshot</small>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      'Unlinked'
                    )}
                  </td>
                  {showActions && (
                    <td className="org-register-action">
                      {archive && !s.pending && (
                        <button
                          type="button"
                          className="org-link"
                          disabled={busy}
                          onClick={() => archive(s, !s.archivedAt)}
                          aria-label={(s.archivedAt ? 'Restore ' : 'Archive ') + (s.name || 'Snapshot ' + s.id)}
                        >
                          {s.archivedAt ? <ArchiveRestore size={15} aria-hidden="true" /> : <Archive size={15} aria-hidden="true" />}
                          {s.archivedAt ? 'Restore' : 'Archive'}
                        </button>
                      )}
                      {remove && !s.pending && !s.cycles.length && (
                        <button
                          type="button"
                          className="org-link org-delete"
                          disabled={busy}
                          onClick={() => remove(s)}
                          aria-label={
                            'Delete ' + (s.name || 'Snapshot ' + s.id)
                          }
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          Delete
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{archived ? 'No archived snapshots.' : 'No snapshots yet.'}</p>
      )}
      {failures?.length > 0 && (
        <details className="org-tools">
          <summary>Recent failed capture attempts</summary>
          <p>These attempts changed no snapshot or cycle link.</p>
          <ul>
            {failures.map((f) => (
              <li key={f.id}>
                {f.at} UTC · {f.cycleName ? f.cycleName + ' · ' : ''}
                {f.explanation} · {f.actor}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
function SnapshotFields({ name, setName, description, setDescription }) {
  return (
    <div className="org-metadata">
      <label className="fa-field">
        Snapshot name
        <input
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="fa-field">
        Description (optional)
        <textarea
          rows={2}
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
    </div>
  )
}
function EditSnapshotDetails({ capture, save, busy }) {
  const [name, setName] = useState(capture.name || '')
  const [description, setDescription] = useState(capture.description || '')
  return (
    <details className="org-edit-details">
      <summary>Edit snapshot details</summary>
      <SnapshotFields {...{ name, setName, description, setDescription }} />
      <button
        className="fa-action"
        disabled={
          busy ||
          (name.trim() === (capture.name || '') &&
            description.trim() === (capture.description || ''))
        }
        onClick={() => save(name, description)}
      >
        Save details
      </button>
    </details>
  )
}
function CaptureReview({ id, api, onDone, busy, setBusy }) {
  const [data, setData] = useState(null),
    [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [selected, setSelected] = useState(new Set())
  useEffect(() => {
    let active = true
    setData(null)
    setError('')
    api('viewCaptureReview', { reviewId: id })
      .then((r) => {
        if (!active) return
        setData(r)
        setSelected(
          new Set(
            r.rows.filter((row) => row.selected).map((row) => row.unitId),
          ),
        )
      })
      .catch((e) => active && setError(e.message))
    return () => {
      active = false
    }
  }, [id, reload])
  async function finish(save) {
    setBusy(true)
    setError('')
    try {
      const result = await api(save ? 'finalizeCapture' : 'discardCapture', {
        reviewId: id,
        ...(save && { name, description, unitKeys: [...selected] }),
      })
      await onDone(result)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {error && (
        <p className="fa-error" role="alert">
          {error}{' '}
          <button
            className="org-link"
            disabled={busy}
            onClick={() => setReload((n) => n + 1)}
          >
            Reload review
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Loading capture…</p>}
      {data && (
        <>
          <div className="org-card">
            <h3>Review capture</h3>
            <p>
              {captureTime(data.draft)} ·{' '}
              {data.draft.sourceMode === 'sample'
                ? 'Sample hierarchy'
                : 'Sai Connect'}
            </p>
            <SnapshotFields
              {...{ name, setName, description, setDescription }}
            />
          </div>
          <Hierarchy
            rows={data.rows}
            selected={selected}
            level={data.draft.level}
            preview={!data.draft.cycleId}
            editable
            busy={busy}
            toggle={(ids, on) =>
              setSelected((old) => {
                const next = new Set(old)
                for (const id of ids) on ? next.add(id) : next.delete(id)
                return next
              })
            }
          />
          <div className="org-card">
            {data.draft.cycleName && (
              <p>
                Link to <strong>{data.draft.cycleName}</strong> with{' '}
                {selected.size} participating {levelNoun(data.draft.level, selected.size)}.
              </p>
            )}
            <div className="fa-actions">
              <button
                className="primary"
                disabled={busy || (data.draft.cycleId && !selected.size)}
                onClick={() => finish(true)}
              >
                {data.draft.cycleId
                  ? 'Finalize and link to cycle'
                  : 'Finalize and save'}
              </button>
              <button
                className="fa-action"
                disabled={busy}
                onClick={() => finish(false)}
              >
                Discard capture
              </button>
            </div>
          </div>
        </>
      )}
    </>
  )
}

export function OrganisationSnapshots({
  cycles,
  initialCycle,
  embedded = false,
  configure,
  publish,
  api,
  refresh,
  guard,
}) {
  const ask = useConfirmation()
  const [screen, setScreen] = useState(
    initialCycle ? 'detail' : 'list',
  )
  const [reviewId, setReviewId] = useState(null)
  const [drafts, setDrafts] = useState([])
  const [failures, setFailures] = useState([])
  // The capture that produced the current error, so it can be tried again.
  const [retry, setRetry] = useState(null)
  const initial = cycles.find((c) => c.id === initialCycle)
  const [captures, setCaptures] = useState(null),
    [captureId, setCaptureId] = useState(initial?.captureId || 0)
  const [cycleId, setCycleId] = useState(initialCycle || ''),
    [review, setReview] = useState(null),
    [libraryRows, setLibraryRows] = useState([])
  const [selected, setSelected] = useState(new Set()),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const [removalReason, setRemovalReason] = useState('')
  const [reload, setReload] = useState(0),
    carry = useRef(null)
  const comparison = useRef('')
  const selectionEdited = useRef(false)
  const cycle = cycles.find((c) => c.id === cycleId)
  // The kind of organisation the cycle covers: units, or districts, states or the national body.
  const level = review?.cycle.level || cycle?.level || 'unit'
  const capture = captures?.find((c) => c.id === captureId)
  const linked = !!captureId && !!review && review.cycle.captureId === captureId
  const useCycleRows = linked || (embedded && !captureId && !!review?.rows.length)
  const compatible =
    !capture || !review || capture.sourceMode === review.sourceMode
  const draft = review?.cycle.status === 'DRAFT'
  const editable = configure && compatible && (!cycleId || draft)
  const rows = useMemo(
    () =>
      useCycleRows
        ? review.rows
        : libraryRows.map((r) => {
            // Captures carry a category only for units. A level cycle covers the rows of its level.
            const category =
              level === 'unit' ? r.category : r.kind === level ? level : null
            return {
              ...r,
              category: category ?? r.category,
              binding: cycle ? cycle.bindings[category] : 1,
            }
          }),
    [useCycleRows, review, libraryRows, cycle, level],
  )
  const saved = useMemo(
    () =>
      new Set(
        (review?.rows || [])
          .filter(
            (r) =>
              r.selected &&
              (review.cycle.status !== 'DRAFT' || eligible(r, review.cycle.level)),
          )
          .map((r) => r.unitId),
      ),
    [review],
  )
  const dirty =
    selected.size !== saved.size || [...selected].some((id) => !saved.has(id))
  // Cycles of the same level whose reporting period overlaps this one's: allowed, with a warning.
  const overlaps = review?.readiness?.overlaps || []
  const overlapText = overlaps.length
    ? 'The reporting period overlaps ' + overlaps.map((name) => '“' + name + '”').join(', ') +
      '. Overlapping periods are allowed, but the same days will be reported in more than one cycle.'
    : ''
  // An in-progress cycle can gain units from its linked snapshot, or lose covered ones.
  const extending = publish && linked && review?.cycle.status === 'OPEN'
  const added = extending ? [...selected].filter((id) => !saved.has(id)) : []
  const removed = extending ? [...saved].filter((id) => !selected.has(id)) : []
  const pending = screen === 'detail' && ((editable && !!capture && (dirty || (embedded && !linked))) || added.length > 0 || removed.length > 0)
  const frozen = !!cycleId && !!review && !draft
  useEffect(() => {
    guard(busy ? 'busy' : pending || screen === 'review')
    return () => guard(false)
  }, [pending, busy, guard, screen])
  useEffect(() => {
    let live = true
    setBusy(true)
    setError('')
    api('captureLibrary')
      .then(({ captures: list, drafts, failures }) => {
        if (!live) return
        setCaptures(list)
        setDrafts(drafts)
        setFailures(failures || [])
        setBusy(false)
        setCaptureId((id) => id || (initialCycle ? 0 : list[0]?.id || 0))
      })
      .catch((e) => {
        if (live) {
          setError(e.message)
          setBusy(false)
        }
      })
    return () => {
      live = false
    }
  }, [reload])
  useEffect(() => {
    if (!captures || screen !== 'detail') return
    let live = true
    setBusy(true)
    setError('')
    setReview(null)
    setLibraryRows([])
    async function loadRows() {
      const r = cycleId ? await api('organisationSnapshot', { cycleId }) : null
      const view =
        captureId && r?.cycle.captureId !== captureId
          ? await api('viewCapture', { captureId })
          : null
      return [r, view]
    }
    loadRows()
      .then(([r, view]) => {
        if (!live) return
        setReview(r)
        setLibraryRows(view?.rows || [])
        const covered = r?.cycle.level || cycle?.level || 'unit'
        const eligibleIds = new Set(
          (view?.rows || r?.rows || [])
            .filter(
              (row) =>
                eligible(row, covered) &&
                (!cycle ||
                  cycle.bindings[covered === 'unit' ? row.category : covered]),
            )
            .map((row) => row.unitId),
        )
        const persisted = (r?.rows || [])
          .filter((row) => row.selected)
          .map((row) => row.unitId)
        const ids =
          r && r.cycle.status !== 'DRAFT'
            ? persisted
            : (carry.current ?? persisted)
        const next = new Set(
          [...ids].filter(
            (id) => (r && r.cycle.status !== 'DRAFT') || eligibleIds.has(id),
          ),
        )
        if (
          r?.cycle.status === 'DRAFT' &&
          carry.current &&
          next.size < carry.current.size
        )
          setNotice(
            'Coverage updated to include only units eligible for ' +
              r.cycle.name +
              '. Review the selected units before linking.',
          )
        setSelected(next)
        carry.current = null
        if (r && r.cycle.status !== 'DRAFT') selectionEdited.current = false
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setBusy(false))
    return () => {
      live = false
    }
  }, [captures, captureId, cycleId, screen])
  function mayLeave() {
    return (
      !pending ||
      ask(
        'Discard coverage changes?',
        'Your unsaved snapshot and coverage choices will be discarded.',
        'Discard changes',
      )
    )
  }
  async function chooseCapture(id) {
    if (!(await mayLeave())) return
    carry.current = null
    selectionEdited.current = false
    setNotice('')
    setError('')
    comparison.current = ''
    setCaptureId(id)
    if (frozen) setCycleId('')
  }
  async function chooseCycle(id) {
    const target = cycles.find((c) => c.id === id)
    if (target && target.status !== 'draft' && !(await mayLeave())) return
    carry.current =
      !frozen && (selectionEdited.current || target?.captureId !== captureId)
        ? selected
        : null
    comparison.current = ''
    setReview(null)
    setCycleId(id)
    setNotice('')
    setError('')
  }
  function toggle(ids, on) {
    selectionEdited.current = true
    setSelected((old) => {
      const next = new Set(old)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
    setNotice('')
  }
  function openDetail(id, cycle) {
    carry.current = null
    selectionEdited.current = false
    comparison.current = ''
    setSelected(new Set())
    setReview(null)
    setLibraryRows([])
    setError('')
    setNotice('')
    setCaptureId(id)
    setCycleId(cycle)
    setScreen('detail')
  }
  async function create(forCycle = false) {
    const target = forCycle ? ' for ' + cycle.name : ''
    const source = review?.sourceMode === 'sample' && forCycle ? 'the sample hierarchy' : 'the configured organisation source'
    if (!(await ask('Capture a new snapshot?', 'Capture the hierarchy from ' + source + target +
      '? You can review the units before finalising.' + (pending ? ' Unsaved snapshot and coverage choices will be discarded.' : ''), 'Capture snapshot'))) return
    setBusy(true)
    setError('')
    setNotice('')
    setRetry(null)
    try {
      const result = await api(
        'captureOrganisation',
        forCycle
          ? { targetCycleId: cycleId, revision: review.cycle.revision }
          : {},
      )
      setReviewId(result.reviewId)
      setScreen('review')
    } catch (e) {
      setError(e.message)
      // Sai Connect, its data or storage failed: nothing changed, so offer a retry
      // and show the recorded attempt. A refusal, such as a stale revision, needs a reload.
      if ([422, 500, 502, 503].includes(e.status)) {
        setRetry({ message: e.message, forCycle })
        api('captureLibrary')
          .then((list) => setFailures(list.failures || []))
          .catch(() => {})
      }
    } finally {
      setBusy(false)
    }
  }
  async function backToList() {
    if (!(await mayLeave())) return
    setError('')
    setNotice('')
    setScreen('list')
    setReload((n) => n + 1)
  }
  async function finishReview(result) {
    const list = await api('captureLibrary')
    if (result.cycleId) await refresh()
    setCaptures(list.captures)
    setDrafts(list.drafts)
    setFailures(list.failures || [])
    if (result.captureId) {
      openDetail(result.captureId, embedded ? initialCycle : result.cycleId || '')
      setNotice(
        (list.captures.find((c) => c.id === result.captureId)?.name ||
          'Snapshot ' + result.captureId) + ' saved.',
      )
    } else {
      if (embedded) openDetail(cycle?.captureId || 0, initialCycle)
      else setScreen('list')
      setError('')
      setNotice('Capture discarded.')
    }
  }
  async function run(action, params = {}, message = '') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await api(action, {
        cycleId,
        revision: review.cycle.revision,
        compareCycleId: comparison.current || undefined,
        ...params,
      })
      const result = saved.generation ? await api('organisationSnapshot', {cycleId, compareCycleId:comparison.current || undefined}) : saved
      selectionEdited.current = false
      if ('compareCycleId' in params)
        comparison.current = params.compareCycleId || ''
      setReview(result)
      setSelected(
        new Set(result.rows.filter((r) => r.selected).map((r) => r.unitId)),
      )
      setNotice(message)
      if (result.cycle.captureId && result.cycle.captureId !== captureId) {
        const list = await api('captureLibrary')
        setCaptures(list.captures)
        setCaptureId(result.cycle.captureId)
      }
      if (!['organisationSnapshot', 'validateSnapshot'].includes(action))
        await refresh()
      return true
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function archiveCapture(item, archiving) {
    const name = item.name || 'Snapshot ' + item.id
    if (
      archiving &&
      !(await ask(
        'Archive snapshot?',
        name + ' moves to the Archive list. Its cycle links, units and history are unchanged, and it can still be selected for a cycle. You can restore it at any time.',
        'Archive snapshot',
      ))
    )
      return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { archivedAt } = await api(archiving ? 'archiveCapture' : 'restoreCapture', { captureId: item.id })
      setCaptures((list) => list.map((c) => (c.id === item.id ? { ...c, archivedAt } : c)))
      setNotice(archiving ? name + ' archived.' : name + ' restored.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function removeCapture(item) {
    if (
      !(await ask(
        'Delete snapshot?',
        (item.name || 'Snapshot ' + item.id) + ' will be permanently deleted.',
        'Delete snapshot',
      ))
    )
      return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api('deleteCapture', { captureId: item.id })
      setCaptures((list) => list.filter((c) => c.id !== item.id))
      setNotice('Snapshot deleted.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function saveDetails(name, description) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const update = await api('updateCaptureDetails', {
        captureId,
        name,
        description,
        detailsRevision: capture.detailsRevision,
      })
      carry.current = selected
      setCaptures((list) =>
        list.map((c) => (c.id === captureId ? { ...c, ...update } : c)),
      )
      setNotice('Snapshot details saved.')
      if (name.trim() !== (capture.name || '') && cycles.some(c => c.captureId === captureId))
        await refresh()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function apply() {
    if (
      !review.cycle.generation ||
      (await ask(
        'Replace linked snapshot?',
        'Replace the current snapshot and coverage for ' +
          cycle.name +
          ' with ' +
          (capture.name || 'Snapshot ' + captureId) +
          ' and ' +
          selected.size +
          (selected.size === 1 ? ' selected unit?' : ' selected units?'),
        'Replace snapshot',
      ))
    )
      run(
        'applyCapture',
        { captureId, units: [...selected] },
        'Snapshot ' + captureId + ' linked to ' + cycle.name + '.',
      )
  }
  const candidates = cycles.filter(
    (c) =>
      (configure && c.status === 'draft') ||
      c.id === cycleId ||
      (captureId && c.captureId === captureId),
  )
  const availableCaptures = captures?.filter(c => !embedded || !review || c.id === captureId || c.sourceMode === review.sourceMode) || []
  const snapshotLabel = embedded && configure && !frozen ? 'Select an existing snapshot' : 'Captured snapshot'
  const selectedUnits = rows.filter((r) => selected.has(r.unitId))
  const shownCategories =
    level === 'unit'
      ? Object.entries(categories)
      : [[level, levelNoun(level, 2).replace(/^./, (c) => c.toUpperCase())]]
  return (
    <section className="org-page" aria-label="Organisational snapshots">
      {!embedded && screen !== 'list' && (
        <button
          className="fa-action org-back"
          onClick={backToList}
          disabled={busy}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to snapshots
        </button>
      )}
      {(!embedded || screen === 'review') && <header className="org-page-header">
        <div>
          <h2>
            {screen === 'list'
              ? 'Organisational snapshots'
              : screen === 'review'
                ? 'Snapshot review'
                : capture
                  ? capture.name || 'Snapshot ' + capture.id
                  : 'Cycle snapshot'}
          </h2>
          {screen === 'list' && (
            <p>
              Open a snapshot to view its hierarchy or link it to an assessment
              cycle.
            </p>
          )}
        </div>
      </header>}
      {error && (
        <div className="fa-error" role="alert">
          {error}{' '}
          {retry?.message === error && (
            <button
              className="org-link"
              disabled={busy}
              onClick={() => create(retry.forCycle)}
            >
              Try again
            </button>
          )}{' '}
          <button
            className="org-link"
            disabled={busy}
            onClick={async () => {
              if (!(await mayLeave())) return
              setNotice('')
              setReload((x) => x + 1)
            }}
          >
            Reload
          </button>
        </div>
      )}
      {notice && (
        <p className="fa-success" role="status">
          {notice}
        </p>
      )}
      {busy && <p role="status">Loading snapshot…</p>}
      {screen === 'review' && (
        <CaptureReview
          key={reviewId}
          id={reviewId}
          api={api}
          onDone={finishReview}
          busy={busy}
          setBusy={setBusy}
        />
      )}
      {screen === 'list' && captures && (
        <SnapshotList
          captures={captures}
          drafts={drafts}
          failures={failures}
          create={configure ? () => create() : null}
          remove={configure ? removeCapture : null}
          archive={configure ? archiveCapture : null}
          open={openDetail}
          busy={busy}
          resume={(id) => {
            setReviewId(id)
            setError('')
            setNotice('')
            setScreen('review')
          }}
        />
      )}
      {screen === 'detail' && captures && (
        <>
          <div className={embedded ? 'org-cycle-source' : 'org-capture'}>
            {embedded && <h3>Organisational snapshot</h3>}
            <label className="fa-field">
              {snapshotLabel}
              <select
                aria-label={snapshotLabel}
                disabled={busy || !availableCaptures.length || (embedded && (!configure || !draft))}
                value={captureId || ''}
                onChange={(e) => chooseCapture(Number(e.target.value))}
              >
                {!captureId && (
                  <option value="">
                    {availableCaptures.length ? 'Choose a captured snapshot' : 'No snapshots available'}
                  </option>
                )}
                {availableCaptures.map((c) => (
                  <option key={c.id} value={c.id}>
                    {captureLabel(c)}
                  </option>
                ))}
              </select>
            </label>
            {configure && draft && (embedded || !review.cycle.generation) &&
              <button type="button" className={embedded ? 'primary' : 'fa-action'} disabled={busy} onClick={() => create(true)}>
                <Camera size={16} aria-hidden="true" /> Capture a new snapshot
              </button>}
            {embedded && configure && draft && drafts.filter(d => d.cycleId === cycleId).map(d =>
              <button type="button" className="org-link" key={d.id} disabled={busy} onClick={async () => {
                if (await mayLeave()) { setReviewId(d.id); setScreen('review') }
              }}>Resume capture · {captureTime(d)}</button>)}
            {capture && (
              <p>
                <span className="org-source">
                  {capture.sourceMode === 'sample'
                    ? 'Sample hierarchy'
                    : 'Sai Connect'}
                </span>{' '}
                {capture.units} functional units
              </p>
            )}
          </div>
          {capture?.description && (
            <p className="org-description">{capture.description}</p>
          )}
          {!embedded && configure && capture && (
            <EditSnapshotDetails
              key={capture.id + '-' + capture.detailsRevision}
              capture={capture}
              save={saveDetails}
              busy={busy}
            />
          )}
          {(!embedded || capture || useCycleRows) && <div className="org-layout">
            {(capture || useCycleRows) && rows.length ? (
              <Hierarchy
                key={captureId}
                rows={rows}
                selected={selected}
                level={level}
                toggle={extending ? (ids, on) => toggle(on ? ids.filter((id) => !saved.has(id)) : ids, on) : toggle}
                editable={(editable && !!capture) || extending}
                busy={busy}
              />
            ) : (
              <section className="org-card">
                <h3>Organisational hierarchy</h3>
                <p>
                  {busy
                    ? 'Loading organisations…'
                    : capture
                      ? 'Reload to view the hierarchy.'
                      : cycles.length && cycleId
                        ? 'Choose a captured snapshot to view its units.'
                        : 'Capture a snapshot to browse its units.'}
                </p>
              </section>
            )}
            <aside
              className="org-cycle-sidebar"
              aria-label="Assessment cycle coverage and linkage"
            >
              <section className="org-card org-coverage">
                <h3>Assessment coverage</h3>
                <div className="org-summary">
                  <strong>
                    {selected.size}{' '}
                    <span>
                      {levelNoun(level, selected.size)} selected
                    </span>
                  </strong>
                  {shownCategories.map(([id, name]) => (
                    <div key={id}>
                      <span>{name}</span>
                      <b>
                        {selectedUnits.filter((r) => r.category === id).length}{' '}
                        /{' '}
                        {
                          rows.filter((r) => r.category === id && eligible(r, level))
                            .length
                        }
                      </b>
                    </div>
                  ))}
                </div>
                {editable && capture && !!rows.length && (
                  <details>
                    <summary>Select by category</summary>
                    {shownCategories.map(([id, name]) => {
                      const ids = rows
                        .filter((r) => r.category === id && eligible(r, level))
                        .map((r) => r.unitId)
                      return (
                        <label className="org-category" key={id}>
                          <Check
                            label={'Include all ' + name}
                            total={ids.length}
                            selected={ids.filter((i) => selected.has(i)).length}
                            disabled={busy}
                            change={(on) => toggle(ids, on)}
                          />
                          {name}
                        </label>
                      )
                    })}
                  </details>
                )}
                {!cycleId ? (
                  <p>
                    {configure
                      ? 'Select individual units or a branch to set coverage.'
                      : 'Choose a linked cycle to see its coverage.'}
                  </p>
                ) : frozen && extending ? (
                  <>
                    <p>
                      Select units that are not yet covered to add them. Each
                      added unit gets a new questionnaire. Clear a covered unit
                      to remove it, for example when it asks to be excluded.
                      Its answers are kept, and adding it back restores them.
                    </p>
                    {added.length > 0 && removed.length > 0 && (
                      <small>Add and remove units separately. Applying one resets the other selection.</small>
                    )}
                    {added.length > 0 && (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={async () => {
                          const count = levelCount(level, added.length)
                          if (!(await ask('Add units to this cycle?', 'Add ' + count + ' to ' + review.cycle.name + '?', 'Add ' + count))) return
                          run('extendCoverage', { units: added }, count + ' added. Their questionnaires are ready to start.')
                        }}
                      >
                        Add {levelCount(level, added.length)} to this cycle
                      </button>
                    )}
                    {removed.length > 0 && (
                      <>
                        <label className="fa-field">
                          Reason for removing {removed.length === 1 ? 'this unit' : 'these units'}
                          <input
                            required
                            maxLength={300}
                            value={removalReason}
                            onChange={(e) => setRemovalReason(e.target.value)}
                          />
                        </label>
                        <button
                          className="fa-action"
                          disabled={busy || !removalReason.trim()}
                          onClick={async () => {
                            const count = levelCount(level, removed.length)
                            if (!(await ask('Remove units from this cycle?', 'Remove ' + count + ' from ' + review.cycle.name +
                              '? Their convenors can no longer enter or submit answers, and the units leave the tracker, dashboards, exports and question assessment. Their answers are kept, and adding a unit back restores them.',
                              'Remove ' + count))) return
                            if (await run('removeCoverage', { units: removed, reason: removalReason.trim() }, count + ' removed. Their answers are kept.'))
                              setRemovalReason('')
                          }}
                        >
                          Remove {levelCount(level, removed.length)} from this cycle
                        </button>
                      </>
                    )}
                  </>
                ) : frozen ? (
                  <p>Coverage is frozen for this cycle.</p>
                ) : (
                  review && (
                    <>
                      {!capture &&
                        review.readiness.errors.map((m) => (
                          <p key={m} className="fa-error">
                            {m}
                          </p>
                        ))}
                      {linked && (
                        <small>
                          {dirty
                            ? 'Unsaved changes'
                            : review.cycle.confirmed
                              ? 'Coverage confirmed'
                              : 'Coverage saved'}
                        </small>
                      )}
                      {linked && dirty && configure && (
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            run(
                              'saveCoverage',
                              { units: [...selected] },
                              'Coverage saved.',
                            )
                          }
                        >
                          Save coverage
                        </button>
                      )}
                      {linked &&
                        !dirty &&
                        !review.cycle.confirmed &&
                        configure && (
                          <button
                            className="primary"
                            disabled={busy || !!review.readiness.errors.length}
                            onClick={() =>
                              run('confirmCoverage', {}, 'Coverage confirmed.')
                            }
                          >
                            Confirm coverage
                          </button>
                        )}
                      {linked &&
                        !dirty &&
                        review.cycle.confirmed &&
                        publish && (
                          <button
                            className="primary"
                            disabled={busy || !!review.readiness.errors.length}
                            onClick={async () => {
                              if (
                                await ask(
                                  'Open assessment cycle?',
                                  'Open this cycle and freeze coverage for ' +
                                    levelCount(level, selected.size) +
                                    '?' +
                                    (overlaps.length ? ' ' + overlapText : ''),
                                  'Open cycle',
                                )
                              )
                                run(
                                  'openCycle',
                                  {},
                                  'Cycle opened. Assessments are ready.',
                                )
                            }}
                          >
                            Open cycle
                          </button>
                        )}
                      {linked &&
                        !dirty &&
                        review.readiness.errors.map((m) => (
                          <p className="fa-error" key={m}>
                            {m}
                          </p>
                        ))}
                      {linked && !dirty && overlaps.length > 0 && (
                        <p className="fa-note" role="status">
                          {overlapText}
                        </p>
                      )}
                    </>
                  )
                )}
              </section>
              {embedded ? (
                configure && draft && capture && !linked && <button type="button" className="primary"
                  disabled={busy || !compatible || !selected.size} onClick={apply}>
                  {review.cycle.captureId ? 'Replace linked snapshot' : 'Link snapshot and save coverage'}
                </button>
              ) : <section
                className="org-cycle-link-panel"
                aria-label="Assessment cycle linkage"
              >
                <div className="org-cycle-link-title">
                  <Link2 size={20} aria-hidden="true" />
                  <h3>
                    {configure
                      ? 'Link this snapshot to an assessment cycle'
                      : 'Linked assessment cycles'}
                  </h3>
                </div>
                <div className="org-cycle-link-controls">
                  <label className="fa-field">
                    Assessment cycle
                    <select
                      disabled={busy}
                      aria-label="Assessment cycle"
                      value={cycleId}
                      onChange={(e) => chooseCycle(e.target.value)}
                    >
                      <option value="">Choose an assessment cycle</option>
                      {candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.status === 'draft' ? '' : ' · Frozen'}
                        </option>
                      ))}
                    </select>
                  </label>
                  {configure && !linked && !frozen && (
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        !capture ||
                        !cycleId ||
                        !review ||
                        !compatible ||
                        !selected.size
                      }
                      onClick={apply}
                    >
                      {review?.cycle.captureId
                        ? 'Replace linked snapshot'
                        : 'Link snapshot to selected cycle'}
                    </button>
                  )}
                </div>
                {!linked && draft && review.cycle.captureId && (
                  <p>
                    Currently linked to{' '}
                    {captures.find((c) => c.id === review.cycle.captureId)
                      ?.name || 'Snapshot ' + review.cycle.captureId}
                    . Replacing it will use the coverage selected above.
                  </p>
                )}
                {linked && cycle && (
                  <p className="org-linked">
                    {capture?.name || 'Snapshot ' + captureId} is linked to{' '}
                    <strong>{cycle.name}</strong>.
                  </p>
                )}
                {configure && !linked && !frozen && capture && (
                  <p>
                    {cycle && review
                      ? compatible
                        ? selected.size +
                          ' participating ' +
                          levelNoun(level, selected.size) +
                          ' selected for ' +
                          cycle.name +
                          '.'
                        : 'Choose a cycle with the same organisation source.'
                      : 'Select coverage above, then choose a draft cycle.'}
                  </p>
                )}
              </section>}
            </aside>
          </div>}
          {cycle && review && (useCycleRows || (!capture && !embedded)) && (
            <SnapshotTools
              key={cycleId}
              data={review}
              cycle={cycle}
              cycles={cycles}
              editable={editable}
              publish={publish}
              busy={busy}
              dirty={dirty}
              run={run}
              prepare={embedded ? undefined : () => create(true)}
            />
          )}
        </>
      )}
    </section>
  )
}
function SnapshotTools({
  data,
  cycle,
  cycles,
  editable,
  publish,
  busy,
  dirty,
  run,
  prepare,
}) {
  const [identity, setIdentity] = useState({
    oldLevel: '',
    oldLocale: '',
    newLevel: '',
    newLocale: '',
    reason: '',
  })
  const [comparison, setComparison] = useState('')
  return (
    <details className="org-tools">
      <summary>Snapshot tools and history</summary>
      <div className="fa-stack">
        {data.readiness.warnings.map((m) => (
          <p key={m}>{m}</p>
        ))}
        {editable && prepare && (
          <button
            className="fa-action"
            disabled={busy || dirty}
            onClick={prepare}
          >
            {data.cycle.generation
              ? 'Regenerate draft snapshot'
              : 'Generate organisational snapshot'}
          </button>
        )}
        {data.cycle.status === 'DRAFT' && (
          <button
            className="fa-action"
            disabled={busy || dirty}
            onClick={() => run('validateSnapshot', {}, 'Readiness checked.')}
          >
            Validate readiness
          </button>
        )}
        {data.cycle.generation && (
          <>
            <details>
              <summary>Compare assessment cycles</summary>
              <label className="fa-field">
                Compare with
                <select
                  disabled={busy || dirty}
                  value={comparison}
                  onChange={(e) => {
                    setComparison(e.target.value)
                    run('organisationSnapshot', {
                      compareCycleId: e.target.value || undefined,
                    })
                  }}
                >
                  <option value="">Previous reporting period</option>
                  {cycles
                    .filter((c) => c.id !== cycle.id && c.snapshotGeneration)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              {data.comparison ? (
                <>
                  <p>{data.comparison.name}</p>
                  <Changes rows={data.comparison.changes} />
                </>
              ) : (
                <p>No earlier snapshot available.</p>
              )}
            </details>
            <details>
              <summary>Changes since the last generation</summary>
              <Changes rows={data.changes} />
            </details>
          </>
        )}
        {editable && publish && (
          <details>
            <summary>Reconcile a changed source identifier</summary>
            <form
              className="fa-stack"
              onSubmit={(e) => {
                e.preventDefault()
                run(
                  'reconcileSourceIdentifier',
                  identity,
                  'Source mapping recorded. Regenerate the snapshot to verify it.',
                )
              }}
            >
              <div className="fa-cols">
                {[
                  ['oldLevel', 'Previous level ID'],
                  ['oldLocale', 'Previous locale ID'],
                  ['newLevel', 'New level ID'],
                  ['newLocale', 'New locale ID'],
                ].map(([key, label]) => (
                  <label className="fa-field" key={key}>
                    {label}
                    <input
                      required
                      inputMode="numeric"
                      pattern="[1-9][0-9]*"
                      value={identity[key]}
                      onChange={(e) =>
                        setIdentity({ ...identity, [key]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <label className="fa-field">
                Evidence that both identifiers belong to the same organisation
                <input
                  required
                  maxLength={300}
                  value={identity.reason}
                  onChange={(e) =>
                    setIdentity({ ...identity, reason: e.target.value })
                  }
                />
              </label>
              <button className="fa-action" disabled={busy || dirty}>
                Link identifiers
              </button>
            </form>
          </details>
        )}
        <details open={!data.cycle.generation}>
          <summary>Snapshot history</summary>
          <ul>
            {data.history.map((h) => (
              <li key={h.id}>
                {h.at} UTC · {h.operation} · {h.outcome} · {h.explanation}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </details>
  )
}
