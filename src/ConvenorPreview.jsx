import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { sampleSource } from './framework.js'
import { useListPreview } from './ChoiceListPicker.jsx'
import { usesChoiceList } from './data/choice-lists.js'
import { displayCode } from './data/definition-codes.js'
import { lastTwelveMonths, previewUnit, sourceLinks } from './convenor-preview.js'

function Field({ label, children, hint }) {
  return (
    <label className="fa-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

// A common phone screen, in CSS pixels, inside its frame. The whole phone is scaled to
// fit the panel, so its shape and the layout inside it are the same on every screen.
const screen = { width: 390, height: 844 }
const bezel = 12
const phone = { width: screen.width + 2 * bezel, height: screen.height + 2 * bezel }

function usePhoneScale(slot) {
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const element = slot.current
    const scroller = element.closest('.fa-phone-column, .fa-dialog-body') || document.documentElement
    const layout = element.parentElement
    function fit() {
      const style = getComputedStyle(scroller)
      const height = scroller.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0)
      const next = Math.max(0.5, Math.min(1, height / phone.height, layout.clientWidth / phone.width))
      setScale((current) => (Math.abs(current - next) < 0.005 ? current : next))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(scroller)
    observer.observe(layout)
    return () => observer.disconnect()
  }, [slot])
  return scale
}

// The Samithi data loaded last, so the next preview of the same edition opens with it.
let remembered = null
const links = (catalog) =>
  JSON.stringify([
    (catalog.questions || []).map(sourceLinks),
    (catalog.dataPoints || []).map((p) => [p.id, p.path, p.active]),
  ])

