// The order of a question's answer options, changed on an in-progress cycle. It changes the
// published version the cycle uses, without a new version, and is copied into the
// framework's working drafts so the next version keeps it. Only the order respondents see
// changes: answers are kept by their option codes, so answers already given, submissions,
// reports and fulfilment rules stay as they are.
import { transaction } from './database.js'
import { entityCode, readCatalog } from './catalog-store.js'
import { cycleVersions, fieldAt, optionTargets } from './cycle-options.js'

const problem = (status, message, extra) => Object.assign(Error(message), { status }, extra)
const purpose = 'Answer options can be reordered only on an in-progress cycle.'
const samePath = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
const list = (names) => names.join(', ')
const and = (names) => (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0] || '')

// The request's question and new order, checked.
export function orderRequest(b) {
  const path = b.path ?? []
  if (typeof b.question !== 'string' || !b.question || !Array.isArray(path) || path.some((id) => typeof id !== 'string'))
    throw problem(400, 'Choose the question whose answers to reorder.')
  if (!Array.isArray(b.order) || !b.order.length || b.order.length > 500 ||
      b.order.some((id) => typeof id !== 'string' || !id) || new Set(b.order).size !== b.order.length)
    throw problem(400, 'Put each answer option in the new order once.')
  return { question: b.question, path, order: [...b.order] }
}

// Why an order does not fit a list of options: it must hold each of them exactly once.
export function orderError(ids, order) {
  return ids.length === order.length && ids.every((id) => order.includes(id))
    ? '' : 'The answer options changed in another session. Refresh and try again.'
}

// What happens to a working draft: the new order is copied where the draft still has the
// published version's options in their old order, and it is skipped where the draft has
// other options or its own order.
export function orderDraftPlan(catalog, r, before) {
  const question = catalog.questions.find((x) => x.id === r.question)
  if (!question) return { action: 'skip', reason: 'it does not have ' + r.question }
  const field = fieldAt(question, r.path)
  if (!field || !['choice', 'multi'].includes(field.type))
    return { action: 'skip', reason: 'it does not have that part of ' + r.question }
  if (field.optionsSource || !Array.isArray(field.options))
    return { action: 'skip', reason: 'its answers to ' + r.question + ' come from a Sai Connect list' }
  const ids = field.options.map((o) => o.id)
  if (sameList(ids, r.order)) return { action: 'same' }
  if (orderError(ids, r.order)) return { action: 'skip', reason: 'its answer options differ' }
  if (!sameList(ids, before)) return { action: 'skip', reason: 'it has its own order' }
  return { action: 'copy' }
}

// Each option's position under its question or part of a question, in one version. The
// versions are read back afterwards to check every option has its place.
async function writeOrder(q, versionId, r) {
  const steps = r.path.map((id) => ['field', id])
  for (const [i, id] of r.order.entries()) {
    const result = await q(
      `UPDATE version_definition d JOIN master_entity m ON m.id=d.entity_id SET d.display_order=?
      WHERE d.version_id=? AND m.entity_type='OPTION' AND m.code=?`,
      [i, versionId, entityCode(r.question, [...steps, ['option', id]])],
    )
    if (result.affectedRows > 1) throw problem(409, 'The version changed in another session. Refresh and try again.')
  }
}

