import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { SidePanel } from './SidePanel.jsx'
import {
  scopeNames,
  validRulePermission,
} from './data/sai-access.js'
import { adminPermissions } from './data/permissions.js'
import { PermissionList } from './PermissionList.jsx'

import { TranslationLanguages, translationLanguageNames } from './TranslationLanguages.jsx'

function describeFeatures(role) {
  return role.features.map((code) => adminPermissions[code].label).join(' · ')
}

const lists = {
  rules: ['Sai Connect access rules', 'Add access rule', 'saveAccessRule'],
  roles: ['Admin roles', 'Create admin role', 'saveAccessRole'],
  admins: ['Admin profiles', 'Create admin profile', 'saveAccessAdmin'],
}
const defaults = {
  rules: {
    name: '',
    assignments: [],
    canFill: true,
    canView: false,
    scopeKind: 'unit',
    active: true,
  },
  roles: { name: '', features: [] },
  admins: { name: '', saiId: '', mobile: '', active: true, roleIds: [], languagesByRole: {} },
}

const assignmentGroups = { designation: 'Designations', customRole: 'Other Roles' }
const assignmentKey = (a) => a.sourceType + ':' + a.sourceId

function RuleFields({ item, edit, api }) {
  const [catalogue, setCatalogue] = useState(null)
  const [attempt, retry] = useState(0)
  const key = item.scopeKind + ':' + Boolean(item.reviewOnly)
  useEffect(() => {
    let current = true
    api('accessCatalogue', {
      scopeKind: item.scopeKind,
      reviewOnly: Boolean(item.reviewOnly),
    })
      .then(({ entries }) => current && setCatalogue({ key, entries }))
      .catch((e) => current && setCatalogue({ key, error: e.message }))
    return () => {
      current = false
    }
  }, [api, key, attempt])
  const result = catalogue?.key === key ? catalogue : null
  const selected = new Set(item.assignments.map(assignmentKey))
  const changeLevel = (scopeKind) =>
    edit({
      ...item,
      scopeKind,
      assignments: [],
      canFill: scopeKind === 'unit',
      canView: scopeKind !== 'unit',
    })
  const setAssignment = (entry, on) =>
    edit({
      ...item,
      assignments: on
        ? [...item.assignments, entry]
        : item.assignments.filter(
            (a) => assignmentKey(a) !== assignmentKey(entry),
          ),
    })
  return (
    <>
      <p className="fa-note">
        Assignment catalogue ·{' '}
        {item.reviewOnly ? 'Review sample' : 'Sai Connect'}
      </p>
      <label className="fa-field">
        Administrative level
        <select
          value={item.scopeKind}
          onChange={(e) => changeLevel(e.target.value)}
        >
          {Object.entries(scopeNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {!result && <p role="status">Loading assignments…</p>}
      {result?.error && (
        <p role="alert">
          {result.error}{' '}
          <button
            type="button"
            className="text-button"
            onClick={() => retry((n) => n + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {result?.entries &&
        Object.entries(assignmentGroups).map(([type, heading]) => {
          const available = result.entries.filter((a) => a.sourceType === type)
          const missing = item.assignments.filter(
            (a) =>
              a.sourceType === type &&
              !available.some((entry) => entry.sourceId === a.sourceId),
          )
          return (
            <fieldset key={type} className="fa-checks access-rule-choices">
              <legend>{heading}</legend>
              {available.concat(missing).map((a) => (
                <label className="fa-tick" key={assignmentKey(a)}>
                  <input
                    type="checkbox"
                    checked={selected.has(assignmentKey(a))}
                    onChange={(e) => setAssignment(a, e.target.checked)}
                  />
                  <span>{a.name}{missing.includes(a) && ' · Unavailable'}</span>
                </label>
              ))}
              {!available.length && (
                <small>No assignments available at this level.</small>
              )}
            </fieldset>
          )
        })}
      <div className="fa-field">
        <span>Permission within the assigned jurisdiction</span>
        <strong>
          {item.scopeKind === 'unit'
            ? 'Fill and submit questionnaire'
            : 'View submissions and submission tracker'}
        </strong>
        {item.scopeKind === 'unit' && (
          <small>Members can also view their unit’s submitted responses.</small>
        )}
      </div>
    </>
  )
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
      return [
        row.saiId,
        row.mobile,
        data.roles
          .filter((r) => row.roleIds.includes(r.id))
          .map((r) => r.name)
          .join(', '),
      ].filter(Boolean).join(' · ')
    if (tab === 'roles')
      return describeFeatures(row)
    return (
      <span className="access-rule-summary">
        <span>{[
          scopeNames[row.scopeKind],
          row.canFill && 'Fill and submit',
          row.canView && 'View submissions and tracker',
          row.reviewOnly && 'Review only',
        ].filter(Boolean).join(' · ')}</span>
        {Object.entries(assignmentGroups).map(([type, heading]) => {
          const names = row.assignments.filter((a) => a.sourceType === type).map((a) => a.name)
          return names.length > 0 && <span key={type}><strong>{heading}</strong> · {names.join(', ')}</span>
        })}
      </span>
    )
  }
  const assignedRoles = tab === 'admins' && item ? data.roles.filter((role) => item.roleIds.includes(role.id)) : []
  const assignedPermissions = [...new Set(assignedRoles.flatMap((role) => role.features))]
  const translationRoles = assignedRoles.filter((role) => role.features.includes('translate'))
  const assignedLanguages = [...new Set(translationRoles.flatMap((role) => item.languagesByRole[role.id] || []))]
  function addRole(roleId) {
    const role = data.roles.find((role) => String(role.id) === roleId)
    if (!role || item.roleIds.includes(role.id)) return
    edit({
      ...item,
      roleIds: [...item.roleIds, role.id],
      languagesByRole: role.features.includes('translate')
        ? { ...item.languagesByRole, [role.id]: assignedLanguages }
        : item.languagesByRole,
    })
  }
  function removeRole(roleId) {
    const languagesByRole = { ...item.languagesByRole }
    delete languagesByRole[roleId]
    edit({ ...item, roleIds: item.roleIds.filter((id) => id !== roleId), languagesByRole })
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
                edit(
                  tab === 'rules'
                    ? { ...defaults.rules, reviewOnly: data.defaultReview }
                    : defaults[tab],
                )
              }}
            >
              {lists[tab][1]}
            </button>
          </div>
          {tab === 'admins' && (
            <p className="fa-note">Assign roles to an existing Sai Connect member. An active profile grants the combined permissions of its assigned roles.</p>
          )}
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
              {tab === 'rules' && Boolean(row.active) && (
                <button
                  className="fa-action"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    setError('')
                    try {
                      setData(
                        await api('deactivateAccessRule', {
                          item: {
                            id: row.id,
                            revision: row.revision,
                            active: false,
                          },
                        }),
                      )
                    } catch (e) {
                      setError(e.message)
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  Deactivate
                </button>
              )}
              <button
                className="fa-action"
                onClick={() => {
                  setError('')
                  edit({
                    ...row,
                    active: Boolean(row.active),
                    ...(tab === 'rules' && {
                      canFill: row.scopeKind === 'unit',
                      canView: row.scopeKind !== 'unit',
                    }),
                  })
                }}
              >
                Edit
              </button>
            </article>
          ))}
          {tab === 'rules' && data.ruleHistory?.length > 0 && (
            <details>
              <summary>Access rule history</summary>
              {data.ruleHistory.map((event, i) => (
                <p key={i}>
                  {event.action} · {event.name}
                  <br />
                  <small>
                    {event.actor} · {event.changedAt}
                  </small>
                </p>
              ))}
            </details>
          )}
        </>
      )}
      {item && (
        <SidePanel
          title={item.revision != null ? 'Edit ' + item.name : lists[tab][1]}
          onClose={() => !busy && edit(null)}
        >
          <form onSubmit={save} aria-busy={busy}>
            <fieldset className="fa-dialog-body fa-unset fa-stack" disabled={busy}>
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
                <RuleFields item={item} edit={edit} api={api} />
              )}
              {tab === 'roles' && (
                <section className="fa-stack" aria-label="Permitted features">
                  <h3>Permitted features</h3>
                  <PermissionList codes={Object.keys(adminPermissions)} checked={item.features}
                    onChange={(key, yes) => toggle('features', key, yes)} />
                </section>
              )}
              {tab === 'admins' && (
                <>
                  <div className="fa-cols profile-identifiers">
                    <label className="fa-field">
                      Sai Connect ID
                      <input
                        required
                        readOnly={item.revision != null}
                        inputMode="numeric"
                        pattern="[0-9]+"
                        title="Enter the Sai Connect ID using digits only."
                        maxLength={80}
                        value={item.saiId}
                        onChange={(e) => field('saiId', e.target.value)}
                      />
                    </label>
                    <label className="fa-field">
                      Registered mobile number
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]{10}"
                        maxLength={10}
                        required={item.revision == null || item.active}
                        value={item.mobile || ''}
                        onChange={(e) => field('mobile', e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="fa-stack profile-role-picker">
                    <label className="fa-field">
                      Admin roles
                      <select value="" disabled={assignedRoles.length === data.roles.length}
                        onChange={(event) => addRole(event.target.value)}>
                        <option value="" disabled>
                          {assignedRoles.length === data.roles.length ? 'All roles assigned' : 'Add a role…'}
                        </option>
                        {data.roles.filter((role) => !item.roleIds.includes(role.id)).map((role) => (
                          <option key={role.id} value={role.id}>{role.name}</option>
                        ))}
                      </select>
                    </label>
                    {assignedRoles.length > 0 && (
                      <ul className="profile-role-list" aria-label="Assigned admin roles">
                        {assignedRoles.map((role) => (
                          <li key={role.id}>
                            <span>{role.name}</span>
                            <button type="button" aria-label={'Remove ' + role.name} onClick={() => removeRole(role.id)}>
                              <X size={15} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {translationRoles.length > 0 && (
                    <div className="profile-language-picker">
                      <TranslationLanguages selected={assignedLanguages} required={item.active}
                        onChange={(locales) => field('languagesByRole',
                          Object.fromEntries(translationRoles.map(({ id }) => [id, locales])))} />
                    </div>
                  )}
                  {assignedPermissions.length > 0 && (
                    <details className="fa-disclosure profile-permissions">
                      <summary>Combined permissions ({assignedPermissions.length})</summary>
                      <div className="fa-stack">
                        {!item.active && <p className="fa-note">These permissions take effect when this profile is active.</p>}
                        <PermissionList codes={assignedPermissions} permissionDetail={(code) => code === 'translate' &&
                          assignedLanguages.length > 0 && <small>Assigned languages · {translationLanguageNames(assignedLanguages)}</small>} />
                      </div>
                    </details>
                  )}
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
            </fieldset>
            <div className="fa-dialog-foot">
              <button
                type="button"
                disabled={busy}
                className="fa-action"
                onClick={() => edit(null)}
              >
                Cancel
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  (tab === 'admins' && (!assignedRoles.length || (item.active && translationRoles.length > 0 && !assignedLanguages.length))) ||
                  (tab === 'rules' && (!item.assignments.length || !validRulePermission(item)))
                }
              >
                Save
              </button>
            </div>
          </form>
        </SidePanel>
      )}
    </section>
  )
}