// The convenor's form on a phone, for a framework edition, draft or published.
// The phone runs the convenor's screens; this panel chooses the data it starts from.
// Answers stay in the phone and are never sent or saved.
export function ConvenorPreview({ catalog, api, edition, startAt, question, canLoad, SampleData }) {
  const [loaded, setLoaded] = useState(() =>
    canLoad && remembered?.edition === edition ? remembered : null,
  )
  const [mode, setMode] = useState(loaded ? 'samithi' : 'sample')
  const [sample, setSample] = useState(sampleSource)
  const [run, setRun] = useState(0)
  const [status, setStatus] = useState(null)
  const restart = () => setRun((n) => n + 1)
  const listed = useListPreview(usesChoiceList(catalog.questions), sample)
  const current = useMemo(() => links(catalog), [catalog])
  const live = mode === 'samithi' && loaded
  const message = {
    type: 'convenor-preview',
    catalog,
    source: live ? loaded.source : listed.source,
    unit: live ? loaded.unit : previewUnit,
    period: live ? loaded.period : null,
    startAt,
    // A new run starts the form again. Sample data restarts once its activity lists arrive.
    run: [mode, live ? loaded.stamp : listed.source.data?.activityMasters ? 'sample+lists' : 'sample', run].join('/'),
  }
  const frame = useRef(null)
  const latest = useRef(message)
  latest.current = message
  const ready = useRef(false)
  const slot = useRef(null)
  const scale = usePhoneScale(slot)
  useEffect(() => {
    function receive(event) {
      if (event.source !== frame.current?.contentWindow || event.origin !== location.origin) return
      if (event.data?.type === 'convenor-preview-ready') {
        ready.current = true
        event.source.postMessage(latest.current, location.origin)
      }
      if (event.data?.type === 'convenor-preview-status') setStatus(event.data)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  // Edits reach the phone as they are typed; its answers are kept.
  useEffect(() => {
    if (!ready.current) return
    const timer = setTimeout(
      () => frame.current?.contentWindow?.postMessage(latest.current, location.origin),
      120,
    )
    return () => clearTimeout(timer)
  }, [catalog, message.source, message.run, startAt])
  const opened = startAt && catalog.questions.find((q) => q.id === startAt)
  return (
    <div className="cp-layout">
      <div className="cp-controls fa-stack">
        <p className="fa-note">
          The form as a convenor sees it on a phone. Answers stay in this preview and are never saved.
        </p>
        <fieldset className="cp-choice">
          <legend>Start the form with</legend>
          <label className="fa-tick">
            <input
              type="radio"
              checked={mode === 'sample'}
              onChange={() => {
                setMode('sample')
                restart()
              }}
            />
            Sample data
          </label>
          {canLoad && (
            <label className="fa-tick">
              <input
                type="radio"
                checked={mode === 'samithi'}
                onChange={() => {
                  setMode('samithi')
                  restart()
                }}
              />
              A Samithi's Sai Connect data
            </label>
          )}
        </fieldset>
        {mode === 'samithi' && (
          <SamithiData
            api={api}
            loaded={loaded}
            question={question}
            stale={Boolean(loaded) && loaded.links !== current}
            onLoaded={(data) => {
              const next = { ...data, edition, links: current, stamp: Date.now() }
              remembered = next
              setLoaded(next)
            }}
          />
        )}
        {mode === 'sample' && catalog.dataPoints?.length > 0 && SampleData && (
          <details className="fa-disclosure">
            <summary>Change the sample Sai Connect data</summary>
            <SampleData
              catalog={catalog}
              source={sample}
              change={(next) => {
                setSample(next)
                restart()
              }}
              question={question}
            />
          </details>
        )}
        {mode === 'sample' && listed.note && <small role="status">{listed.note}</small>}
        {status?.hidden && opened && status.run === message.run && (
          <p className="fa-note" role="status">
            {displayCode(opened)} is hidden for these answers. In the phone, answer the earlier
            questions it depends on.
          </p>
        )}
        <button type="button" className="fa-action" onClick={restart}>
          <RotateCcw size={16} aria-hidden="true" />
          Start the form again
        </button>
      </div>
      <div className="cp-phone-slot" ref={slot}
        style={{ width: phone.width * scale, height: phone.height * scale }}>
        <div className="cp-phone" style={{ transform: `scale(${scale})` }}>
          <iframe ref={frame} title="Convenor form on a phone" src="/?convenor-preview"
            width={screen.width} height={screen.height} />
        </div>
      </div>
    </div>
  )
}

function SamithiData({ api, loaded, question, stale, onLoaded }) {
  const [picking, setPicking] = useState(!loaded)
  const [term, setTerm] = useState('')
  const [found, setFound] = useState({ term: '', units: [], error: '' })
  const [chosen, setChosen] = useState(loaded?.samithi || null)
  const [period, setPeriod] = useState(loaded?.period || lastTwelveMonths())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The editor re-renders as it is typed in; the search runs only when its text changes.
  const request = useRef(api)
  request.current = api
  const search = term.trim()
  useEffect(() => {
    if (!picking || search.length < 2) return
    let current = true
    const timer = setTimeout(() => {
      request.current('previewUnits', { search }).then(
        ({ units }) => current && setFound({ term: search, units, error: '' }),
        (e) => current && setFound({ term: search, units: [], error: e.message }),
      )
    }, 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [picking, search])
  async function load() {
    setBusy(true)
    setError('')
    try {
      const result = await api('previewSaiConnect', {
        samithiId: chosen.id,
        from: period.from,
        to: period.to,
        ...(question && { question }),
      })
      onLoaded({
        samithi: chosen,
        period,
        source: result.source,
        unit: {
          ...result.unit,
          samithi: result.unit.samithi || chosen.name || 'Samithi ' + chosen.id,
          district: result.unit.district || chosen.district,
          state: result.unit.state || chosen.state,
        },
      })
      setPicking(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const label = (unit) => unit.name || 'Sai Connect ID ' + unit.id
  if (!picking && loaded)
    return (
      <div className="fa-stack">
        <p>
          <strong>{label(loaded.samithi)}</strong>
          <br />
          <small>
            {[loaded.samithi.district, loaded.samithi.state, 'Sai Connect ID ' + loaded.samithi.id]
              .filter(Boolean)
              .join(' · ')}
            <br />
            Reporting period {loaded.period.from} to {loaded.period.to}
          </small>
        </p>
        {stale && (
          <p className="fa-note" role="status">
            Sai Connect links changed since this data was loaded. Load it again to see them.
          </p>
        )}
        <div className="fa-line">
          {stale && (
            <button type="button" className="fa-action" disabled={busy} onClick={load}>
              {busy ? 'Loading…' : 'Load the data again'}
            </button>
          )}
          <button type="button" className="fa-action" onClick={() => setPicking(true)}>
            Choose another Samithi or period
          </button>
        </div>
        {error && <p role="alert" className="fa-error">{error}</p>}
      </div>
    )
  const digits = /^[1-9]\d{0,14}$/.test(search)
  const units = found.term === search ? found.units : []
  return (
    <div className="fa-stack">
      <Field label="Samithi or Bhajan Mandali" hint="Search by name, district or Sai Connect ID.">
        <input
          type="search"
          value={term}
          placeholder="For example, Jayanagar"
          onChange={(e) => setTerm(e.target.value)}
        />
      </Field>
      {search.length >= 2 && (
        <ul className="cp-results" aria-label="Matching Samithis">
          {units.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                aria-pressed={chosen?.id === u.id}
                className={chosen?.id === u.id ? 'selected' : ''}
                onClick={() => setChosen(u)}
              >
                <strong>{label(u)}</strong>
                <small>{[u.district, u.state, 'Sai Connect ID ' + u.id].filter(Boolean).join(' · ')}</small>
              </button>
            </li>
          ))}
          {digits && !units.some((u) => u.id === search) && (
            <li>
              <button
                type="button"
                aria-pressed={chosen?.id === search}
                className={chosen?.id === search ? 'selected' : ''}
                onClick={() => setChosen({ id: search })}
              >
                <strong>Use Sai Connect ID {search}</strong>
                <small>For a Samithi not in the latest organisation snapshot</small>
              </button>
            </li>
          )}
          {found.term === search && !units.length && !digits && !found.error && (
            <li><small>No Samithi in the latest organisation snapshot matches.</small></li>
          )}
          {found.error && found.term === search && <li><small role="alert">{found.error}</small></li>}
        </ul>
      )}
      {chosen && (
        <p>
          Chosen: <strong>{label(chosen)}</strong>
          {chosen.name && <small> · Sai Connect ID {chosen.id}</small>}
        </p>
      )}
      <fieldset className="cp-period">
        <legend>Reporting period</legend>
        <Field label="From">
          <input
            type="date"
            required
            value={period.from}
            max={period.to}
            onChange={(e) => setPeriod({ ...period, from: e.target.value })}
          />
        </Field>
        <Field label="To">
          <input
            type="date"
            required
            value={period.to}
            min={period.from}
            onChange={(e) => setPeriod({ ...period, to: e.target.value })}
          />
        </Field>
        <small>The last 12 months are filled in. Confirm or change the period, then load the data.</small>
      </fieldset>
      <div className="fa-line">
        <button
          type="button"
          className="fa-action accent"
          disabled={!chosen || !period.from || !period.to || period.from > period.to || busy}
          onClick={load}
        >
          {busy ? 'Loading the Samithi data…' : 'Confirm period and load data'}
        </button>
        {loaded && (
          <button type="button" className="fa-action" onClick={() => setPicking(false)}>
            Keep {label(loaded.samithi)}
          </button>
        )}
      </div>
      {error && <p role="alert" className="fa-error">{error}</p>}
    </div>
  )
}
