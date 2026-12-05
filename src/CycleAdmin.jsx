import React, { useState } from 'react'
import { AdminDialog } from './AdminDialog.jsx'

export function CycleAdmin({ cycles, frameworks, api, refresh }) {
  const [draft, setDraft] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  const set = (k, v) => setDraft((prev) => ({ ...prev, [k]: v }))
  function edit(c) {
    setDraft(
      c || {
        name: '',
        dateFrom: '',
        dateTo: '',
        opensOn: '',
        closesOn: '',
        status: 'draft',
        bindings: Object.fromEntries(
          frameworks.filter((f) => f.published).map((f) => [f.id, f.published]),
        ),
      },
    )
    setError('')
    setMessage('')
  }
  const close = () => {
    if (!busy) {
      setDraft(null)
      setError('')
    }
  }
  const frozen =
    draft?.id && cycles.find((c) => c.id === draft.id)?.status !== 'draft'
  async function save(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api('saveCycle', { cycle: draft })
      await refresh()
      setDraft(null)
      setMessage('Assessment cycle saved.')
    } catch (e) {
      setError(e.message)
      if (e.status === 409) {
        await refresh()
        setDraft(null)
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="fa-panel fa-stack">
      <div className="fa-heading-line">
        <h2>Assessment cycles</h2>
        <button
          className="fa-action"
          disabled={busy || !!draft}
          onClick={() => edit()}
        >
          Add cycle
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && !draft && (
        <p className="fa-error" role="alert">
          {error}
        </p>
      )}
      {draft && (
        <AdminDialog
          drawer
          title={draft.id ? 'Edit cycle' : 'Add cycle'}
          onClose={close}
        >
          <form onSubmit={save}>
            <div className="fa-dialog-body fa-stack">
              <label className="fa-field">
                Cycle name
                <input
                  required
                  maxLength={160}
                  value={draft.name}
                  onChange={(e) => set('name', e.target.value)}
                />
              </label>
              <fieldset className="fa-checks">
                <legend>Period covered by the answers</legend>
                <div className="fa-grid">
                  {[
                    ['dateFrom', 'Date from'],
                    ['dateTo', 'Date to'],
                  ].map(([k, l]) => (
                    <label key={k} className="fa-field">
                      {l}
                      <input
                        type="date"
                        required
                        disabled={frozen}
                        min={k === 'dateTo' ? draft.dateFrom : undefined}
                        value={draft[k]}
                        onChange={(e) => set(k, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="fa-checks">
                <legend>When forms can be submitted (India time)</legend>
                <div className="fa-grid">
                  {[
                    ['opensOn', 'Opens on'],
                    ['closesOn', 'Closes on'],
                  ].map(([k, l]) => (
                    <label key={k} className="fa-field">
                      {l}
                      <input
                        type="date"
                        min={
                          k === 'closesOn'
                            ? draft.opensOn || undefined
                            : undefined
                        }
                        value={draft[k] || ''}
                        onChange={(e) => set(k, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                <small>
                  Leave either date empty if there is no opening or closing
                  date.
                </small>
              </fieldset>
              {draft.id === 'initial' ? (
                <p>
                  This cycle keeps the questionnaire version chosen for each
                  unit category.
                </p>
              ) : (
                <fieldset className="fa-checks">
                  <legend>Categories and questionnaire versions</legend>
                  {frameworks
                    .filter((f) => f.published)
                    .map((f) => (
                      <label className="fa-field" key={f.id}>
                        {f.label}
                        <select
                          disabled={frozen}
                          value={draft.bindings[f.id] || ''}
                          onChange={(e) => {
                            const bindings = { ...draft.bindings }
                            if (e.target.value)
                              bindings[f.id] = Number(e.target.value)
                            else delete bindings[f.id]
                            set('bindings', bindings)
                          }}
                        >
                          <option value="">Do not include</option>
                          {f.versions.map((v) => (
                            <option key={v} value={v}>
                              Version {v}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                </fieldset>
              )}
              <label className="fa-field">
                Status
                <select
                  value={draft.status}
                  onChange={(e) => set('status', e.target.value)}
                >
                  {!frozen && <option value="draft">Draft</option>}
                  <option value="open">Open</option>
                  <option value="closed">Closed</option>
                </select>
              </label>
              {error && (
                <p className="fa-error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="fa-dialog-foot">
              <button
                className="secondary"
                type="button"
                disabled={busy}
                onClick={close}
              >
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                Save cycle
              </button>
            </div>
          </form>
        </AdminDialog>
      )}
      {cycles.map((c) => (
        <article className="fa-record" key={c.id}>
          <div className="fa-record-info">
            <b>{c.name}</b>
            <small>
              {c.dateFrom} – {c.dateTo} · {c.status}
            </small>
          </div>
          <button
            className="fa-action"
            aria-label={'Edit ' + c.name}
            onClick={() => edit(c)}
          >
            Edit
          </button>
        </article>
      ))}
    </section>
  )
}
