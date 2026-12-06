import React, { useEffect, useState } from 'react'
import { AdminDialog } from './AdminDialog.jsx'
import { accessFeatures, scopeNames } from './data/sai-access.js'

const lists = {
  rules: ['Sai Connect access rules', 'Add access rule', 'saveAccessRule'],
  roles: ['Admin roles', 'Create admin role', 'saveAccessRole'],
  admins: ['Admin profiles', 'Create admin profile', 'saveAccessAdmin'],
}
const defaults = {
  rules: {
    name: '',
    accessType: 'respondent',
    sourceType: 'designation',
    sourceId: '',
    scopeKind: 'unit',
    active: true,
  },
  roles: { name: '', features: [] },
  admins: { name: '', saiId: '', active: true, roleIds: [] },
}

export function SaiAccessAdmin({ api }) {
  const [tab, setTab] = useState('rules'),
    [data, setData] = useState(null),
    [item, edit] = useState(null)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [reload, setReload] = useState(0)
  useEffect(() => {
    let live = true
    api('accessConfiguration')
      .then((result) => live && setData(result))
      .catch((e) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [reload])
  function field(k, v) {
    edit({ ...item, [k]: v })
  }
  function toggle(k, v, on) {
    field(k, on ? [...item[k], v] : item[k].filter((old) => old !== v))
  }
  async function save(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setData(await api(lists[tab][2], { item }))
      edit(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function description(row) {
    if (tab === 'admins')
      return (
        row.saiId +
        ' · ' +
        data.roles
          .filter((r) => row.roleIds.includes(r.id))
          .map((r) => r.name)
          .join(', ')
      )
    if (tab === 'roles')
      return row.features.map((f) => accessFeatures[f]).join(' · ')
    return [
      row.accessType === 'viewer' ? 'View submissions' : 'Fill questionnaire',
      row.sourceType === 'designation'
        ? 'Designation ' + row.sourceId
        : 'Custom role ' + row.sourceId,
      scopeNames[row.scopeKind],
      row.reviewOnly ? 'Review only' : null,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  return (
    <section className="fa-panel fa-stack" aria-label="User access">
      <nav className="fa-tabs" aria-label="Access configuration">
        {Object.entries(lists).map(([key, [label]]) => (
          <button
            key={key}
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => {
              setTab(key)
              setError('')
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {error && !item && (
        <p className="fa-error" role="alert">
          {error}{' '}
          <button className="fa-action" onClick={() => setReload((n) => n + 1)}>
            Reload
          </button>
        </p>
      )}
      {data && (
        <>
          <div className="fa-heading-line">
            <h3>{lists[tab][0]}</h3>
            <button
              className="fa-action"
              disabled={tab === 'admins' && !data.roles.length}
              onClick={() => {
                setError('')
                edit(defaults[tab])
              }}
            >
              {lists[tab][1]}
            </button>
          </div>
          {!data[tab].length && (
            <p className="fa-note">
              {tab === 'admins' && !data.roles.length
                ? 'Create an admin role before assigning a profile.'
                : 'No entries yet.'}
            </p>
          )}
          {data[tab].map((row) => (
            <article className="fa-record" key={row.id ?? row.saiId}>
              <div className="fa-record-info">
                <b>
                  {row.name}
                  {row.active === 0 ? ' · Inactive' : ''}
                </b>
                <small>{description(row)}</small>
              </div>
              <button
                className="fa-action"
                onClick={() => {
                  setError('')
                  edit({ ...row, active: Boolean(row.active) })
                }}
              >
                Edit
              </button>
            </article>
          ))}
        </>
      )}
      {item && (
        <AdminDialog
          title={item.revision != null ? 'Edit ' + item.name : lists[tab][1]}
          onClose={() => !busy && edit(null)}
        >
          <form onSubmit={save} className="fa-dialog-body fa-stack">
            <fieldset className="fa-unset fa-stack" disabled={busy}>
              <label className="fa-field">
                Name
                <input
                  required
                  maxLength={tab === 'roles' ? 120 : 160}
                  value={item.name}
                  onChange={(e) => field('name', e.target.value)}
                />
              </label>
              {tab === 'rules' && (
                <>
                  <label className="fa-field">
                    User type
                    <select
                      value={item.accessType}
                      onChange={(e) =>
                        edit({
                          ...item,
                          accessType: e.target.value,
                          sourceType: 'designation',
                          scopeKind:
                            e.target.value === 'respondent'
                              ? 'unit'
                              : 'district',
                        })
                      }
                    >
                      <option value="respondent">Fill questionnaire</option>
                      <option value="viewer">View submissions</option>
                    </select>
                  </label>
                  <label className="fa-field">
                    Sai Connect assignment
                    <select
                      value={item.sourceType}
                      onChange={(e) => field('sourceType', e.target.value)}
                    >
                      <option value="designation">Designation</option>
                      {item.accessType === 'viewer' && (
                        <option value="customRole">Custom role</option>
                      )}
                    </select>
                  </label>
                  <label className="fa-field">
                    {item.sourceType === 'designation'
                      ? 'Designation ID'
                      : 'Custom role ID'}
                    <input
                      required
                      inputMode="numeric"
                      pattern="[1-9][0-9]*"
                      value={item.sourceId}
                      onChange={(e) => field('sourceId', e.target.value)}
                    />
                  </label>
                  <label className="fa-field">
                    Assignment scope
                    <select
                      value={item.scopeKind}
                      onChange={(e) => field('scopeKind', e.target.value)}
                    >
                      {Object.entries(scopeNames)
                        .filter(
                          ([k]) =>
                            (k === 'unit') ===
                            (item.accessType === 'respondent'),
                        )
                        .map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                    </select>
                  </label>
                </>
              )}
              {tab === 'roles' && (
                <fieldset className="fa-checks">
                  <legend>Permitted features</legend>
                  {Object.entries(accessFeatures).map(([key, label]) => (
                    <label key={key} className="fa-tick">
                      <input
                        type="checkbox"
                        checked={item.features.includes(key)}
                        onChange={(e) =>
                          toggle('features', key, e.target.checked)
                        }
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              )}
              {tab === 'admins' && (
                <>
                  <label className="fa-field">
                    Sai Connect ID
                    <input
                      required
                      readOnly={item.revision != null}
                      maxLength={80}
                      value={item.saiId}
                      onChange={(e) => field('saiId', e.target.value)}
                    />
                  </label>
                  <fieldset className="fa-checks">
                    <legend>Assigned admin roles</legend>
                    {data.roles.map((r) => (
                      <label className="fa-tick" key={r.id}>
                        <input
                          type="checkbox"
                          checked={item.roleIds.includes(r.id)}
                          onChange={(e) =>
                            toggle('roleIds', r.id, e.target.checked)
                          }
                        />
                        {r.name}
                      </label>
                    ))}
                  </fieldset>
                </>
              )}
              {tab !== 'roles' && (
                <label className="fa-tick">
                  <input
                    type="checkbox"
                    checked={item.active}
                    onChange={(e) => field('active', e.target.checked)}
                  />
                  Active
                </label>
              )}
              {error && (
                <p className="fa-error" role="alert">
                  {error}
                </p>
              )}
              <div className="fa-actions">
                <button
                  type="button"
                  className="fa-action"
                  onClick={() => edit(null)}
                >
                  Cancel
                </button>
                <button className="primary">Save</button>
              </div>
            </fieldset>
          </form>
        </AdminDialog>
      )}
    </section>
  )
}
