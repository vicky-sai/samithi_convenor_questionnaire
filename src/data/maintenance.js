// Maintenance mode: while a system administrator has it on, only they use the portal.
// Everyone else is told the portal is closed, with the administrator's optional note.
export const maintenanceNoteLimit = 200

export const maintenanceModes = ['on', 'note', 'takeOver', 'off']

// The note on one line, or an error.
export function maintenanceNote(value) {
  if (value == null) return { note: '' }
  if (typeof value !== 'string') return { error: 'Enter the note as text.' }
  const note = value.replace(/\s+/g, ' ').trim()
  if (note.length > maintenanceNoteLimit)
    return { error: `Keep the note to ${maintenanceNoteLimit} characters.` }
  return { note }
}

export const closedMessage = (note) =>
  'The portal is closed for maintenance. ' + (note || 'Please try again later.')
