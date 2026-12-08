import {
  receiptActions,
  canonicalRequest,
  versionedIntent,
} from './data/request-identity.js'
// Keep an unresolved intent across a lost response or page refresh. A successful
// capture or assessment batch can subsequently be requested again deliberately.
const pending = new Map()
export async function requestIntent(body) {
  if (!receiptActions.has(body.action)) return null
  const version = versionedIntent(body)
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalRequest(version || body)),
  )
  const slot =
    'sdf-intent-' +
    Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
  if (version) return { key: slot, finish() {} }
  let key = pending.get(slot)
  try {
    key ||= sessionStorage.getItem(slot)
  } catch {}
  key ||= crypto.randomUUID()
  pending.set(slot, key)
  try {
    sessionStorage.setItem(slot, key)
  } catch {}
  return {
    key,
    finish() {
      if (pending.get(slot) === key) pending.delete(slot)
      try {
        if (sessionStorage.getItem(slot) === key)
          sessionStorage.removeItem(slot)
      } catch {}
    },
  }
}
