import React, { useId } from 'react'
import { permissions } from './data/permissions.js'

export function PermissionList({ codes, checked, onChange, disabled, local = false, permissionDetail }) {
  const prefix = useId()
  const entries = Object.entries(permissions).filter(([code]) => codes.includes(code))
  const groups = [...new Set(entries.map(([, permission]) => permission.group))]
  return groups.map((group) => (
    <fieldset className="fa-permission-group" key={group}>
      <legend>{group}</legend>
      {entries.filter(([, permission]) => permission.group === group).map(([code, permission]) => {
        const id = prefix + '-' + code
        const Row = onChange ? 'label' : 'div'
        return (
          <React.Fragment key={code}>
            <Row className="fa-permission-row">
              {onChange && (
                <input type="checkbox" checked={checked.includes(code)} disabled={disabled}
                  aria-labelledby={id} aria-describedby={id + '-detail'}
                  onChange={(e) => onChange(code, e.target.checked)} />
              )}
              <span className="fa-permission-copy">
                <strong id={id}>{permission.label}</strong>
                <span id={id + '-detail'}>
                  {permission.action}
                  <small><b>Scope</b> {(local ? permission.localScope : null) ?? permission.scope}</small>
                </span>
              </span>
            </Row>
            {permissionDetail?.(code)}
          </React.Fragment>
        )
      })}
    </fieldset>
  ))
}
