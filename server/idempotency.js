import { canonicalRequest } from '../src/data/request-identity.js'
import { createHash } from 'node:crypto'
import { atomicOperation } from './database.js'

const fail = (status, message) => Object.assign(new Error(message), { status })
const references = {
  submit: 'submitted_revision_id',
  publishConfig: 'published_version_id',
  runQuestionAssessment: 'batch_id',
  runGradation: 'grade_batch_id',
  generateSnapshot: 'snapshot_import_id',
  regenerateSnapshot: 'snapshot_import_id',
  applyCapture: 'snapshot_import_id',
  captureOrganisation: 'capture_review_id',
  finalizeCapture: 'capture_id',
}

export const expireReceipts = (q) =>
  q(
    'DELETE FROM idempotency_record WHERE completed_at < UTC_TIMESTAMP() - INTERVAL 90 DAY ORDER BY completed_at LIMIT 100',
  )

// The primary key serializes concurrent attempts. An interrupted transaction rolls
// back the reservation and business writes together, so another attempt can take over.
export async function once(actor, body, execute, restore) {
  const { requestKey, ...payload } = body
  if (
    typeof requestKey !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,120}$/.test(requestKey)
  )
    throw fail(400, 'Supply a valid request key.')
  const reference = references[body.action]
  if (!Object.hasOwn(references, body.action))
    throw fail(400, 'Unsupported receipt operation.')
  const hash = createHash('sha256')
    .update(canonicalRequest(payload))
    .digest('hex')
  return atomicOperation(async (q) => {
    const [user] = await q('SELECT id FROM app_user WHERE external_subject=?', [
      actor,
    ])
    if (!user) throw fail(403, 'An active portal identity is required.')
    const key = [user.id, body.action, requestKey]
    await q(
      `INSERT INTO idempotency_record(actor_id,operation,request_key,request_hash)
      VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE actor_id=actor_id`,
      [...key, hash],
    )
    const where = ' WHERE actor_id=? AND operation=? AND request_key=?'
    const [receipt] = await q(
      'SELECT request_hash,' +
        reference +
        ' AS result_id,completed_at,response_json IS NOT NULL AS legacy FROM idempotency_record' +
        where +
        ' FOR UPDATE',
      key,
    )
    if (receipt.request_hash !== hash)
      throw fail(
        409,
        'This request key was already used with different contents.',
      )
    if (receipt.legacy || (receipt.completed_at && receipt.result_id == null))
      throw fail(
        410,
        'The original request was recorded and its result is no longer available.',
      )
    if (receipt.completed_at) return restore(q, receipt.result_id)
    const { id, value } = await execute(q)
    await q(
      'UPDATE idempotency_record SET ' +
        reference +
        '=?,completed_at=UTC_TIMESTAMP(6)' +
        where,
      [id, ...key],
    )
    // Keep receipts for 90 days. Bounded opportunistic cleanup needs no scheduled job.
    if (Math.random() < 0.02) await expireReceipts(q)
    return value
  })
}
