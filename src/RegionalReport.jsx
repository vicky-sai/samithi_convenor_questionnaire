import React, { useState } from 'react'
import { ResponseList } from './Assessment.jsx'
export function RegionalReport({ state, api, lang, cycleSelector }) {
  const [term, setTerm] = useState(''),
    [area, setArea] = useState(''),
    [detail, setDetail] = useState(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const rights = state.rights,
    rows = state.report || [],
    districts = [
      ...new Set(rows.map((r) => r.state + ' · ' + r.district)),
    ].sort()
  const filtered = rows.filter(
    (r) =>
      (!area || r.state + ' · ' + r.district === area) &&
      [r.name, r.samithi, r.district, r.state].some((v) =>
        v.toLowerCase().includes(term.toLowerCase()),
      ),
  )
  async function run(work) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const open = (phone, versionRevision) =>
    run(async () =>
      setDetail(await api('viewResponse', { phone, versionRevision })),
    )
  const download = () =>
    run(async () => {
      const { records } = await api('exportReport'),
        url = URL.createObjectURL(
          new Blob([JSON.stringify(records, null, 2)], {
            type: 'application/json',
          }),
        )
      const a = document.createElement('a')
      a.href = url
      a.download = 'sdf-unit-status.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  return (
    <section className="sdf-flow" aria-label="Unit monitoring">
      {cycleSelector}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {rights.includes('export') && (
        <button className="secondary" disabled={busy} onClick={download}>
          Download unit status
        </button>
      )}
      {detail ? (
        <div className="card sdf-question">
          <button className="back" onClick={() => setDetail(null)}>
            ‹ Units
          </button>
          <h2>{detail.record.unit.samithi}</h2>
          <p>
            Framework v{detail.record.version} · {detail.record.source.provider}{' '}
            · {detail.record.source.period.from} –{' '}
            {detail.record.source.period.to}
          </p>
          {detail.history.length > 0 && (
            <label>
              Submission history
              <select
                defaultValue=""
                onChange={(e) =>
                  open(
                    detail.record.unit.phone,
                    e.target.value === '' ? undefined : Number(e.target.value),
                  )
                }
              >
                <option value="">Current revision</option>
                {detail.history.map((h) => (
                  <option key={h.revision} value={h.revision}>
                    {h.submitted_at} · Revision {h.revision}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ResponseList
            catalog={detail.catalog}
            record={detail.record}
            lang={lang}
          />
        </div>
      ) : (
        <>
          {rights.includes('dashboard') && (
            <>
              <div className="card sdf-top">
                <h2>Unit overview</h2>
                <p>
                  {rows.length} units ·{' '}
                  {rows.filter((r) => r.has_submitted).length} submitted
                </p>
                <label>
                  Find a Samithi or convenor
                  <input
                    type="search"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                  />
                </label>
                <label>
                  District
                  <select
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                  >
                    <option value="">All authorised districts</option>
                    {districts.map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
                {districts.map((d) => {
                  const g = rows.filter(
                    (r) => r.state + ' · ' + r.district === d,
                  )
                  return (
                    <small key={d}>
                      {d} · {g.filter((r) => r.has_submitted).length} /{' '}
                      {g.length} submitted
                    </small>
                  )
                })}
              </div>
              <div className="sdf-unit-grid">
                {filtered.map((r) => (
                  <article key={r.phone} className="card sdf-unit">
                    <small>
                      {r.state} · {r.district}
                    </small>
                    <h2>{r.samithi}</h2>
                    <p>
                      {r.name} · {r.category}
                    </p>
                    <small>{r.percent ?? 0}% complete</small>
                    {r.corrections?.length > 0 && (
                      <small>
                        Correction requested · {r.corrections.join(', ')}
                      </small>
                    )}
                    <strong>
                      {r.has_submitted
                        ? 'Submitted'
                        : r.revision == null
                          ? 'Yet to start'
                          : 'In progress'}
                    </strong>
                    {r.version && <small>Framework v{r.version}</small>}
                    {rights.includes('responses') && r.revision != null && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => open(r.phone)}
                      >
                        View responses
                      </button>
                    )}
                  </article>
                ))}
              </div>
              {!filtered.length && <p>No matching units.</p>}
            </>
          )}
          {rights.includes('responses') && !rights.includes('dashboard') && (
            <form
              className="card sdf-question"
              onSubmit={(e) => {
                e.preventDefault()
                open(e.currentTarget.phone.value)
              }}
            >
              <label>
                Unit convenor number
                <input name="phone" pattern="[0-9]{10}" required />
              </label>
              <button className="primary">Open responses</button>
            </form>
          )}
        </>
      )}
    </section>
  )
}
