import {
  sectionAbbreviation,
  displayCode,
  indicatorNumber,
  questionId,
} from '../src/data/definition-codes.js'
import { query, transaction, json } from './database.js'
import { applyCycleQuestions } from './cycle-questionnaire.js'
import { readCatalog, writeCatalog, clearDraft } from './catalog-store.js'
import { readForms, saveForm } from './form-store.js'

const frameworkSql = `SELECT f.id AS dbId,f.code AS id,f.portal_revision AS revision,
  COALESCE(f.portal_label,(SELECT e.content FROM translation_key k JOIN translation_entry e ON e.key_id=k.id
    WHERE k.code=c.label_key AND e.locale_code='en' ORDER BY e.release_id DESC LIMIT 1),c.code) AS label
  FROM framework f JOIN category c ON c.id=f.category_id`
const accountSql =
  'SELECT external_subject AS id,active,portal_revision AS revision,portal_profile FROM app_user WHERE portal_profile IS NOT NULL'
async function readFrames(q, id) {
  const frames = await q(
    frameworkSql + (id ? ' WHERE f.code=?' : ' ORDER BY f.code'),
    id ? [id] : [],
  )
  for (const f of frames) {
    const versions = await q(
      'SELECT * FROM framework_version WHERE framework_id=? ORDER BY version_no DESC',
      [f.dbId],
    )
    f.published =
      versions.find((v) => v.status === 'PUBLISHED')?.version_no || 0
    f.draft = await readCatalog(
      q,
      versions.find((v) => v.status === 'DRAFT'),
    )
    f.audit = (
      await q(
        "SELECT details FROM audit_event WHERE object_type='FRAMEWORK' AND object_id=? ORDER BY id",
        [String(f.dbId)],
      )
    ).map((r) => json(r.details))
    delete f.dbId
  }
  return frames
}
function account(r) {
  return {
    ...json(r.portal_profile),
    phone: r.id,
    id: r.id,
    active: !!r.active,
    revision: r.revision,
  }
}
export async function get(kind, id) {
  if (kind === 'account') {
    const [row] = await query(accountSql + ' AND external_subject=?', [id])
    return row && account(row)
  }
  return transaction(
    async (q) =>
      (kind === 'framework'
        ? await readFrames(q, id)
        : await readForms(q, { id }))[0],
    true,
  )
}
export async function list(kind, cycleId) {
  if (kind === 'account')
    return (await query(accountSql + ' ORDER BY external_subject')).map(account)
  return transaction(
    (q) => (kind === 'framework' ? readFrames(q) : readForms(q, { cycleId })),
    true,
  )
}
export async function versionCatalog(code, version, cycleId) {
  return transaction(async (q) => {
    const [v] = await q(
      `SELECT v.* ${cycleId ? ",JSON_EXTRACT(c.policy,'$.questionnaire') AS cycle_rules" : ''}
       FROM framework_version v JOIN framework f ON f.id=v.framework_id
       ${cycleId ? 'JOIN assessment_cycle c ON c.source_code=?' : ''}
       WHERE f.code=? AND v.version_no=? AND v.status IN ('PUBLISHED','ARCHIVED')`,
      cycleId ? [cycleId, code, version] : [code, version],
    )
    const master = await readCatalog(q, v)
    return applyCycleQuestions(master, json(v?.cycle_rules)?.[code])
  }, true)
}
async function saveFrame(q, code, data, revision, publishing = false) {
  let frameId
  if (revision == null) {
    if (code.length > 80)
      throw Object.assign(
        Error('Category IDs can contain up to 80 characters.'),
        { status: 400 },
      )
    const labelKey = 'category/' + code + '/label'
    await q(
      'INSERT INTO translation_key(code) VALUES (?) ON DUPLICATE KEY UPDATE id=id',
      [labelKey],
    )
    const c = await q('INSERT INTO category(code,label_key) VALUES (?,?)', [
      code,
      labelKey,
    ])
    frameId = (
      await q(
        'INSERT INTO framework(category_id,code,portal_label) VALUES (?,?,?)',
        [c.insertId, code, data.label],
      )
    ).insertId
  } else {
    const result = await q(
      'UPDATE framework SET portal_revision=portal_revision+1 WHERE code=? AND portal_revision=?',
      [code, revision],
    )
    if (!result.affectedRows) return false
    frameId = (await q('SELECT id FROM framework WHERE code=?', [code]))[0].id
  }
  if (publishing) {
    const result = await q(
      `UPDATE framework_version SET version_no=?,status='PUBLISHED',published_at=UTC_TIMESTAMP(6)
      WHERE framework_id=? AND status='DRAFT' AND version_no=0`,
      [data.published, frameId],
    )
    if (!result.affectedRows) throw Error('Missing draft')
  } else if (data.draft) {
    const [draft] = await q(
      "SELECT id FROM framework_version WHERE framework_id=? AND version_no=0 AND status='DRAFT'",
      [frameId],
    )
    let versionId = draft?.id
    if (draft) await clearDraft(q, versionId)
    else {
      // Preserve the source release when cloning or restoring an edition.
      const release =
        data.draft.translationReleaseId ||
        (
          await q(
            "SELECT MAX(id) AS id FROM translation_release WHERE status='PUBLISHED'",
          )
        )[0].id
      versionId = (
        await q(
          "INSERT INTO framework_version(framework_id,version_no,translation_release_id,status) VALUES (?,0,?,'DRAFT')",
          [frameId, release],
        )
      ).insertId
    }
    await writeCatalog(q, versionId, data.draft)
  }
  const event = data.audit.at(-1)
  if (event)
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
    SELECT id,?,'FRAMEWORK',?,? FROM app_user WHERE external_subject=?`,
      [event.action, String(frameId), JSON.stringify(event), event.actor],
    )
  return true
}
export async function saveAccount(q, id, data, revision) {
  const { revision: rev, id: unused, phone, active, ...profile } = data
  if (revision == null) {
    await q(
      'INSERT INTO app_user(external_subject,active,portal_profile) VALUES (?,?,?)',
      [id, active, JSON.stringify(profile)],
    )
  } else {
    const result = await q(
      `UPDATE app_user SET portal_profile=?,active=?,portal_revision=portal_revision+1
      WHERE external_subject=? AND portal_revision=?`,
      [JSON.stringify(profile), active, id, revision],
    )
    if (!result.affectedRows) return false
  }
  if (profile.role === 'convenor')
    await q(
      'INSERT INTO stable_unit(source_key) VALUES (?) ON DUPLICATE KEY UPDATE id=id',
      [id],
    )
  return true
}
export async function put(kind, id, data, revision) {
  try {
    return await transaction((q) => {
      if (kind === 'framework') return saveFrame(q, id, data, revision)
      if (kind === 'account') return saveAccount(q, id, data, revision)
      return saveForm(q, data, revision)
    })
  } catch (error) {
    if (revision == null && error.code === 'ER_DUP_ENTRY') return false
    throw error
  }
}
// The immutable entity code is used by responses. Number assignments are versioned
// with the question and recorded in the audit history, including discarded drafts.
export async function indicatorCodeOwners(q = query) {
  return q(`SELECT code, entity_type AS kind, code AS entity FROM master_entity
    WHERE entity_type IN ('QUESTION','INDICATOR')
    UNION ALL SELECT object_id AS code, JSON_UNQUOTE(JSON_EXTRACT(details,'$.kind')) AS kind, JSON_UNQUOTE(JSON_EXTRACT(details,'$.entity')) AS entity
    FROM audit_event WHERE object_type='INDICATOR_NUMBER'`)
}

async function reserveCodes(q, definitions, actor) {
  if (!definitions.length) return
  await q('SELECT id FROM framework ORDER BY id LIMIT 1 FOR UPDATE')
  const owners = await indicatorCodeOwners(q)
  const sectionRows = await q(
    "SELECT code FROM master_entity WHERE entity_type IN ('PILLAR','SECTION')",
  )
  const sections = new Set(
    sectionRows.flatMap(({ code }) => [
      sectionAbbreviation(code),
      code.toUpperCase(),
    ]),
  )
  for (const { kind, item, renumber, existingMapping } of definitions) {
    if (kind === 'section') {
      if (!/^[A-Z][A-Z0-9]*$/.test(item.id) || item.id.length > 116)
        throw Object.assign(
          Error('Enter a section abbreviation starting with a letter.'),
          { status: 400 },
        )
      if (sections.has(item.id))
        throw Object.assign(
          Error('This section abbreviation is already in use.'),
          { status: 409 },
        )
      sections.add(item.id)
      continue
    }
    const code = renumber ? displayCode(item) : item.id
    const entityType = kind === 'indicator' ? 'INDICATOR' : 'QUESTION'
    if (
      !renumber &&
      !existingMapping &&
      (code.length > 120 ||
        questionId(
          item.section,
          indicatorNumber({ section: item.section, id: code }),
        ) !== code)
    )
      throw Object.assign(
        Error(
          'Use the section abbreviation and indicator number for the question ID.',
        ),
        { status: 400 },
      )
    const matches = owners.filter(
      (row) => row.code.toUpperCase() === code.toUpperCase(),
    )
    if (
      matches.some(
        (row) =>
          !(renumber || existingMapping) ||
          row.kind !== entityType ||
          row.entity !== item.id,
      )
    )
      throw Object.assign(
        Error(code + ' is already assigned. Choose another indicator number.'),
        { status: 409 },
      )
    if (matches.length) continue
    owners.push({ code, kind: entityType, entity: item.id })
    if (renumber)
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
        VALUES ((SELECT id FROM app_user WHERE external_subject=?),'assignIndicatorNumber','INDICATOR_NUMBER',?,?)`,
        [actor, code, JSON.stringify({ kind: entityType, entity: item.id })],
      )
  }
}

export async function saveDrafts(frames, definitions = []) {
  await transaction(async (q) => {
    await reserveCodes(q, definitions, frames[0]?.audit.at(-1)?.actor)
    for (const f of frames.sort((a, b) => a.id.localeCompare(b.id)))
      if (!(await saveFrame(q, f.id, f, f.revision)))
        throw Object.assign(
          Error('Another editor changed a category. Refresh and retry.'),
          { status: 409 },
        )
  })
}
export const publish = (f) =>
  transaction((q) => saveFrame(q, f.id, f, f.revision, true))
export async function hasUnitForm(phone) {
  return (
    (
      await query(
        'SELECT 1 FROM stable_unit u JOIN assessment a ON a.unit_id=u.id WHERE u.source_key=? LIMIT 1',
        [phone],
      )
    ).length > 0
  )
}
