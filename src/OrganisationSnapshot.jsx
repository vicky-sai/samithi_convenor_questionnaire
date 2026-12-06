import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AdminDialog } from './AdminDialog.jsx'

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
export function OrganisationSnapshot({
  cycle,
  cycles,
  api,
  close,
  configure,
  publish,
}) {
  const [data, setData] = useState(null),
    [selected, select] = useState(new Set()),
    [path, setPath] = useState('')
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const [filter, setFilter] = useState({
    name: '',
    state: '',
    district: '',
    category: '',
    included: '',
  })
  const [identity, setIdentity] = useState({
    oldLevel: '',
    oldLocale: '',
    newLevel: '',
    newLocale: '',
    reason: '',
  })
  const [comparison, setComparison] = useState('')
  const [expanded, setExpanded] = useState(new Set())
  function accept(result) {
    setData(result)
    select(
      new Set(
        result.rows
          .filter(
            (r) =>
              r.selected && (result.cycle.status !== 'DRAFT' || eligible(r)),
          )
          .map((r) => r.unitId),
      ),
    )
    setPath(result.endpoint)
  }
  useEffect(() => {
    let live = true
    api('organisationSnapshot', { cycleId: cycle.id })
      .then((r) => {
        if (live) {
          accept(r)
          setExpanded(
            new Set(
              r.rows.filter((x) => x.kind === 'national').map((x) => x.unitId),
            ),
          )
        }
      })
      .catch((e) => live && setError(e.message))
      .finally(() => live && setBusy(false))
    return () => {
      live = false
    }
  }, [cycle.id])
  async function run(action, extra = {}, message = '') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      accept(
        await api(action, {
          cycleId: cycle.id,
          revision: data?.cycle.revision,
          compareCycleId: comparison || undefined,
          ...extra,
        }),
      )
      setNotice(message)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const rows = data?.rows || []
  const tree = useMemo(
    () => coverageTree(rows, filter, selected),
    [rows, filter, selected],
  )
  const editable = configure && data?.cycle.status === 'DRAFT',
    draft = data?.cycle.status === 'DRAFT'
  const dirty = rows.some((r) => Boolean(r.selected) !== selected.has(r.unitId))
  const filtered = Object.values(filter).some(Boolean)
  const chosen = rows.filter((r) => selected.has(r.unitId))
  function toggle(ids, on) {
    select((old) => {
      const next = new Set(old)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
    setNotice('')
  }
  function branch(row) {
    if (!tree.visible.has(row.unitId)) return null
    const ids = tree.leaves.get(row.unitId) || [],
      children = tree.children.get(row.unitId) || []
    const open = filtered || expanded.has(row.unitId)
    return (
      <li key={row.unitId}>
        <div className="org-node">
          <Check
            label={'Include ' + row.name}
            selected={ids.filter((id) => selected.has(id)).length}
            total={ids.length}
            disabled={!editable || busy}
            change={(on) => toggle(ids, on)}
          />
          {children.length ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={() =>
                setExpanded((old) => {
                  const next = new Set(old)
                  if (next.has(row.unitId)) next.delete(row.unitId)
                  else next.add(row.unitId)
                  return next
                })
              }
            >
              {open ? '▾' : '▸'} {row.name}
            </button>
          ) : (
            <span>{row.name}</span>
          )}
          <small>
            {row.kind === 'unit'
              ? row.category === 'samithi'
                ? 'Samithi'
                : 'Bhajan Mandali'
              : row.kind}
            {row.active === 0
              ? ' · Inactive'
              : row.kind === 'unit' && !row.binding
                ? ' · No framework'
                : ''}
          </small>
        </div>
        {open && children.length > 0 && <ul>{children.map(branch)}</ul>}
      </li>
    )
  }
  return (
    <AdminDialog
      drawer
      title="Organisational snapshot"
      onClose={() => !busy && close()}
    >
      <div className="fa-dialog-body fa-stack org-snapshot">
        <h3>{cycle.name}</h3>
        {error && (
          <p role="alert" className="fa-error">
            {error}{' '}
            <button
              className="fa-action"
              disabled={busy || dirty}
              onClick={() => run('organisationSnapshot')}
            >
              Reload
            </button>
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {busy && <p role="status">Processing…</p>}
        {data && (
          <>
            {data.sourceMode === 'sample' &&
              (draft || data.cycle.generation) && (
                <p className="fa-note">
                  <strong>Sample hierarchy</strong> · Example organisations for
                  testing assessment coverage.
                </p>
              )}
            {editable && (
              <details>
                <summary>Sai Connect endpoint</summary>
                <label className="fa-field">
                  Hierarchy endpoint path
                  <input
                    value={path}
                    onChange={(e) => setPath(e.target.value)}
                  />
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
            {data.cycle.generation ? (
              <p>
                Captured {rows[0]?.captured} UTC ·{' '}
                {rows.filter((r) => r.kind === 'national').length} national ·{' '}
                {rows.filter((r) => r.kind === 'state').length} states ·{' '}
                {rows.filter((r) => r.kind === 'district').length} districts ·{' '}
                {rows.filter((r) => r.kind === 'unit').length} functional units
              </p>
            ) : (
              <p>
                {draft
                  ? 'Generate the hierarchy to configure coverage.'
                  : 'This cycle predates managed organisational snapshots.'}
              </p>
            )}
            {editable && (
              <button
                className="fa-action"
                disabled={busy || dirty}
                onClick={() =>
                  run(
                    data.cycle.generation
                      ? 'regenerateSnapshot'
                      : 'generateSnapshot',
                    {},
                    'Snapshot generated. Review coverage before confirming.',
                  )
                }
              >
                {data.cycle.generation
                  ? 'Regenerate draft snapshot'
                  : 'Generate organisational snapshot'}
              </button>
            )}
            {data.cycle.generation && (
              <>
                <h3>Assessment coverage</h3>
                <div className="fa-cols">
                  {Object.entries(categories).map(([key, label]) => (
                    <div key={key}>
                      <strong>{label}</strong> ·{' '}
                      {chosen.filter((r) => r.category === key).length} of{' '}
                      {rows.filter((r) => r.category === key).length} included
                      {editable && (
                        <button
                          className="fa-action"
                          disabled={busy}
                          onClick={() =>
                            toggle(
                              rows
                                .filter(
                                  (r) => r.category === key && eligible(r),
                                )
                                .map((r) => r.unitId),
                              true,
                            )
                          }
                        >
                          Include all {label}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <label className="fa-field">
                  Find an organisation
                  <input
                    type="search"
                    value={filter.name}
                    onChange={(e) =>
                      setFilter({ ...filter, name: e.target.value })
                    }
                  />
                </label>
                <div className="fa-cols">
                  {[
                    [
                      'state',
                      'State',
                      rows
                        .filter((r) => r.kind === 'state')
                        .map((r) => [r.unitId, r.name]),
                    ],
                    [
                      'district',
                      'District',
                      rows
                        .filter(
                          (r) =>
                            r.kind === 'district' &&
                            (!filter.state ||
                              String(r.stateId) === filter.state),
                        )
                        .map((r) => [r.unitId, r.name]),
                    ],
                    ['category', 'Category', Object.entries(categories)],
                    [
                      'included',
                      'Coverage',
                      [
                        ['yes', 'Included'],
                        ['no', 'Excluded'],
                      ],
                    ],
                  ].map(([key, label, options]) => (
                    <label key={key} className="fa-field">
                      {label}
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
                        {options.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                {editable && filtered && (
                  <small>
                    Selecting a branch includes all eligible units in that
                    branch, including hidden results.
                  </small>
                )}
                <ul className="org-tree">
                  {(tree.children.get(null) || []).map(branch)}
                </ul>
                {!tree.visible.size && <p>No matching organisations.</p>}
                <strong>
                  {selected.size} functional units selected
                  {dirty
                    ? ' · Unsaved changes'
                    : data.cycle.confirmed
                      ? ' · Confirmed'
                      : ''}
                </strong>
                {data.readiness.errors.map((m) => (
                  <p className="fa-error" key={m}>
                    {m}
                  </p>
                ))}
                {data.readiness.warnings.map((m) => (
                  <p key={m}>{m}</p>
                ))}
                <div className="org-actions">
                  {draft && (
                    <button
                      className="fa-action"
                      disabled={dirty || busy}
                      onClick={() =>
                        run('validateSnapshot', {}, 'Readiness checked.')
                      }
                    >
                      Validate readiness
                    </button>
                  )}
                  {editable && (
                    <button
                      className="fa-action"
                      disabled={busy || !dirty}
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
                  {editable && (
                    <button
                      className="fa-action"
                      disabled={
                        busy ||
                        dirty ||
                        !!data.cycle.confirmed ||
                        !!data.readiness.errors.length
                      }
                      onClick={() =>
                        run('confirmCoverage', {}, 'Coverage confirmed.')
                      }
                    >
                      Confirm coverage
                    </button>
                  )}
                  {draft && publish && (
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        dirty ||
                        !data.cycle.confirmed ||
                        !!data.readiness.errors.length
                      }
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
                </div>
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
                        .filter(
                          (c) => c.id !== cycle.id && c.snapshotGeneration,
                        )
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
                    Evidence that both identifiers belong to the same
                    organisation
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
          </>
        )}
      </div>
    </AdminDialog>
  )
}
