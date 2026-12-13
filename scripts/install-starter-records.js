// Adds the records a new database needs before an administrator can sign in and
// start a framework. Each record is added only when it is missing, so this is
// repeatable and leaves existing records unchanged:
// - the portal languages, from src/data/catalog.js;
// - a published translation release, which every framework draft points to;
// - display names and order for the indicator classifications of migration 002;
// - a system administrator account for each number in SYSTEM_ADMIN_PHONES. An
//   existing account for such a number becomes an active administrator.
import { connect } from '../server/database.js'
import { systemAdminPhones } from '../server/access.js'
import { languages } from '../src/data/catalog.js'
import { grants } from '../src/data/roles.js'

// Migration 002 seeds these codes in this order; each description starts with its name.
const classificationOrder = ['E', 'C', 'EN', 'D']

const db = await connect()
try {
  await db.beginTransaction()
  let added = 0
  for (const { id, name } of languages)
    added += (
      await db.execute(
        'INSERT INTO language_locale(code,native_name) SELECT ?,? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM language_locale WHERE code=?)',
        [id, name, id],
      )
    )[0].affectedRows
  const [release] = await db.query(
    "INSERT INTO translation_release(status,published_at) SELECT 'PUBLISHED',UTC_TIMESTAMP(6) FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM translation_release WHERE status='PUBLISHED')",
  )
  const [named] = await db.query(
    "UPDATE indicator_classification SET display_name=TRIM(SUBSTRING_INDEX(description,':',1)) WHERE display_name IS NULL AND description LIKE '%:%'",
  )
  for (const [i, code] of classificationOrder.entries())
    await db.execute(
      'UPDATE indicator_classification SET display_order=? WHERE code=? AND display_order IS NULL',
      [i, code],
    )

  const admins = { created: 0, updated: 0 }
  for (const phone of systemAdminPhones()) {
    const [[row]] = await db.execute(
      'SELECT id,active,portal_profile AS profile FROM app_user WHERE external_subject=? FOR UPDATE',
      [phone],
    )
    const old = typeof row?.profile === 'string' ? JSON.parse(row.profile) : row?.profile
    if (row?.active && old?.role === 'admin') continue
    const profile = JSON.stringify({
      state: '',
      district: '',
      samithi: '',
      category: '',
      unitIds: [],
      ...old,
      name: old?.name || 'System administrator',
      role: 'admin',
      rights: grants.admin,
      audit: [
        ...(old?.audit || []),
        {
          actor: 'SYSTEM_ADMIN_PHONES',
          action: 'saveAccount',
          detail: phone + ' · admin',
          created_at: new Date().toISOString(),
        },
      ],
    })
    if (!row) {
      await db.execute(
        'INSERT INTO app_user(external_subject,active,portal_profile) VALUES (?,1,?)',
        [phone, profile],
      )
      admins.created++
    } else {
      await db.execute(
        'UPDATE app_user SET active=1,portal_profile=?,portal_revision=portal_revision+1 WHERE id=?',
        [profile, row.id],
      )
      admins.updated++
    }
  }
  await db.commit()
  console.log(
    `Starter records: ${added} languages added, ${release.affectedRows} published translation release added, ` +
      `${named.affectedRows} classification names set, system administrators ${admins.created} created and ${admins.updated} updated.`,
  )
} catch (error) {
  await db.rollback().catch(() => {})
  throw error
} finally {
  await db.end()
}
