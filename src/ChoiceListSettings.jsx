import React, { useEffect, useState } from 'react'
import { choiceListPath, choiceListsError, listChoices, suggestedListCode } from './data/choice-lists.js'

const stored = (lists) => lists.map(({ code, name, types, active }) => ({ code, name: name.trim(), types, active }))
let created = 0

// Lists of Sai Connect activities that questions can add to their own answer choices.
export function ChoiceListSettings({ api }) {
  const [view, setView] = useState(null)
  const [endpoint, setEndpoint] = useState('')
  const [lists, setLists] = useState([])
  const [types, setTypes] = useState(null)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  function show(result) {
    setView(result)
    setEndpoint(result.endpoint)
    setLists(result.lists)
  }
  async function check(path) {
    setChecking(true)
    setCheckError('')
    try {
      setTypes((await api('checkActivityMaster', { endpoint: path })).types)
    } catch (e) {
      setTypes(null)
      setCheckError(e.message)
    } finally {
      setChecking(false)
    }
  }
  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    setNotice('')
    api('getChoiceLists')
      .then((result) => {
        if (!active) return
        show(result)
        check(result.endpoint)
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setBusy(false))
    return () => {
      active = false
    }
  }, [reload])

  const value = { endpoint, lists: stored(lists) }
  const changed = view && JSON.stringify(value) !== JSON.stringify({ endpoint: view.endpoint, lists: view.lists })
  // The activities a list adds, shown whether or not it is active yet.
  const adds = (list) => types && listChoices(types, [{ code: 'list', types: list.types, active: true }]).list
  const edit = (next) => {
    setLists(next)
    setNotice('')
  }
  const patch = (i, list) => edit(lists.map((l, j) => (j === i ? list : l)))
  // Sai Connect's types in its order, then any saved type it no longer sends.
  function typeOptions(list) {
    const known = (types || []).map((t) => ({
      id: t.id,
      label: (t.name || 'Activity type ' + t.id) + ' · ' + t.activities.filter((a) => a.active).length + ' active',
    }))
    const missing = list.types.filter((id) => !known.some((t) => t.id === id)).map((id) => ({
      id,
      label: 'Activity type ' + id + (types ? ' · not in Sai Connect now' : ''),
    }))
    return [...known, ...missing]
  }
  async function save(e) {
    e.preventDefault()
    const problem = choiceListsError(value, view)
    setNotice('')
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError('')
    try {
      show(await api('saveChoiceLists', { ...value, revision: view.revision }))
      setNotice('Choice lists saved.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const activeCount = types?.reduce((n, t) => n + t.activities.filter((a) => a.active).length, 0)
  return (
    <div className="fa-stack">
      <h3>Choice lists from Sai Connect</h3>
      <small>
        Questions can add the activities in a list to their own answer choices. A Samithi’s lists are captured when
        its form is first opened in a cycle, so a change reaches only the forms opened after it.
      </small>
      {view && !view.ready && (
        <p className="fa-note">Apply database migration 024 before saving choice lists. Until then, the lists below apply.</p>
      )}
      {view && (
        <form className="fa-stack" onSubmit={save}>
          <label className="fa-field">
            Activity master endpoint
            <input value={endpoint} disabled={busy} onChange={(e) => {
              setEndpoint(e.target.value)
              setNotice('')
            }} />
            <small>The portal reads the activity types and their activities from this Sai Connect address.</small>
          </label>
          <div className="fa-line">
            <button type="button" className="fa-action" disabled={checking} onClick={() => check(endpoint)}>
              {checking ? 'Checking Sai Connect…' : 'Check with Sai Connect'}
            </button>
            {types && !checking && (
              <small role="status">Sai Connect lists {types.length} activity types with {activeCount} active activities.</small>
            )}
          </div>
          {checkError && <p role="alert" className="fa-error">{checkError}</p>}
          <h4>Lists ({lists.length})</h4>
          {lists.map((list, i) => {
            const activities = adds(list)
            const count = activities?.length
            return (
              <div className="fa-field-card" key={list._new || list.code}>
                <details open={list._new ? true : undefined}>
                  <summary>
                    <span>{list.name.trim() || 'New list'}</span>
                    <small>
                      {choiceListPath(list.code || '…')} · {list.active ? 'Active' : 'Inactive'}
                      {count != null && ' · ' + count + (count === 1 ? ' activity' : ' activities')}
                    </small>
                  </summary>
                  <div className="fa-stack">
                    <label className="fa-field">
                      List name
                      <input value={list.name} maxLength={120} disabled={busy} onChange={(e) => patch(i, {
                        ...list,
                        name: e.target.value,
                        ...(list._new && !list._customCode && {
                          code: suggestedListCode(e.target.value, lists.filter((_, j) => j !== i)),
                        }),
                      })} />
                    </label>
                    <label className="fa-field">
                      List code
                      <input value={list.code} maxLength={40} readOnly={!list._new} disabled={busy}
                        onChange={(e) => patch(i, { ...list, code: e.target.value, _customCode: true })} />
                      <small>
                        {list._new
                          ? 'Lowercase letters, numbers and hyphens. Questions name the list by this code, so it cannot change once saved.'
                          : 'Questions name this list as ' + choiceListPath(list.code) + '. The code cannot change.'}
                      </small>
                    </label>
                    <fieldset className="fa-checks" disabled={busy}>
                      <legend>Activity types</legend>
                      {typeOptions(list).map((t, _, all) => (
                        <label className="fa-tick" key={t.id}>
                          <input type="checkbox" checked={list.types.includes(t.id)} onChange={(e) => {
                            const ticked = new Set(list.types)
                            if (e.target.checked) ticked.add(t.id)
                            else ticked.delete(t.id)
                            patch(i, { ...list, types: all.map((o) => o.id).filter((id) => ticked.has(id)) })
                          }} />
                          {t.label}
                        </label>
                      ))}
                      {!typeOptions(list).length && <small>Check with Sai Connect to choose activity types.</small>}
                    </fieldset>
                    <label className="fa-tick">
                      <input type="checkbox" checked={list.active} disabled={busy}
                        onChange={(e) => patch(i, { ...list, active: e.target.checked })} />
                      Active
                    </label>
                    {!list.active && (
                      <small>An inactive list adds no activities. Questions that use it keep their own choices.</small>
                    )}
                    {activities && (
                      <details className="fa-disclosure">
                        <summary>Activities it adds ({count})</summary>
                        {count ? (
                          <ul>{activities.map((a) => <li key={a.id}>{a.label.en}</li>)}</ul>
                        ) : (
                          <small>Tick an activity type with active activities.</small>
                        )}
                      </details>
                    )}
                    {list._new && (
                      <button type="button" className="fa-action" disabled={busy}
                        onClick={() => edit(lists.filter((_, j) => j !== i))}>
                        Remove list
                      </button>
                    )}
                  </div>
                </details>
              </div>
            )
          })}
          <button type="button" className="fa-action" disabled={busy}
            onClick={() => edit([...lists, { code: '', name: '', types: [], active: true, _new: 'new-' + ++created }])}>
            Add list
          </button>
          <div className="fa-actions">
            <button className="primary" disabled={busy || !view.ready || !changed}>Save choice lists</button>
            {changed && (
              <button type="button" className="fa-action" disabled={busy} onClick={() => {
                show(view)
                setError('')
              }}>
                Undo changes
              </button>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
        </form>
      )}
      {error && <p role="alert" className="fa-error">{error}</p>}
      {error && !view && (
        <button type="button" className="fa-action" onClick={() => setReload((n) => n + 1)}>Reload choice lists</button>
      )}
    </div>
  )
}
