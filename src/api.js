import { requestIntent } from './request-key.js'
let accessMode
export function selectAccessMode(value) { accessMode=value || undefined }
// Told whenever a request is refused because the portal is closed for maintenance.
let maintenanceListener
export function onMaintenance(listener) { maintenanceListener=listener }
export async function api(action, data = {}) {
  const intent = await requestIntent({ action, accessMode, ...data })
  const result = await fetch('/api/portal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action, accessMode, ...(intent && {requestKey:intent.key}),
      ...(action === 'state' && { masterWorkspace: true, deferViewerCards: true }),
      ...(['state', 'verifyPassword'].includes(action) && { includeUnitReport: false }),
      ...data,
    }),
  })
  const body = await result.json()
  if (!result.ok && result.status === 503 && body.maintenance) maintenanceListener?.(body.maintenance)
  if (!result.ok)
    throw Object.assign(
      Error(body.error || 'The request failed. Please retry.'),
      { status: result.status, stale: body.stale === true, rerunRequired: body.rerunRequired === true,
        confirmRequired: body.confirmRequired === true, maintenance: body.maintenance || null },
    )
  intent?.finish()
  return body
}
