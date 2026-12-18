// Master default gradation rules in the Frameworks tab: one configuration per
// category for each framework version. A working draft is edited freely; a published or
// archived version's defaults can also change, with publishing permission and after a
// confirmation, because the cycles using them change with them.
import { json, query, transaction } from './database.js'
import { readCatalog } from './catalog-store.js'
import { applyCycleQuestions } from './cycle-questionnaire.js'
import { levelOf } from '../src/data/admin-levels.js'
import { categoryName } from '../src/data/tracker-category.js'
import { cleanConfig, configIssues } from '../src/data/gradation.js'
import { configRow, gradedLevels, readGradeConfig, saveGradeConfig, supersedeGradation } from './gradation-store.js'

const fail = (status, message, extra = {}) => {
  throw Object.assign(new Error(message), { status, ...extra })
}

// The portal's name for a category, such as Bhajan Mandali, else its framework's label.
// Unit categories share the master framework, so they have no label of their own.
const named = (row) => ({ ...row, name: categoryName(row.code) === row.code ? row.name : categoryName(row.code) })

// Unit categories share the master framework; every other level has a category of its own.
export async function levelCategories(q, master) {
  const level = levelOf(master)
  const rows = await q(
    `SELECT c.id,c.code,COALESCE((SELECT f.portal_label FROM framework f WHERE f.category_id=c.id ORDER BY f.id LIMIT 1),c.code) AS name
    FROM category c WHERE c.active ORDER BY c.code`,
  )
  return rows.filter((r) => levelOf(r.code) === level).map(named)
}

async function edition(q, master, editionId, lock = false) {
  if (!Number.isSafeInteger(editionId)) fail(400, 'Choose a framework edition.')
  const [version] = await q(
    `SELECT v.* FROM framework_version v JOIN framework f ON f.id=v.framework_id
    WHERE v.id=? AND f.code=? AND v.status IN ('DRAFT','PUBLISHED','ARCHIVED')${lock ? ' FOR UPDATE' : ''}`,
    [editionId, master],
  )
  if (!version) fail(404, 'The framework edition was not found.', { stale: true })
  return version
}

// Each category's master defaults for an edition.
export function gradationView(master, editionId, canEdit, canPublish = false) {
  return transaction(async (q) => {
    const version = await edition(q, master, editionId)
    const categories = await levelCategories(q, master)
    const configs = {}
    for (const c of categories) configs[c.code] = await readGradeConfig(q, { version: version.id, category: c.id })
    const published = version.status !== 'DRAFT'
    return {
      editionId: version.id,
      editable: canEdit && (!published || canPublish),
      published,
      categories: categories.map((c) => ({ id: c.code, name: c.name })),
      configs,
    }
  }, true)
}

// The cycles, other than archived ones, that grade a category with a version's master
// defaults because they have no rules of their own for it.
async function defaultUsers(q, version, category) {
  return q(
    `SELECT c.AssessmentCycleID AS id,c.source_code AS code,c.name FROM cycle_framework b
    JOIN assessment_cycle c ON c.AssessmentCycleID=b.cycle_id
    WHERE b.version_id=? AND b.category_id=? AND c.status<>'ARCHIVED'
      AND NOT EXISTS (SELECT 1 FROM grade_config g WHERE g.cycle_id=c.AssessmentCycleID AND g.category_id=b.category_id)
    ORDER BY c.AssessmentCycleID`,
    [version, category],
  )
}
const list = (names) => (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0])

