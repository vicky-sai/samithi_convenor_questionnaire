// How the answer queue deals with a save that did not go through. Nothing entered on a form is
// dropped without the respondent choosing it: unsaved answers are kept on the device until the
// server has them, a lost connection is retried until it returns, and a page whose copy fell
// behind (often because its own save landed but the reply was lost) loads the latest form and
// sends the answers again on top of it.

// Failed attempts before the page says it is still trying (about 15 seconds).
export const NOTICE_AFTER = 4
// Loads of the latest form in a row before a conflict is shown instead.
export const REBASE_LIMIT = 3
// Unsaved answers older than this are not restored.
export const UNSAVED_DAYS = 30

// An answer is sent when the respondent moves on: to another question, record or part of the
// card, a panel or page, anywhere outside the card, or away from the page. Until then it waits
// this long after the last change, so taps and typing on one question make one save instead of
// one each. It is kept on the device from the first change either way.
export const HOLD_MS = 5000
export const holdFor = (action) => (action === 'answer' ? HOLD_MS : 0)

// Every waiting answer made due now, except the one being sent. The same queue comes back when
// nothing was waiting, so the page does not render again.
export function dueNow(queue, now = Date.now(), inFlight = null) {
  const waiting = (e) => e !== inFlight && e.due > now
  return queue.some(waiting) ? queue.map((e) => (waiting(e) ? { ...e, due: now } : e)) : queue
}

// 1, 2, 4, 8, 16, then every 30 seconds.
export const retryDelay = (attempt) => Math.min(30000, 1000 * 2 ** Math.max(0, attempt - 1))

// What to do after a failed save:
//   retry   no reply (connection lost, reply cut off), a timeout, a busy or failing server,
//           or maintenance: send the same answer again later;
//   reload  the page's copy of the form is behind: load the latest form, then send again;
//   signin  the session ended: keep the answers until the respondent signs in again;
//   refused the server refused this answer: keep it, and let the respondent try again or
//           leave it out;
//   blocked the form cannot take answers now (submitted, cycle closed, no access), or the copy
//           stayed behind after several loads: keep the answers and say why.
export function saveStep(error, rebases = 0) {
  const status = error?.status
  if (!status || status === 408 || status === 429 || status >= 500) return 'retry'
  if (status === 401) return 'signin'
  if (status === 409 && error.stale) return rebases < REBASE_LIMIT ? 'reload' : 'blocked'
  if (status === 400) return 'refused'
  return 'blocked'
}

const actions = new Set(['answer', 'confirm', 'skip', 'clear'])

// One form's unsaved answers on this device.
export const unsavedKey = (record) =>
  record?.id != null && record.cycleId ? `sdf-unsaved:${record.cycleId}:${record.id}` : null

export function readUnsaved(storage, key, now = Date.now()) {
  try {
    const saved = JSON.parse(storage.getItem(key) || 'null')
    if (!saved || !Array.isArray(saved.entries) || !(now - saved.at < UNSAVED_DAYS * 86400000)) return []
    return saved.entries
      .filter((e) => e && actions.has(e.action) && typeof e.id === 'string')
      .map(({ action, id, value }) => ({ action, id, value, due: 0 }))
  } catch {
    return []
  }
}

export function writeUnsaved(storage, key, queue, now = Date.now()) {
  try {
    if (!queue.length) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify({
      at: now,
      entries: queue.map(({ action, id, value }) => ({ action, id, value })),
    }))
  } catch {
    // Storage full or unavailable: the answers stay on the page and are still sent.
  }
}
