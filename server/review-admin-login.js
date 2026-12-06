import { createHash, randomBytes } from 'node:crypto'
import { query, transaction } from './database.js'
import { problem } from './organisation-source.js'

export async function reviewAdminProfile(identifier, bySaiId) {
  const column = !bySaiId && /^\d{10}$/.test(identifier) ? 'mobile' : 'sai_id'
  const profiles = await query(
    `SELECT sai_id AS saiId, mobile AS phone, name, revision FROM sai_admin_profile p
     WHERE ${column}=? AND active=1 AND mobile IS NOT NULL
       AND EXISTS (SELECT 1 FROM sai_admin_role r WHERE r.sai_id=p.sai_id)
     LIMIT 2`, [identifier],
  )
  if (profiles.length > 1) throw problem(409, 'Use your Sai Connect ID to select your admin profile.')
  return profiles[0]
}

const digest = (code) => createHash('sha256').update(code).digest()

export async function issueReviewAdminCode(saiId, actor) {
  const member = await reviewAdminProfile(saiId, true)
  if (!member) throw problem(404, 'Choose an active admin profile with a registered mobile and an assigned role.')
  const code = randomBytes(8).toString('hex')
  await transaction(async q => {
    await q(
      `INSERT INTO sai_review_admin_code (sai_id,profile_revision,code_hash,expires_at)
       VALUES (?,?,?,UTC_TIMESTAMP(6)+INTERVAL 10 MINUTE)
       ON DUPLICATE KEY UPDATE profile_revision=VALUES(profile_revision),code_hash=VALUES(code_hash),expires_at=VALUES(expires_at)`,
      [member.saiId, member.revision, digest(code)],
    )
    await q(
      `INSERT INTO audit_event(actor_id,object_type,object_id,action_code)
       SELECT id,'ACCESS',?,'issueReviewAdminCode' FROM app_user WHERE external_subject=?`,
      [member.saiId, actor],
    )
  })
  return { code }
}

export async function redeemReviewAdminCode(member, code) {
  if (typeof code !== 'string' || !/^[0-9a-f]{16}$/.test(code)) return false
  const result = await query(
    `DELETE FROM sai_review_admin_code WHERE sai_id=? AND profile_revision=?
     AND code_hash=? AND expires_at>UTC_TIMESTAMP(6)`,
    [member.saiId, member.revision, digest(code)],
  )
  return result.affectedRows === 1
}
