import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Camera } from 'lucide-react'

import { cycleStatusLabel } from './data/cycle-dates.js'
import { eligible, coverageTree } from './data/organisation-coverage.js'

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
function Hierarchy({
  rows,
  selected,
  toggle,
  editable,
  busy,
  preview = false,
}) {
  const [filter, setFilter] = useState(emptyFilter)
  const [expanded, setExpanded] = useState(
    () =>
      new Set(
        rows
          .filter((r) => r.kind === 'national' || rows.length <= 80)
          .map((r) => r.unitId),
      ),
  )
  const tree = useMemo(
    () => coverageTree(rows, filter, selected),
    [rows, filter, selected],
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
  const branches = rows.filter((r) => r.kind !== 'unit')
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
                : row.kind === 'unit' && !row.binding
                  ? ' · No framework'
                  : ''}
            </small>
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
        <button
          className="org-link"
          disabled={filtered || !branches.length}
          onClick={() =>
            setExpanded(
              expanded.size
                ? new Set()
                : new Set(branches.map((r) => r.unitId)),
            )
          }
        >
          {expanded.size ? 'Collapse all' : 'Expand all'}
        </button>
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
  return 'Snapshot ' + c.id + ' · ' + captureTime(c)
}

function SnapshotList({ captures, drafts, open, resume, busy }) {
  return (
    <>
      {!!drafts.length && (
        <section className="org-card">
          <h3>Awaiting your review</h3>
          {drafts.map((d) => (
            <div key={d.id} className="org-review-row">
              <div>
                <strong>{captureTime(d)}</strong>
                <small>
                  {d.units} functional units ·{' '}
                  {d.cycleName || 'Standalone capture'}
                </small>
              </div>
              <button
                className="fa-action"
                disabled={busy}
                onClick={() => resume(d.id)}
              >
                Review capture
              </button>
            </div>
          ))}
        </section>
      )}
      <section className="org-card">
        <h3>Saved snapshots</h3>
        {captures.length ? (
          <div className="org-register">
            <table>
              <thead>
                <tr>
                  <th>Snapshot</th>
                  <th>Functional units</th>
                  <th>Linked assessment cycles</th>
                </tr>
              </thead>
              <tbody>
                {captures.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <button
                        className="org-link"
                        disabled={busy}
                        onClick={() => open(c.id, '')}
                      >
                        Snapshot {c.id}
                      </button>
                      <small>
                        {captureTime(c)} ·{' '}
                        {c.sourceMode === 'sample'
                          ? 'Sample hierarchy'
                          : 'Sai Connect'}
                      </small>
                    </td>
                    <td data-label="Functional units">{c.units}</td>
                    <td data-label="Linked assessment cycles">
                      {c.cycles.length
                        ? c.cycles.map((cycle) => (
                            <div key={cycle.id}>
                              {cycle.currentLink ? (
                                <>
                                  <button
                                    className="org-link"
                                    disabled={busy}
                                    onClick={() => open(c.id, cycle.id)}
                                  >
                                    {cycle.name}
                                  </button>{' '}
                                  · {cycleStatusLabel(cycle.status)}
                                </>
                              ) : (
                                <small>{cycle.name} · Previous snapshot</small>
                              )}
                            </div>
                          ))
                        : 'Unlinked'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No saved snapshots yet.</p>
        )}
      </section>
    </>
  )
}
function CaptureReview({ id, api, onDone, busy, setBusy }) {
  const [data, setData] = useState(null),
    [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    setData(null)
    setError('')
    api('viewCaptureReview', { reviewId: id })
      .then((r) => active && setData(r))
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
            {data.draft.cycleName && (
              <p>
                Finalizing will link this snapshot to{' '}
                <strong>{data.draft.cycleName}</strong>.
              </p>
            )}
            <div className="fa-actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() => finish(true)}
              >
                Finalize and save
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
          <Hierarchy rows={data.rows} selected={new Set()} preview />
        </>
      )}
    </>
  )
}

