import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { sampleSource } from './framework.js'
import { useListPreview } from './ChoiceListPicker.jsx'
import { usesChoiceList } from './data/choice-lists.js'
import { displayCode } from './data/definition-codes.js'
import { lastTwelveMonths, previewUnit, sourceLinks } from './convenor-preview.js'
import { memberIdentifier } from './data/sai-access.js'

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
export function ConvenorPreview({ catalog, api, edition, startAt, question, canLoad, SampleData, level = 'unit' }) {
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
    // The framework's level: only a Samithi and Bhajan Mandali form shows the guidelines.
    level,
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
  const [identifier, setIdentifier] = useState('')
  const [found, setFound] = useState(null)
  const [finding, setFinding] = useState(false)
  const [chosen, setChosen] = useState(loaded?.samithi || null)
  const [period, setPeriod] = useState(loaded?.period || lastTwelveMonths())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The Samithi is found from its convenor's roles in Sai Connect, or by name in the snapshot.
  const [by, setBy] = useState('convenor')
  const [term, setTerm] = useState('')
  const [searched, setSearched] = useState({ term: '', units: [], error: '' })
  const valid = Boolean(memberIdentifier(identifier))
  // The editor re-renders as it is typed in; the search runs only when its text changes.
  const request = useRef(api)
  request.current = api
  const search = term.trim()
  useEffect(() => {
    if (!picking || by !== 'name' || search.length < 2) return
    let current = true
    const timer = setTimeout(() => {
      request.current('previewUnits', { search }).then(
        ({ units }) => current && setSearched({ term: search, units, error: '' }),
        (e) => current && setSearched({ term: search, units: [], error: e.message }),
      )
    }, 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [picking, by, search])
  function findBy(next) {
    setBy(next)
    setFound(null)
    setChosen(null)
    setError('')
  }
  // Sai Connect finds the Samithi or Bhajan Mandali from the convenor's roles.
  async function find() {
    setFinding(true)
    setError('')
    setFound(null)
    setChosen(null)
    try {
      const { units } = await api('previewConvenor', { identifier: identifier.trim() })
      setFound(units)
      if (units.length === 1) setChosen(units[0])
    } catch (e) {
      setError(e.message)
    } finally {
      setFinding(false)
    }
  }
  // Loading again reuses the loaded Samithi and period, whatever was typed since.
  async function load(unit, range) {
    setBusy(true)
    setError('')
    try {
      const result = await api('previewSaiConnect', {
        samithiId: unit.id,
        from: range.from,
        to: range.to,
        ...(question && { question }),
      })
      const samithi = {
        id: unit.id,
        name: result.unit.samithi || unit.name,
        district: result.unit.district || unit.district,
        state: result.unit.state || unit.state,
      }
      onLoaded({
        samithi,
        period: range,
        source: result.source,
        unit: { ...result.unit, samithi: samithi.name || 'Samithi ' + unit.id },
      })
      setChosen(samithi)
      setPeriod(range)
      setPicking(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const label = (unit) => unit.name || 'Sai Connect ID ' + unit.id
  // A convenor's unit shows the convenor's roles there; a snapshot unit, its district and state.
  const details = (unit) =>
    (unit.designations?.length ? [unit.designations.join(', ')] : [unit.district, unit.state]).filter(Boolean)
  const choices = (units) =>
    units.map((u) => (
      <li key={u.id}>
        <button
          type="button"
          aria-pressed={chosen?.id === u.id}
          className={chosen?.id === u.id ? 'selected' : ''}
          onClick={() => setChosen(u)}
        >
          <strong>{label(u)}</strong>
          <small>{[...details(u), 'Sai Connect ID ' + u.id].join(' · ')}</small>
        </button>
      </li>
    ))
  const units = searched.term === search ? searched.units : []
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
            <button type="button" className="fa-action" disabled={busy} onClick={() => load(loaded.samithi, loaded.period)}>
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
  return (
    <div className="fa-stack">
      <fieldset className="cp-choice">
        <legend>Find the Samithi by</legend>
        <label className="fa-tick">
          <input type="radio" checked={by === 'convenor'} onChange={() => findBy('convenor')} />
          Convenor’s Sai Connect ID or mobile
        </label>
        <label className="fa-tick">
          <input type="radio" checked={by === 'name'} onChange={() => findBy('name')} />
          Name in the organisation snapshot
        </label>
      </fieldset>
      {by === 'convenor' && (
        <Field
          label="Sai Connect ID or mobile number"
          hint="The Samithi or Bhajan Mandali is found from the convenor’s roles in Sai Connect."
        >
          <input
            inputMode="numeric"
            autoComplete="off"
            value={identifier}
            placeholder="6-digit Sai Connect ID or 10-digit mobile"
            onChange={(e) => {
              setIdentifier(e.target.value)
              setFound(null)
              setChosen(null)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              if (valid && !finding) find()
            }}
          />
        </Field>
      )}
      {by === 'convenor' && (
        <div className="fa-line">
          <button type="button" className="fa-action" disabled={!valid || finding} onClick={find}>
            {finding ? 'Finding the Samithi…' : 'Find the Samithi'}
          </button>
        </div>
      )}
      {by === 'convenor' && found?.length > 1 && (
        <ul className="cp-results" aria-label="Samithis and Bhajan Mandalis of this member">
          {choices(found)}
        </ul>
      )}
      {by === 'name' && (
        <Field label="Samithi or Bhajan Mandali" hint="Search by name, district or Sai Connect ID.">
          <input
            type="search"
            value={term}
            placeholder="For example, Jayanagar"
            onChange={(e) => setTerm(e.target.value)}
          />
        </Field>
      )}
      {by === 'name' && search.length >= 2 && (
        <ul className="cp-results" aria-label="Matching Samithis">
          {choices(units)}
          {searched.term === search && !units.length && !searched.error && (
            <li>
              <small>
                No Samithi in the latest organisation snapshot matches. A Samithi missing there can be
                found from its convenor’s Sai Connect ID or mobile.
              </small>
            </li>
          )}
          {searched.error && searched.term === search && <li><small role="alert">{searched.error}</small></li>}
        </ul>
      )}
      {chosen && (
        <p>
          Samithi: <strong>{label(chosen)}</strong>
          {details(chosen).length > 0 && <small> · {details(chosen).join(' · ')}</small>}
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
          onClick={() => load(chosen, period)}
        >
          {busy ? 'Loading the Samithi data…' : 'Confirm period and load data'}
        </button>
        {loaded && (
          <button
            type="button"
            className="fa-action"
            onClick={() => {
              setIdentifier('')
              setTerm('')
              setFound(null)
              setChosen(loaded.samithi)
              setPeriod(loaded.period)
              setError('')
              setPicking(false)
            }}
          >
            Keep {label(loaded.samithi)}
          </button>
        )}
      </div>
      {error && <p role="alert" className="fa-error">{error}</p>}
    </div>
  )
}
