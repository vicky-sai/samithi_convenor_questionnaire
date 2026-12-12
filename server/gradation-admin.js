// Master default gradation rules in the Frameworks tab: one configuration per
// category for each framework version, edited only while the version is a draft.
import { query, transaction } from './database.js'
import { readCatalog } from './catalog-store.js'
import { levelOf } from '../src/data/admin-levels.js'
import { configIssues } from '../src/data/gradation.js'
import { readGradeConfig, saveGradeConfig } from './gradation-store.js'

const fail = (status, message, extra = {}) => {
  throw Object.assign(new Error(message), { status, ...extra })
}

// Unit categories share the master framework; every other level has a category of its own.
export async function levelCategories(q, master) {
  const level = levelOf(master)
  const rows = await q(
    `SELECT c.id,c.code,COALESCE((SELECT f.portal_label FROM framework f WHERE f.category_id=c.id ORDER BY f.id LIMIT 1),c.code) AS name
    FROM category c WHERE c.active ORDER BY c.code`,
  )
  return rows.filter((r) => levelOf(r.code) === level)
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
export function gradationView(master, editionId, canEdit) {
  return transaction(async (q) => {
    const version = await edition(q, master, editionId)
    const categories = await levelCategories(q, master)
    const configs = {}
    for (const c of categories) configs[c.code] = await readGradeConfig(q, { version: version.id, category: c.id })
    return {
      editionId: version.id,
      editable: canEdit && version.status === 'DRAFT',
      categories: categories.map((c) => ({ id: c.code, name: c.name })),
      configs,
    }
  }, true)
}

// Save one category's master defaults on a working draft.
export function saveGradation(master, b, actor) {
  return transaction(async (q) => {
    const version = await edition(q, master, b.editionId, true)
    if (version.status !== 'DRAFT')
      fail(409, 'This edition is published. Choose a working draft to change its gradation rules.', { stale: true })
    const category = (await levelCategories(q, master)).find((c) => c.code === b.category)
    if (!category) fail(400, 'Choose a category of this framework.')
    if (b.revision != null && !Number.isSafeInteger(b.revision)) fail(400, 'Reload the gradation rules and try again.')
    const catalog = await readCatalog(q, version)
    const where = { version: version.id, category: category.id }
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
          detail: { edition: version.edition_name || 'Working draft', category: category.name, revision, rules: config },
        }),
      ],
    )
    return { revision, config: await readGradeConfig(q, where) }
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
