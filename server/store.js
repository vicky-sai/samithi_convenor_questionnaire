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
async function readFrames(q, id, draftFor) {
  const frames = await q(
    frameworkSql + (id ? ' WHERE f.code=?' : ' ORDER BY f.code'),
    id ? [id] : [],
  )
  if (!frames.length) return frames
  const ids = frames.map((f) => f.dbId)
  const slots = ids.map(() => '?').join(',')
  const editions = await q(
    'SELECT * FROM framework_version WHERE framework_id IN (' +
      slots +
      ') ORDER BY version_no DESC',
    ids,
  )
  const events = await q(
    "SELECT object_id,details FROM audit_event WHERE object_type='FRAMEWORK' AND object_id IN (" +
      slots +
      ') ORDER BY id',
    ids.map(String),
  )
  for (const f of frames) {
    const versions = editions.filter((v) => v.framework_id === f.dbId)
    f.versions = versions
      .filter((v) => ['PUBLISHED', 'ARCHIVED'].includes(v.status))
      .map((v) => v.version_no)
      .reverse()
    f.published =
      versions.find((v) => v.status === 'PUBLISHED')?.version_no || 0
    f.draft =
      !draftFor || f.id === draftFor
        ? await readCatalog(
            q,
            versions.find((v) => v.status === 'DRAFT'),
          )
        : null
    f.audit = events
      .filter((r) => r.object_id === String(f.dbId))
      .map((r) => json(r.details))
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
export async function list(kind, cycleId, draftFor) {
  if (kind === 'account')
    return (await query(accountSql + ' ORDER BY external_subject')).map(account)
  return transaction(
    (q) =>
      kind === 'framework'
        ? readFrames(q, null, draftFor)
        : readForms(q, { cycleId }),
    true,
  )
}
export async function versionCatalog(code, version, cycleId, category = code) {
  return transaction(async (q) => {
    const [v] = await q(
      `SELECT v.* ${cycleId ? ",JSON_EXTRACT(c.policy,'$.questionnaire') AS cycle_rules" : ''}
       FROM framework_version v JOIN framework f ON f.id=v.framework_id
       ${cycleId ? 'JOIN assessment_cycle c ON c.source_code=?' : ''}
       WHERE f.code=? AND v.version_no=? AND v.status IN ('PUBLISHED','ARCHIVED')`,
      cycleId ? [cycleId, code, version] : [code, version],
    )
    const master = await readCatalog(q, v)
    return applyCycleQuestions(master, json(v?.cycle_rules)?.[category])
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
    await q(
      "UPDATE framework_version SET status='ARCHIVED' WHERE framework_id=? AND status='PUBLISHED'",
      [frameId],
    )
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
    let patched = false
    if (draft && data.definitionPatch) {
      const { kind, item, changed } = data.definitionPatch
      const params = []
      let body = 'definition'
      for (const key of changed) {
        // Keys come only from the server-side list of JSON-backed properties.
        if (item[key] === undefined) body = `JSON_REMOVE(${body}, '$.${key}')`
        else {
          body = `JSON_SET(${body}, '$.${key}', JSON_EXTRACT(?, '$'))`
          params.push(JSON.stringify(item[key]))
        }
      }
      const result = await q(
        `UPDATE version_definition d JOIN master_entity m ON m.id=d.entity_id
         SET d.active=?, d.applicable=?, d.definition=${body}
         WHERE d.version_id=? AND m.entity_type=? AND m.code=?`,
        [
          item.active !== false,
          item.categoryEnabled !== false,
          ...params,
          versionId,
          kind,
          item.id,
        ],
      )
      patched = result.affectedRows === 1
    }
    if (!patched) {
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
  }
  const event = data.audit.at(-1)
  if (event)
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
    VALUES ((SELECT id FROM app_user WHERE external_subject=?),?,'FRAMEWORK',?,?)`,
      [event.actor, event.action, String(frameId), JSON.stringify(event)],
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
