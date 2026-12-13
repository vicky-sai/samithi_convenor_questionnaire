// The rest of a move to a new database, after the configuration copy
// (npm run db:copy-configuration -- --to <database> --rest [--check]): what that
// copy leaves out, except the questionnaire, assessment cycles and framework
// versions. In one transaction:
// - admin accounts: every portal account with the admin role, by its number.
//   Other portal accounts stay behind. A number that already has an account in
//   the target is left unchanged.
// - organisational snapshots, with their units and those units' identities, to a
//   target that has no snapshots or unit aliases of its own. Whoever took a
//   snapshot is recorded by number only, with no role and no sign-in rights.
// - the Sai Connect data points of each level's framework (see admin-levels.js),
//   from its published version (or its working draft when it has none), into
//   the same framework's working draft in the target, which must exist and have
//   no data points. Other frameworks' versions date from before categories
//   shared their level's framework, and new cycles do not use them. They are saved
//   as the portal saves a draft, after the same validation. Calculated data
//   points stay behind, because they are calculated from questions.
// Change history stays behind too; the copy itself is recorded in the target's.
import { json } from '../server/database.js'
import { clearDraft, readCatalog, writeCatalog } from '../server/catalog-store.js'
import { validateCatalog } from '../server/definitions.js'
import { wordingKeys } from '../src/data/translation-text.js'
import { isLevelMaster, levelLabel, levelMaster, levelOf } from '../src/data/admin-levels.js'

// The catalogue store caches translations by release id, and both databases have
// their own releases with overlapping ids, so the source is read through a
// separate instance of the store.
const sourceStore = await import('../server/catalog-store.js?source')
const wording = new Set([...wordingKeys, 'description'])
const actor = 'db:copy-configuration'
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// A label read from the source keeps English and its own overrides; the shared
// wording comes from the source's translations. Both go with the data point.
function withTranslations(value, packs) {
  if (Array.isArray(value)) return value.map((v) => withTranslations(v, packs))
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [key, v] of Object.entries(value)) {
    if (wording.has(key) && v && typeof v === 'object' && typeof v.en === 'string') {
      out[key] = { ...v }
      for (const [locale, pack] of Object.entries(packs))
        if (out[key][locale] == null && pack[v.en] != null) out[key][locale] = pack[v.en]
    } else out[key] = withTranslations(v, packs)
  }
  return out
}

