import React, { useEffect, useState } from 'react'
import { ChoiceListSettings } from './ChoiceListSettings.jsx'

export function IntegrationSettings({ api }) {
  const [saved, setSaved] = useState(null)
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    setNotice('')
    api('getOrganisationEndpoint')
      .then((result) => {
        if (active) {
          setSaved(result.path)
          setPath(result.path)
        }
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setBusy(false))
    return () => {
      active = false
    }
  }, [reload])

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api('saveOrganisationEndpoint', {
        path,
        previousPath: saved,
      })
      setSaved(result.path)
      setPath(result.path)
      setNotice('Endpoint saved.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="org-card">
      <h2>Integration settings</h2>
      <form className="fa-stack" onSubmit={save}>
        <label className="fa-field">
          Sai Connect organisational hierarchy endpoint
          <input
            required
            value={path}
            disabled={busy || saved === null}
            onChange={(e) => {
              setPath(e.target.value)
              setNotice('')
            }}
          />
          <small>Cycle captures request active organisations. Viewer sign-in uses the full hierarchy.</small>
        </label>
        <div className="fa-actions">
          <button
            className="primary"
            disabled={busy || saved === null || path === saved}
          >
            Save endpoint
          </button>
          {error && (
            <button
              type="button"
              className="fa-action"
              disabled={busy}
              onClick={() => setReload((n) => n + 1)}
            >
              Reload settings
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="fa-error">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
      </form>
      <ChoiceListSettings api={api} />
    </section>
  )
}
