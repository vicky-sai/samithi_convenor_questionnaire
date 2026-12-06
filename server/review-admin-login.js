import { query } from './database.js'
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