// Save one category's master defaults on a working draft, or on a published or archived
// version. A published version's defaults change the cycles that use them, so saving one
// needs publishing permission and a confirmation naming those cycles; their grades made
// with the earlier rules are superseded, to be run again. Archived cycles and cycles with
// rules of their own are not affected.
export function saveGradation(master, b, actor, canPublish = false) {
  return transaction(async (q) => {
    const version = await edition(q, master, b.editionId, true)
    const published = version.status !== 'DRAFT'
    if (published && !canPublish)
      fail(403, 'Changing the gradation rules of a published version needs publishing permission.')
    const category = (await levelCategories(q, master)).find((c) => c.code === b.category)
    if (!category) fail(400, 'Choose a category of this framework.')
    if (b.revision != null && !Number.isSafeInteger(b.revision)) fail(400, 'Reload the gradation rules and try again.')
    const catalog = await readCatalog(q, version)
    const where = { version: version.id, category: category.id }
    const users = published ? await defaultUsers(q, version.id, category.id) : []
    const graded = []
    if (published) {
      // Refuse unusable or stale rules before asking to confirm them.
      const [error] = configIssues(cleanConfig(b.config), catalog, false).errors
      if (error) fail(400, error)
      if (((await configRow(q, where))?.revision ?? null) !== (b.revision ?? null))
        fail(409, 'The gradation rules were changed in another session. Reload and try again.', { stale: true })
      const levels = changedLevels(await readGradeConfig(q, where), b.config)
      for (const c of users) {
        const done = await gradedLevels(q, c.id, category.id)
        const affected = levels.filter((l) => done.includes(l))
        if (affected.length) graded.push({ ...c, levels: affected })
      }
    }
    if (published && b.confirmPublished !== true)
      fail(
        409,
        `Version ${version.version_no} is published. ` +
          (users.length
            ? `Its default rules for ${category.name} are used by ${list(users.map((c) => c.name))}, which ${users.length === 1 ? 'has' : 'have'} no rules of ${users.length === 1 ? 'its' : 'their'} own. Saving changes how ${users.length === 1 ? 'it grades' : 'they grade'}.` +
              (graded.length
                ? ` The grades already given in ${list(graded.map((c) => c.name))} are marked superseded, and the gradation must be run again.`
                : '')
            : `No cycle uses its default rules for ${category.name} now; cycles that use this version later grade with the new rules.`) +
          ' Cycles with their own rules and archived cycles are not affected.',
        { confirmRequired: true, cycles: users.map((c) => c.name), superseding: graded.map((c) => c.name) },
      )
    const { revision, config } = await saveGradeConfig(q, where, b.config, b.revision ?? null, catalog)
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
      VALUES ((SELECT id FROM app_user WHERE external_subject=?),'saveGradation','FRAMEWORK',?,?)`,
      [
        actor,
        String(version.framework_id),
        JSON.stringify({
          actor,
          action: 'saveGradation',
          created_at: new Date().toISOString(),
          detail: {
            edition: published ? 'Version ' + version.version_no : version.edition_name || 'Working draft',
            category: category.name,
            revision,
            rules: config,
            ...(published && { cycles: users.map((c) => c.name) }),
          },
        }),
      ],
    )
    let superseded = 0
    for (const c of graded) {
      superseded += await supersedeGradation(q, c.id, { category: category.id, levels: c.levels })
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
        SELECT id,'Master gradation rules changed','CYCLE',?,? FROM app_user WHERE external_subject=?`,
        [c.code, (category.name + ' · version ' + version.version_no + ' · ' + c.levels.map((l) => l.toLowerCase()).join(' and ') + ' grades superseded').slice(0, 512), actor],
      )
    }
    return { revision, config: await readGradeConfig(q, where), ...(published && { cycles: users.map((c) => c.name), superseded }) }
  })
}

// Errors in a draft's gradation rules that block publishing it.
export async function publishIssues(master, editionId, catalog) {
  const [version] = await query(
    `SELECT v.id FROM framework_version v JOIN framework f ON f.id=v.framework_id
    WHERE f.code=? AND v.status='DRAFT' AND ${editionId == null ? 'v.version_no=0' : 'v.id=?'}`,
    editionId == null ? [master] : [master, editionId],
  )
  if (!version) return []
  const issues = []
  for (const c of await levelCategories(query, master)) {
    const config = await readGradeConfig(query, { version: version.id, category: c.id })
    if (config)
      issues.push(...configIssues(config, catalog, false).errors.map((m) => `Gradation for ${c.name} · ${m}`))
  }
  return issues
}

// ---- Cycles -------------------------------------------------------------------------
// A cycle category uses its bound version's master defaults until it has rules of its own.

async function cycleRow(q, cycleId, lock = false) {
  if (typeof cycleId !== 'string') fail(400, 'Choose an assessment cycle.')
  const [cycle] = await q(
    `SELECT AssessmentCycleID AS id,source_code AS code,name,status,JSON_EXTRACT(policy,'$.questionnaire') AS questionnaire
    FROM assessment_cycle WHERE source_code=?${lock ? ' FOR UPDATE' : ''}`,
    [cycleId],
  )
  if (!cycle) fail(404, 'Assessment cycle was not found.', { stale: true })
  return cycle
}
// The categories a cycle binds, with the framework version each one uses.
export async function cycleBindings(q, cycle) {
  const rows = await q(
    `SELECT b.category_id,c.code,COALESCE((SELECT x.portal_label FROM framework x WHERE x.category_id=c.id ORDER BY x.id LIMIT 1),c.code) AS name,
    b.version_id,v.version_no,f.code AS source
    FROM cycle_framework b JOIN category c ON c.id=b.category_id JOIN framework f ON f.id=b.framework_id
    JOIN framework_version v ON v.id=b.version_id WHERE b.cycle_id=? ORDER BY c.code`,
    [cycle],
  )
  return rows.map(named)
}
// The questions, settings and pillars a cycle category grades.
export async function cycleCatalog(q, cycle, binding) {
  const [version] = await q('SELECT * FROM framework_version WHERE id=?', [binding.version_id])
  const rules = json(cycle.questionnaire) || {}
  return applyCycleQuestions(await readCatalog(q, version), rules[binding.code])
}
// The rules a cycle category grades with: its own, else its version's master defaults.
export async function effectiveGradeConfig(q, cycle, binding) {
  const own = await readGradeConfig(q, { cycle: cycle.id, category: binding.category_id, version: binding.version_id })
  return own
    ? { config: own, source: 'cycle' }
    : { config: await readGradeConfig(q, { version: binding.version_id, category: binding.category_id }), source: 'master' }
}

