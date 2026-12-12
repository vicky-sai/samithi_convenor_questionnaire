import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { choiceListPath, listChoices, listCode } from './data/choice-lists.js'

const ChoiceLists = createContext(null)

// Loads the Sai Connect choice lists, and the activities each adds, once per editor session,
// when an answer or a preview first needs them.
export function ChoiceListProvider({ api, children }) {
  const [state, setState] = useState({ status: 'idle' })
  const started = useRef(false)
  function load() {
    if (started.current) return
    started.current = true
    setState({ status: 'loading' })
    api('choiceListOptions').then(
      (r) => setState({ status: 'ready', lists: r.lists, types: r.types, error: r.error || '' }),
      (e) => setState({ status: 'failed', error: e.message }),
    )
  }
  return <ChoiceLists.Provider value={{ ...state, load }}>{children}</ChoiceLists.Provider>
}

function useChoiceLists(needed = true) {
  const lists = useContext(ChoiceLists)
  useEffect(() => {
    if (needed) lists?.load()
  }, [needed, lists?.status])
  return lists
}

const plural = (n) => n + (n === 1 ? ' activity' : ' activities')

// Where Sai Connect adds choices to a selection answer, chosen from the configured lists.
export function ChoiceListPicker({ value, onChange }) {
  const state = useChoiceLists()
  const lists = state?.lists || []
  const code = listCode(value)
  const current = lists.find((list) => list.code === code)
  const adds = state?.types && listChoices(state.types, lists.map((list) => ({ ...list, active: true })))
  const options = lists
    .filter((list) => list.active)
    .map((list) => [choiceListPath(list.code), list.name + (adds ? ' · ' + plural((adds[list.code] || []).length) : '')])
  if (value && !options.some(([path]) => path === value))
    options.push([value, current ? current.name + ' · inactive' : value])
  const activities = current && adds?.[current.code]
  return (
    <div className="fa-stack">
      <label className="fa-field">
        Add choices from Sai Connect
        <select value={value || ''} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">None · only the choices above</option>
          {options.map(([path, name]) => <option key={path} value={path}>{name}</option>)}
        </select>
        <small>Respondents see the list’s active activities after the choices above. Lists are set up under Integration settings.</small>
      </label>
      {state?.status === 'loading' && <small role="status">Loading the choice lists…</small>}
      {state?.status === 'failed' && <small role="alert">The choice lists could not be loaded. {state.error}</small>}
      {value && state?.status === 'ready' && (
        !current ? (
          <small role="alert">This is not a choice list, so it adds no activities, and the draft cannot be published. Choose a list.</small>
        ) : !current.active ? (
          <small role="alert">This list is inactive, so it adds no activities, and the draft cannot be published. Choose another list or activate it under Integration settings.</small>
        ) : state.error ? (
          <small role="status">The activities cannot be shown now. {state.error}</small>
        ) : null
      )}
      {activities && current.active && (
        <details className="fa-disclosure">
          <summary>Activities it adds ({activities.length})</summary>
          <ul>{activities.map((a) => <li key={a.id}>{a.label.en}</li>)}</ul>
        </details>
      )}
    </div>
  )
}

// A preview without Sai Connect data still shows the activities its answers' lists add.
export function useListPreview(needed, source) {
  const state = useChoiceLists(needed)
  const choices = needed && state?.types && listChoices(state.types, state.lists)
  const merged = choices && !source.data?.activityMasters
    ? { ...source, data: { ...source.data, activityMasters: choices } }
    : source
  const note = !needed || source.data?.activityMasters ? null
    : state?.status === 'loading' ? 'Loading the activities from Sai Connect…'
    : choices ? 'Choices include the activities of their Sai Connect lists.'
    : state?.error ? 'The activities of the Sai Connect lists cannot be shown now. ' + state.error
    : null
  return { source: merged, note }
}