export function OrganisationSnapshots({
  cycles,
  initialCycle,
  initialReview,
  configure,
  publish,
  api,
  refresh,
  guard,
}) {
  const [screen, setScreen] = useState(
    initialReview ? 'review' : initialCycle ? 'detail' : 'list',
  )
  const [reviewId, setReviewId] = useState(initialReview)
  const [drafts, setDrafts] = useState([])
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
  const [reload, setReload] = useState(0),
    carry = useRef(null)
  const comparison = useRef('')
  const cycle = cycles.find((c) => c.id === cycleId)
  const capture = captures?.find((c) => c.id === captureId)
  const linked = !!review && review.cycle.captureId === captureId
  const compatible =
    !capture || !review || capture.sourceMode === review.sourceMode
  const draft = review?.cycle.status === 'DRAFT'
  const editable = configure && compatible && (!cycleId || draft)
  const rows = useMemo(
    () =>
      linked
        ? review.rows
        : libraryRows.map((r) => ({
            ...r,
            binding: cycle ? cycle.bindings[r.category] : 1,
          })),
    [linked, review, libraryRows, cycle],
  )
  const saved = useMemo(
    () =>
      new Set(
        (review?.rows || [])
          .filter(
            (r) =>
              r.selected && (review.cycle.status !== 'DRAFT' || eligible(r)),
          )
          .map((r) => r.unitId),
      ),
    [review],
  )
  const dirty =
    selected.size !== saved.size || [...selected].some((id) => !saved.has(id))
  const pending = screen === 'detail' && editable && !!capture && dirty
  const frozen = !!cycleId && !!review && !draft
  useEffect(() => {
    guard(pending && !busy)
    return () => guard(false)
  }, [pending, busy, guard])
  useEffect(() => {
    let live = true
    setBusy(true)
    setError('')
    api('captureLibrary')
      .then(({ captures: list, drafts }) => {
        if (!live) return
        setCaptures(list)
        setDrafts(drafts)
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
        const eligibleIds = new Set(
          (view?.rows || r?.rows || [])
            .filter(
              (row) =>
                eligible(row) && (!cycle || cycle.bindings[row.category]),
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
        setSelected(
          new Set(
            [...ids].filter(
              (id) => (r && r.cycle.status !== 'DRAFT') || eligibleIds.has(id),
            ),
          ),
        )
        carry.current = null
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
      window.confirm('Discard the unsaved selection for this snapshot?')
    )
  }
  function chooseCapture(id) {
    if (!mayLeave()) return
    carry.current = null
    setNotice('')
    setError('')
    comparison.current = ''
    setCaptureId(id)
    if (frozen) setCycleId('')
  }
  function chooseCycle(id) {
    if (cycleId && !mayLeave()) return
    carry.current = !cycleId && selected.size ? selected : null
    comparison.current = ''
    setReview(null)
    setCycleId(id)
    setNotice('')
    setError('')
  }
  function toggle(ids, on) {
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
    if (!mayLeave()) return
    setBusy(true)
    setError('')
    setNotice('')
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
    } finally {
      setBusy(false)
    }
  }
  function backToList() {
    if (!mayLeave()) return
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
    if (result.captureId) {
      openDetail(result.captureId, result.cycleId || '')
      setNotice('Snapshot ' + result.captureId + ' saved.')
    } else {
      setScreen('list')
      setError('')
      setNotice('Capture discarded.')
    }
  }
  async function run(action, params = {}, message = '') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api(action, {
        cycleId,
        revision: review.cycle.revision,
        compareCycleId: comparison.current || undefined,
        ...params,
      })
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
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function apply() {
    if (
      !review.cycle.generation ||
      window.confirm(
        'Replace the current snapshot and coverage for ' +
          cycle.name +
          ' with these ' +
          selected.size +
          ' selected units?',
      )
    )
      run(
        'applyCapture',
        { captureId, units: [...selected] },
        'Snapshot and coverage saved to ' + cycle.name + '.',
      )
  }
  const candidates = cycles.filter(
    (c) =>
      c.status === 'draft' ||
      c.id === cycleId ||
      (captureId && c.captureId === captureId),
  )
  const selectedUnits = rows.filter((r) => selected.has(r.unitId))
  return (
    <section className="org-page" aria-label="Organisational snapshots">
      <header className="org-page-header">
        <div>
          <h2>Organisational snapshots</h2>
          <p>
            Browse a captured hierarchy and choose the units that participate in
            an assessment cycle.
          </p>
        </div>
        {screen !== 'list' && (
          <button className="org-link" onClick={backToList} disabled={busy}>
            All snapshots
          </button>
        )}
        {configure && screen !== 'review' && (
          <button
            className="fa-action"
            disabled={busy}
            onClick={() => create()}
          >
            <Camera size={17} />
            Capture snapshot
          </button>
        )}
      </header>
      {error && (
        <div className="fa-error" role="alert">
          {error}{' '}
          <button
            className="org-link"
            disabled={busy}
            onClick={() => {
              if (!mayLeave()) return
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
          <div className="org-capture">
            <label className="fa-field">
              Captured snapshot
              <select
                disabled={busy || !captures.length}
                aria-label="Captured snapshot"
                value={captureId || ''}
                onChange={(e) => chooseCapture(Number(e.target.value))}
              >
                {!captureId && (
                  <option value="">
                    {captures.length
                      ? 'Choose a captured snapshot'
                      : 'No snapshots captured'}
                  </option>
                )}
                {captures.map((c) => (
                  <option key={c.id} value={c.id}>
                    {captureLabel(c)}
                  </option>
                ))}
              </select>
            </label>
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
          <div className="org-layout">
            {capture && rows.length ? (
              <Hierarchy
                key={captureId}
                rows={rows}
                selected={selected}
                toggle={toggle}
                editable={editable}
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
            <aside className="org-card org-coverage">
              <h3>Assessment coverage</h3>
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
              <div className="org-summary">
                <strong>
                  {selected.size}{' '}
                  <span>
                    {selected.size === 1 ? 'unit selected' : 'units selected'}
                  </span>
                </strong>
                {Object.entries(categories).map(([id, name]) => (
                  <div key={id}>
                    <span>{name}</span>
                    <b>
                      {selectedUnits.filter((r) => r.category === id).length} /{' '}
                      {
                        rows.filter((r) => r.category === id && eligible(r))
                          .length
                      }
                    </b>
                  </div>
                ))}
              </div>
              {editable && !!rows.length && (
                <details>
                  <summary>Select by category</summary>
                  {Object.entries(categories).map(([id, name]) => {
                    const ids = rows
                      .filter((r) => r.category === id && eligible(r))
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
                <p>Choose a draft cycle to save this selection.</p>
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
                    {!compatible && (
                      <p>
                        Choose a snapshot from the cycle’s{' '}
                        {review.sourceMode === 'sample'
                          ? 'sample hierarchy'
                          : 'Sai Connect source'}
                        .
                      </p>
                    )}
                    {capture && !linked && compatible && configure && (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={apply}
                      >
                        Use in assessment cycle
                      </button>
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
                    {linked && !dirty && review.cycle.confirmed && publish && (
                      <button
                        className="primary"
                        disabled={busy || !!review.readiness.errors.length}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Open this cycle and freeze coverage for ' +
                                selected.size +
                                ' units?',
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
                  </>
                )
              )}
            </aside>
          </div>
          {cycle && review && (linked || !capture) && (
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
              prepare={() => create(true)}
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
  const [path, setPath] = useState(data.endpoint)
  const [comparison, setComparison] = useState('')
  return (
    <details className="org-tools">
      <summary>Snapshot tools and history</summary>
      <div className="fa-stack">
        {data.readiness.warnings.map((m) => (
          <p key={m}>{m}</p>
        ))}
        {editable && (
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
        {editable && (
          <details>
            <summary>Sai Connect endpoint</summary>
            <label className="fa-field">
              Hierarchy endpoint path
              <input value={path} onChange={(e) => setPath(e.target.value)} />
            </label>
            <button
              className="fa-action"
              disabled={busy || dirty || path === data.endpoint}
              onClick={() =>
                run('saveOrganisationEndpoint', { path }, 'Endpoint saved.')
              }
            >
              Save endpoint
            </button>
          </details>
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