export function cycleGradationView(cycleId, canEdit) {
  return transaction(async (q) => {
    const cycle = await cycleRow(q, cycleId)
    const bound = await cycleBindings(q, cycle.id)
    const categories = []
    for (const b of bound)
      categories.push({
        id: b.code,
        name: b.name,
        source: b.source,
        version: b.version_no,
        own: await readGradeConfig(q, { cycle: cycle.id, category: b.category_id, version: b.version_id }),
        master: await readGradeConfig(q, { version: b.version_id, category: b.category_id }),
      })
    // Other cycles of the same level with rules of their own can be copied from.
    const level = levelOf(bound[0]?.code || '')
    const sources = (
      await q(
        `SELECT c.source_code AS cycleId,c.name,cat.code AS category FROM grade_config g
        JOIN assessment_cycle c ON c.AssessmentCycleID=g.cycle_id JOIN category cat ON cat.id=g.category_id
        WHERE g.cycle_id<>? ORDER BY c.reference_start DESC,c.AssessmentCycleID DESC,cat.code`,
        [cycle.id],
      )
    ).filter((r) => levelOf(r.category) === level)
    return { editable: canEdit && cycle.status !== 'ARCHIVED', categories, sources }
  }, true)
}

// The levels whose grades a change of rules affects. Pillar settings and pillar rules
// change pillar grades, and so the overall grade; overall rules change only the overall grade.
function changedLevels(before, after) {
  const part = (config, level) => {
    const c = cleanConfig(config || {})
    return JSON.stringify({ pillars: c.pillars, sets: c.sets.filter((s) => s.level === level) })
  }
  if (part(before, 'PILLAR') !== part(after, 'PILLAR')) return ['PILLAR', 'OVERALL']
  return part(before, 'OVERALL') !== part(after, 'OVERALL') ? ['OVERALL'] : []
}

// Save a cycle category's own rules, or remove them (config null) to use the master defaults again.
// Once the category is graded, a change that affects its grades must be confirmed, and
// supersedes them, so the gradation is run again.
export function saveCycleGradation(b, actor) {
  return transaction(async (q) => {
    const cycle = await cycleRow(q, b.cycleId, true)
    if (cycle.status === 'ARCHIVED') fail(400, 'An archived cycle keeps its gradation rules.')
    const binding = (await cycleBindings(q, cycle.id)).find((x) => x.code === b.category)
    if (!binding) fail(400, 'Choose a category of this cycle.')
    if (b.revision != null && !Number.isSafeInteger(b.revision)) fail(400, 'Reload the gradation rules and try again.')
    const where = { cycle: cycle.id, category: binding.category_id, version: binding.version_id }
    const master = await readGradeConfig(q, { version: binding.version_id, category: binding.category_id })
    const before = (await readGradeConfig(q, where)) || master
    const graded = await gradedLevels(q, cycle.id, binding.category_id)
    const affected = changedLevels(before, b.config === null ? master : b.config).filter((level) => graded.includes(level))
    if (affected.length && b.confirmRerun !== true)
      fail(409, `${binding.name} has been graded with these rules. Confirm the change to supersede its grades and run the gradation again.`, {
        rerunRequired: true,
      })
    let revision = null,
      config = null
    if (b.config === null) {
      const row = await configRow(q, where, true)
      if ((row?.revision ?? null) !== (b.revision ?? null))
        fail(409, 'The gradation rules were changed in another session. Reload and try again.', { stale: true })
      if (row) await q('DELETE FROM grade_config WHERE id=?', [row.id])
    } else {
      const saved = await saveGradeConfig(q, where, b.config, b.revision ?? null, await cycleCatalog(q, cycle, binding))
      revision = saved.revision
      config = saved.config
    }
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail,details)
      SELECT id,?,'CYCLE',?,?,? FROM app_user WHERE external_subject=?`,
      [
        config ? 'Saved gradation rules' : 'Returned to the master gradation rules',
        cycle.code,
        (binding.name + (config ? ' · revision ' + revision : '')).slice(0, 512),
        JSON.stringify({ category: binding.code, revision, rules: config }),
        actor,
      ],
    )
    const superseded = affected.length ? await supersedeGradation(q, cycle.id, { category: binding.category_id, levels: affected }) : 0
    return { revision, config: config && (await readGradeConfig(q, where)), superseded }
  })
}

// Errors in the rules each category of a cycle grades with, against its current
// questions and settings. Reported after a cycle is saved; runs refuse them.
export function cycleGradationIssues(cycleId) {
  return transaction(async (q) => {
    const cycle = await cycleRow(q, cycleId)
    const issues = []
    for (const binding of await cycleBindings(q, cycle.id)) {
      const { config } = await effectiveGradeConfig(q, cycle, binding)
      if (!config) continue
      const [first] = configIssues(config, await cycleCatalog(q, cycle, binding), false).errors
      if (first) issues.push(`${binding.name} · ${first}`)
    }
    return issues
  }, true)
}
