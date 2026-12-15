import assert from 'node:assert/strict'
import test from 'node:test'
import { closedMessage, maintenanceNote, maintenanceNoteLimit } from '../src/data/maintenance.js'
import { closedError, readMaintenance } from '../server/maintenance.js'

test('the maintenance note is one line of limited length', () => {
  assert.deepEqual(maintenanceNote(undefined), { note: '' })
  assert.deepEqual(maintenanceNote('  Back by\n6 pm  '), { note: 'Back by 6 pm' })
  assert.deepEqual(maintenanceNote(42), { error: 'Enter the note as text.' })
  assert.deepEqual(maintenanceNote('x'.repeat(maintenanceNoteLimit)), { note: 'x'.repeat(maintenanceNoteLimit) })
  assert.match(maintenanceNote('x'.repeat(maintenanceNoteLimit + 1)).error, /200 characters/)
})

test('everyone but the holder is told the portal is closed, with the note', async () => {
  assert.equal(closedMessage(''), 'The portal is closed for maintenance. Please try again later.')
  assert.equal(closedMessage('Back by 6 pm'), 'The portal is closed for maintenance. Back by 6 pm')
  const error = await closedError({ on: true, by: '9000000000', note: 'Back by 6 pm' })
  assert.equal(error.status, 503)
  assert.equal(error.message, 'The portal is closed for maintenance. Back by 6 pm')
  // Only system administrators are offered to take over, and told who holds it.
  assert.deepEqual(error.maintenance, { note: 'Back by 6 pm' })
})

test('maintenance mode is off without the setting, its table or a holder', async () => {
  const rows = (value) => async () => (value === undefined ? [] : [{ value: JSON.stringify(value) }])
  assert.deepEqual(await readMaintenance(rows()), { on: false, by: '', note: '', ready: true })
  assert.deepEqual(await readMaintenance(rows({ on: false, by: '', note: '' })), { on: false, by: '', note: '', ready: true })
  assert.deepEqual(await readMaintenance(rows({ on: true, by: '', note: 'x' })), { on: false, by: '', note: '', ready: true })
  assert.deepEqual(await readMaintenance(rows({ on: true, by: '9000000000', note: 'Back soon' })),
    { on: true, by: '9000000000', note: 'Back soon', ready: true })
  const missing = async () => {
    throw Object.assign(Error('missing'), { code: 'ER_NO_SUCH_TABLE' })
  }
  assert.deepEqual(await readMaintenance(missing), { on: false, by: '', note: '', ready: false })
  const down = async () => {
    throw Object.assign(Error('down'), { code: 'ECONNREFUSED' })
  }
  await assert.rejects(readMaintenance(down), /down/)
})