// db reads the source (its default database); dst writes the target.
export async function copyRest({ db, dst, source, target, check }) {
  const from = (table) => `\`${source}\`.\`${table}\``
  const to = (table) => `\`${target}\`.\`${table}\``
  const sq = async (sql, args = []) => (await db.execute(sql, args))[0]
  const q = async (sql, args = []) => (await dst.execute(sql, args))[0]
  q.text = (sql) => dst.query(sql)
  const lock = check ? '' : ' FOR UPDATE'
  const lines = []
  const copied = {}
  const columns = async (schema, table) =>
    (
      await q(
        `SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND EXTRA NOT LIKE '%GENERATED%'
           AND EXTRA NOT LIKE '%VIRTUAL%' AND EXTRA NOT LIKE '%STORED%' ORDER BY ORDINAL_POSITION`,
        [schema, table],
      )
    ).map((row) => row.name)
  const shapes = new Map()
  for (const table of ['organisation_capture', 'organisation_capture_unit']) {
    const [mine, theirs] = [await columns(source, table), await columns(target, table)]
    if (!mine.length || mine.join() !== theirs.join())
      throw new Error(`${table} differs between ${source} and ${target}. Run npm run db:setup on both first.`)
    shapes.set(table, mine)
  }

  if (!check) await dst.beginTransaction()
  try {
    // Admin accounts.
    const added = [],
      kept = []
    const admins = await sq(
      `SELECT external_subject AS phone,active,portal_profile AS profile FROM app_user
       WHERE JSON_UNQUOTE(JSON_EXTRACT(portal_profile,'$.role'))='admin' ORDER BY external_subject`,
    )
    for (const admin of admins) {
      const profile = json(admin.profile)
      const name = profile.name || admin.phone
      const [row] = await q(`SELECT id,portal_profile AS profile FROM app_user WHERE external_subject=?${lock}`, [
        admin.phone,
      ])
      // An account the target has is kept; a row without a profile only records a number.
      if (row?.profile != null) {
        kept.push(name)
        continue
      }
      added.push(name)
      if (check) continue
      const next = JSON.stringify({
        ...profile,
        audit: [
          ...(profile.audit || []),
          { actor, action: 'saveAccount', detail: `${admin.phone} · admin, copied from ${source}`, created_at: new Date().toISOString() },
        ],
      })
      if (row)
        await q('UPDATE app_user SET active=?,portal_profile=?,portal_revision=portal_revision+1 WHERE id=?', [
          admin.active,
          next,
          row.id,
        ])
      else
        await q('INSERT INTO app_user(external_subject,active,portal_profile) VALUES (?,?,?)', [
          admin.phone,
          admin.active,
          next,
        ])
    }
    copied.adminAccounts = added.length
    lines.push(
      `Admin accounts: ${added.length}${added.length ? ` (${added.join(', ')})` : ''}` +
        (kept.length ? `; already in ${target}, left unchanged: ${kept.join(', ')}` : '') +
        '.',
    )
    const [{ n: profiles }] = await q(
      `SELECT COUNT(*) AS n FROM ${from('sai_admin_profile')} WHERE sai_id NOT IN (SELECT sai_id FROM ${to('sai_admin_profile')})`,
    )
    if (Number(profiles))
      lines.push(`Sai Connect admins in ${source} but not in ${target}: ${profiles}. Add them in User access.`)

    // Organisational snapshots.
    const [{ n: captures }] = await q(`SELECT COUNT(*) AS n FROM ${from('organisation_capture')}`)
    const [{ n: units }] = await q(`SELECT COUNT(*) AS n FROM ${from('organisation_capture_unit')}`)
    const [{ n: theirs }] = await q(
      `SELECT (SELECT COUNT(*) FROM ${to('organisation_capture')})+(SELECT COUNT(*) FROM ${to('unit_crosswalk')}) AS n`,
    )
    if (!Number(captures)) lines.push(`Organisational snapshots: none in ${source}.`)
    else if (Number(theirs))
      lines.push(`Organisational snapshots: not copied, because ${target} already has snapshots or unit aliases of its own.`)
    else {
      if (!check) {
        await q(
          `INSERT INTO ${to('app_user')}(external_subject)
           SELECT DISTINCT u.external_subject FROM ${from('organisation_capture')} c JOIN ${from('app_user')} u ON u.id=c.created_by
           WHERE u.external_subject NOT IN (SELECT external_subject FROM ${to('app_user')})`,
        )
        // Unit identities are matched by their source key, so the target's own are reused.
        const used = `SELECT unit_id FROM ${from('organisation_capture_unit')}`
        await q(
          `INSERT INTO ${to('stable_unit')}(source_key) SELECT s.source_key FROM ${from('stable_unit')} s
           WHERE s.id IN (${used}) AND s.source_key NOT IN (SELECT source_key FROM ${to('stable_unit')}) ORDER BY s.id`,
        )
        await q(
          `INSERT INTO ${to('unit_crosswalk')}(source_key,unit_id) SELECT w.source_key,t.id FROM ${from('unit_crosswalk')} w
           JOIN ${from('stable_unit')} s ON s.id=w.unit_id JOIN ${to('stable_unit')} t ON t.source_key=s.source_key
           WHERE w.unit_id IN (${used})`,
        )
        const select = (table, alias, mapped) =>
          shapes
            .get(table)
            .map((c) => mapped[c] ?? `${alias}.\`${c}\``)
            .join(',')
        const names = (table) => shapes.get(table).map((c) => `\`${c}\``).join(',')
        const header = await q(
          `INSERT INTO ${to('organisation_capture')}(${names('organisation_capture')})
           SELECT ${select('organisation_capture', 'c', { created_by: 't.id' })} FROM ${from('organisation_capture')} c
           JOIN ${from('app_user')} u ON u.id=c.created_by JOIN ${to('app_user')} t ON t.external_subject=u.external_subject`,
        )
        const rows = await q(
          `INSERT INTO ${to('organisation_capture_unit')}(${names('organisation_capture_unit')})
           SELECT ${select('organisation_capture_unit', 'n', { unit_id: 'tu.id', parent_id: 'tp.id' })}
           FROM ${from('organisation_capture_unit')} n
           JOIN ${from('stable_unit')} su ON su.id=n.unit_id JOIN ${to('stable_unit')} tu ON tu.source_key=su.source_key
           LEFT JOIN ${from('stable_unit')} sp ON sp.id=n.parent_id LEFT JOIN ${to('stable_unit')} tp ON tp.source_key=sp.source_key`,
        )
        if (header.affectedRows !== Number(captures) || rows.affectedRows !== Number(units))
          throw new Error(
            `organisational snapshots: copied ${header.affectedRows} of ${captures} snapshots and ${rows.affectedRows} of ${units} units.`,
          )
      }
      copied.snapshots = Number(captures)
      copied.snapshotUnits = Number(units)
      lines.push(`Organisational snapshots: ${captures}, with ${units} units.`)
    }

    // Sai Connect data points.
    lines.push('Data points:')
    copied.dataPoints = {}
    let any = false
    for (const f of await sq('SELECT id,code FROM framework ORDER BY id')) {
      const [version] = await sq(
        `SELECT * FROM framework_version WHERE framework_id=? AND (status='PUBLISHED' OR (status='DRAFT' AND version_no=0))
         ORDER BY status='PUBLISHED' DESC LIMIT 1`,
        [f.id],
      )
      const points = version ? (await sourceStore.readCatalog(sq, version)).dataPoints : []
      if (!points.length) continue
      any = true
      const origin = version.status === 'PUBLISHED' ? `version ${version.version_no}` : 'the working draft'
      const say = (text) => lines.push(`  ${f.code}: ${text}`)
      if (!isLevelMaster(f.code)) {
        const level = levelOf(f.code)
        say(
          `${plural(points.length, 'data point')} in ${origin}, not copied: ${levelLabel(level)} share the ` +
            `${levelMaster(level)} framework, and only its data points are used.`,
        )
        continue
      }
      const [frame] = await q(`SELECT id FROM framework WHERE code=?${lock}`, [f.code])
      const [draft] = frame
        ? await q(`SELECT * FROM framework_version WHERE framework_id=? AND status='DRAFT' AND version_no=0${lock}`, [frame.id])
        : []
      if (!draft) {
        say(
          `${plural(points.length, 'data point')} in ${origin}, not copied: ${target} has no working draft of this framework. ` +
            'Start one with New blank draft, then run this again.',
        )
        continue
      }
      const before = await readCatalog(q, draft)
      if (before.dataPoints.length) {
        say(`not copied: the working draft in ${target} already has ${plural(before.dataPoints.length, 'data point')}.`)
        continue
      }
      const calculated = points.filter((p) => p.calculation).map((p) => p.id)
      const packs = await sourceStore.languagePacks(sq, null, version.translation_release_id)
      const next = {
        ...before,
        dataPoints: points.filter((p) => !p.calculation).map((p) => withTranslations(p, packs)),
      }
      try {
        validateCatalog(next, before)
      } catch (error) {
        throw new Error(`${f.code} data points: ${error.message}`)
      }
      if (!check) {
        await clearDraft(q, draft.id)
        await writeCatalog(q, draft.id, next)
        await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [draft.id])
        await q('UPDATE framework SET portal_revision=portal_revision+1 WHERE id=?', [frame.id])
        const detail = `Copied ${plural(next.dataPoints.length, 'Sai Connect data point')} from ${source}, ${origin}`
        await q(
          `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details) VALUES (NULL,'saveConfig','FRAMEWORK',?,?)`,
          [String(frame.id), JSON.stringify({ actor, action: 'saveConfig', detail, created_at: new Date().toISOString() })],
        )
      }
      copied.dataPoints[f.code] = next.dataPoints.length
      say(
        `${plural(next.dataPoints.length, 'data point')} from ${origin} into the working draft` +
          (calculated.length
            ? `; calculated from questions, so not copied: ${calculated.join(', ')}`
            : '') +
          '.',
      )
    }
    if (!any) lines.push(`  none in ${source}.`)

    if (!check) {
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail,details)
         VALUES (NULL,'Copy admins, snapshots and data points','DATABASE',?,?,?)`,
        [source, `Copied the admin accounts, organisational snapshots and data points from ${source}.`, JSON.stringify(copied)],
      )
      await dst.commit()
    }
  } catch (error) {
    if (!check) await dst.rollback().catch(() => {})
    throw error
  }
  return lines
}
