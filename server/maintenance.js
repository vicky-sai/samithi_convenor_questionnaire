import { query, transaction, json } from './database.js'
import { get } from './store.js'
import { closedMessage, maintenanceModes, maintenanceNote } from '../src/data/maintenance.js'

// Maintenance mode is one row of portal_setting (migration 024): whether it is on, the
// system administrator who holds it and their note. Without the table or the row, it is off.
const settingKey = 'maintenance'
const problem = (status, message) => Object.assign(Error(message), { status })
const off = { on: false, by: '', note: '' }

export async function readMaintenance(q = query, lock = false) {
  let rows
  try {
    rows = await q(
      'SELECT value_json AS value FROM portal_setting WHERE setting_key=?' + (lock ? ' FOR UPDATE' : ''),
      [settingKey],
    )
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error
    return { ...off, ready: false }
  }
  const value = rows[0] ? json(rows[0].value) : null
  if (value?.on !== true || typeof value.by !== 'string' || !value.by) return { ...off, ready: true }
  return { on: true, by: value.by, note: typeof value.note === 'string' ? value.note : '', ready: true }
}

const holderName = async (phone) => (await get('account', phone))?.name || 'another system administrator'

// What a system administrator sees: whether it is on, whether they hold it, and who does.
export async function maintenanceView(state, phone) {
  const mine = state.on && state.by === phone
  return {
    on: state.on,
    mine,
    note: state.note,
    ready: state.ready,
    ...(state.on && !mine && { by: await holderName(state.by) }),
  }
}

// The refusal for everyone but the holder. Other system administrators are offered to
// take over or switch it off.
export async function closedError(state, systemAdmin = false) {
  const error = problem(503, closedMessage(state.note))
  error.maintenance = {
    note: state.note,
    ...(systemAdmin && { takeOver: true, by: await holderName(state.by) }),
  }
  return error
}

function describe(mode, note) {
  if (mode === 'off') return 'Maintenance mode switched off'
  if (mode === 'takeOver') return 'Maintenance mode taken over'
  const what = mode === 'on' ? 'Maintenance mode switched on' : 'Maintenance mode note changed'
  return (what + (note ? ' · Note: ' + note : '')).slice(0, 512)
}

// Switches maintenance mode on or off, changes the note, or takes it over. Only system
// administrators reach this.
export async function changeMaintenance({ mode, note: text }, phone) {
  if (!maintenanceModes.includes(mode)) throw problem(400, 'Choose a maintenance mode action.')
  const { note, error } = ['on', 'note'].includes(mode) ? maintenanceNote(text) : { note: '' }
  if (error) throw problem(400, error)
  await transaction(async (q) => {
    const current = await readMaintenance(q, true)
    if (!current.ready) throw problem(409, 'Apply database migration 024 before using maintenance mode.')
    if (mode === 'on' && current.on && current.by !== phone)
      throw problem(409, 'Another system administrator has switched maintenance mode on. Reload to see it.')
    if (mode === 'note' && !(current.on && current.by === phone))
      throw problem(409, 'Maintenance mode is not on for you. Reload to see it.')
    // Taking over or switching off what is already off changes nothing.
    if (['takeOver', 'off'].includes(mode) && !current.on) return
    const value = mode === 'off'
      ? off
      : { on: true, by: phone, note: mode === 'takeOver' ? current.note : note }
    await q(
      `INSERT INTO portal_setting(setting_key,value_json,lock_version,updated_by,updated_at)
      VALUES (?,?,1,(SELECT id FROM app_user WHERE external_subject=?),UTC_TIMESTAMP(6))
      ON DUPLICATE KEY UPDATE value_json=VALUES(value_json),lock_version=lock_version+1,
      updated_by=VALUES(updated_by),updated_at=VALUES(updated_at)`,
      [settingKey, JSON.stringify(value), phone],
    )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Changed portal settings','PORTAL_SETTING',?,? FROM app_user WHERE external_subject=?`,
      [settingKey, describe(mode, value.note), phone],
    )
  })
  return maintenanceView(await readMaintenance(), phone)
}