export function reorderCycleOptions(b, actor) {
  const r = orderRequest(b)
  return transaction(async (q) => {
    const { c, chosen, versions, drafts, nameOf } = await cycleVersions(q, b, true, purpose)
    if (b.revision !== c.cycle.revision)
      throw problem(409, 'The cycle was edited in another session. Refresh and try again.')
    const several = versions.size > 1
    let target
    const before = new Map()
    for (const v of versions.values()) {
      const found = optionTargets(v.catalog).find((t) => t.question === r.question && samePath(t.path, r.path))
      if (!found)
        throw problem(400, 'Choose a question whose answers are options of its own' + (several ? ' in every chosen unit category.' : '.'))
      const ids = found.options.map((o) => o.id)
      const error = orderError(ids, r.order)
      if (error) throw problem(409, error)
      before.set(v.id, ids)
      target ??= found
    }
    const changes = [...versions.values()].filter((v) => !sameList(before.get(v.id), r.order))
    if (!changes.length) throw problem(400, 'The answer options are already in this order.')
    // A draft is compared with its own framework's published order.
    const oldOrder = (frameworkId) => before.get([...versions.values()].find((v) => v.framework_id === frameworkId)?.id) || []
    for (const d of drafts) {
      d.catalog = await readCatalog(q, d)
      d.plan = orderDraftPlan(d.catalog, r, oldOrder(d.framework_id))
    }
    const ids = changes.map((v) => v.id)
    const users = await q(
      `SELECT DISTINCT a.AssessmentCycleID AS id,a.source_code AS code,a.name FROM cycle_framework b
      JOIN assessment_cycle a ON a.AssessmentCycleID=b.cycle_id
      WHERE b.version_id IN (${ids.map(() => '?').join(',')}) ORDER BY a.AssessmentCycleID`,
      ids,
    )
    const others = users.filter((u) => u.id !== c.cycle.id).map((u) => u.name)
    const names = new Map(target.options.map((o) => [o.id, o.label]))
    const name = target.code + (r.path.length ? ' › ' + target.field : '')
    const numbers = changes.map((v) => v.version_no)
    const versionText = (numbers.length > 1 ? 'versions ' : 'version ') + and(numbers.map(String))
    const categories = chosen.filter((x) => changes.some((v) => v.id === x.id)).map((x) => nameOf(x.category))
    const draftText = (action) => list(drafts.filter((d) => d.plan.action === action).map((d) =>
      action === 'skip' ? d.name + ', as ' + d.plan.reason : d.name))
    if (b.confirm !== true)
      throw problem(409, [
        'The answers of ' + name + ' are shown in this order in ' + versionText + ' for ' + and(categories) + ': ' +
          r.order.map((id) => names.get(id) || id).join(' · ') + '.',
        'Only the order respondents see changes: answers already given, submissions, reports and fulfilment rules stay as they are.',
        others.length ? 'The other cycles using ' + versionText + ' show the new order too: ' + list(others) + '.' : '',
        drafts.length ? '' : 'There is no working draft to copy it into.',
        draftText('copy') && 'It is copied into these working drafts: ' + draftText('copy') + '.',
        draftText('same') && 'These working drafts already have it: ' + draftText('same') + '.',
        draftText('skip') && 'These drafts are skipped: ' + draftText('skip') + '.',
      ].filter(Boolean).join(' '), { confirmRequired: true })

    for (const v of changes) {
      await writeOrder(q, v.id, r)
      await q('UPDATE framework_version SET lock_version=? WHERE id=?', [v.revision + 1, v.id])
    }
    await q('UPDATE assessment_cycle SET lock_version=lock_version+1 WHERE AssessmentCycleID=?', [c.cycle.id])
    for (const d of drafts) {
      if (d.plan.action !== 'copy') continue
      await writeOrder(q, d.id, r)
      await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [d.id])
      await q('UPDATE framework SET portal_revision=portal_revision+1 WHERE id=?', [d.framework_id])
    }
    // The versions hold the new order, as read back.
    for (const v of changes) {
      const saved = optionTargets(await readCatalog(q, v)).find((t) => t.question === r.question && samePath(t.path, r.path))
      if (!sameList(saved.options.map((o) => o.id), r.order))
        throw problem(409, 'The version changed in another session. Refresh and try again.')
    }

    const report = {
      question: target.code,
      field: target.field,
      order: r.order,
      versions: numbers,
      categories,
      cycles: others,
      drafts: drafts.filter((d) => d.plan.action !== 'none')
        .map((d) => ({ name: d.name, action: d.plan.action, reason: d.plan.reason || '' })),
    }
    for (const frameworkId of new Set(changes.map((v) => v.framework_id)))
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
        VALUES ((SELECT id FROM app_user WHERE external_subject=?),'reorderCycleOptions','FRAMEWORK',?,?)`,
        [actor, String(frameworkId), JSON.stringify({
          actor, action: 'reorderCycleOptions', created_at: new Date().toISOString(),
          detail: { ...report, cycle: c.cycle.code, path: r.path, from: before.get(changes[0].id) },
        })],
      )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Reordered answer options','CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        c.cycle.code,
        ((numbers.length > 1 ? 'Versions ' : 'Version ') + and(numbers.map(String)) + ' · ' + name + ' · ' +
          r.order.map((id) => names.get(id) || id).join(', ') +
          ' · drafts: ' + (report.drafts.map((d) => d.name + ' ' + d.action).join(', ') || 'none')).slice(0, 512),
        actor,
      ],
    )
    return report
  })
}
