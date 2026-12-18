// An in-progress cycle can take new questions and options without moving to another
// version. They are written in a working draft, then appended to the published version
// the cycle uses. Published versions accept additions only: existing rows are never
// rewritten, so every submitted answer reads exactly as before. The additions arrive
// switched off in every cycle that already uses the version.
import { transaction, json } from './database.js'
import { readCatalog, catalogRows, insertRows } from './catalog-store.js'
import { writeQuestionRule, cycleQuestionRules } from './question-assessment-store.js'
import { validateCycleQuestions } from './cycle-questionnaire.js'
import { choiceFields, masterFrameworkId } from '../src/data/cycle-questionnaire.js'
import { label } from '../src/framework.js'
import { choiceListIssue } from '../src/data/choice-lists.js'
import { displayCode } from '../src/data/definition-codes.js'
import { readChoiceLists } from './choice-lists.js'

const problem = (status, message) => Object.assign(Error(message), { status })
const samePath = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Question ids a question's display conditions refer to.
const conditionIds = (w) =>
  !w ? [] : w.all || w.any ? (w.all || w.any).flatMap(conditionIds)
    : w.id?.startsWith('source.') ? [] : [w.id]

function fieldAt(question, path) {
  let field = question
  for (const id of path) field = field?.fields?.find((f) => f.id === id)
  return field
}

// The in-progress cycle, its bindings, the chosen category's version and the working drafts
// of that version's framework.
export async function cycleVersion(q, b, lock, purpose) {
  if (lock) await q('SELECT id FROM framework WHERE code=? FOR UPDATE', [masterFrameworkId])
  const [cycle] = await q(
    `SELECT AssessmentCycleID AS id,source_code AS code,LOWER(status) AS status,lock_version AS revision
    FROM assessment_cycle WHERE source_code=?` + (lock ? ' FOR UPDATE' : ''),
    [b.cycleId],
  )
  if (!cycle) throw problem(404, 'Cycle was not found.')
  if (cycle.status !== 'open' || cycle.code === 'initial')
    throw problem(409, purpose)
  const bindings = await q(
    `SELECT c.code AS category,v.id,v.framework_id,v.version_no,v.status,v.translation_release_id,v.portal_metadata
    FROM cycle_framework b JOIN category c ON c.id=b.category_id JOIN framework_version v ON v.id=b.version_id
    WHERE b.cycle_id=? ORDER BY c.code`,
    [cycle.id],
  )
  const version = b.category == null ? bindings[0] : bindings.find((x) => x.category === b.category)
  if (!version) throw problem(400, 'Choose a unit category of this cycle.')
  return { cycle, bindings, version, drafts: await frameworkDrafts(q, version.framework_id) }
}

// The working drafts of a framework, the main one first.
export function frameworkDrafts(q, frameworkId) {
  return q(
    `SELECT id,framework_id,COALESCE(edition_name,'Working draft') AS name,translation_release_id,portal_metadata
    FROM framework_version WHERE framework_id=? AND status='DRAFT' ORDER BY version_no=0 DESC,id`,
    [frameworkId],
  )
}

// The same, with the chosen draft and both catalogues.
export async function context(q, b, lock, purpose = 'Questions can be added from a draft only to an in-progress cycle.') {
  const { cycle, bindings, version, drafts } = await cycleVersion(q, b, lock, purpose)
  const draft = b.draftId == null ? drafts[0] : drafts.find((d) => String(d.id) === String(b.draftId))
  if (!draft)
    throw drafts.length
      ? problem(400, 'Choose a draft of this framework.')
      : problem(409, 'This framework has no working draft to add from.')
  return {
    cycle, bindings, version, drafts, draft,
    published: await readCatalog(q, version),
    source: await readCatalog(q, draft),
  }
}

// What the draft has that the published version lacks.
function candidates({ published, source }) {
  const have = new Set(published.questions.map((x) => x.id))
  const sections = new Map(published.sections.map((s) => [s.id, s]))
  const fresh = source.questions.filter((x) => x.active !== false && !have.has(x.id))
  const questions = fresh.map((x) => {
    const needs = [...new Set([...conditionIds(x.when), ...(x.indicator?.questions || [])])]
      .filter((id) => !have.has(id))
    const missing = needs.filter((id) => !fresh.some((other) => other.id === id))
    const points = new Set((published.dataPoints || []).map((p) => p.id))
    return {
      id: x.id,
      label: label(x.label),
      section: label(sections.get(x.section)?.label) || x.section,
      needs: needs.filter((id) => !missing.includes(id)),
      blocked: !sections.has(x.section)
        ? 'Its section or pillar is not in this version.'
        : missing.length
          ? 'It depends on ' + missing.join(', ') + ', which is not in this version or the draft.'
          : (x.indicator?.dataPoints || []).some((id) => !points.has(id))
            ? 'Its evidence uses a data point that is not in this version.'
            : '',
    }
  })
  const options = []
  for (const x of source.questions) {
    const existing = published.questions.find((p) => p.id === x.id)
    if (!existing) continue
    for (const { field, path } of choiceFields(x)) {
      const target = fieldAt(existing, path)
      if (!target?.options || target.optionsSource) continue
      for (const o of field.options || [])
        if (o.active !== false && !target.options.some((t) => t.id === o.id))
          options.push({
            question: x.id,
            questionLabel: label(x.label),
            path,
            field: path.length ? label(field.label) : '',
            option: o.id,
            label: label(o.label),
          })
    }
  }
  return { questions, options }
}

export async function draftAdditions(b) {
  return transaction(async (q) => {
    const c = await context(q, b, false)
    return {
      cycleId: c.cycle.code,
      revision: c.cycle.revision,
      category: c.version.category,
      categories: c.bindings.map((x) => x.category),
      version: c.version.version_no,
      draftId: c.draft.id,
      drafts: c.drafts.map(({ id, name }) => ({ id, name })),
      ...candidates(c),
    }
  })
}

export async function addFromDraft(b, actor) {
  const questionIds = Array.isArray(b.questions) ? [...new Set(b.questions)] : null
  const optionKeys = Array.isArray(b.options) ? b.options : null
  if (!questionIds || !optionKeys || (!questionIds.length && !optionKeys.length))
    throw problem(400, 'Choose at least one question or option to add.')
  return transaction(async (q) => {
    const c = await context(q, b, true)
    if (b.revision !== c.cycle.revision)
      throw problem(409, 'The cycle was edited in another session. Refresh and try again.')
    const offered = candidates(c)
    for (const id of questionIds) {
      const item = offered.questions.find((x) => x.id === id)
      if (!item) throw problem(400, 'Choose questions that are new in the draft.')
      if (item.blocked) throw problem(409, id + ': ' + item.blocked)
      const left = item.needs.filter((need) => !questionIds.includes(need))
      if (left.length) throw problem(409, id + ' needs ' + left.join(', ') + '. Add them together.')
    }
    const options = optionKeys.map((o) => {
      const match = offered.options.find((x) =>
        x.question === o?.question && samePath(x.path, o?.path) && x.option === o?.option)
      if (!match) throw problem(400, 'Choose options that are new in the draft.')
      return match
    })
    const listIssue = choiceListIssue(
      questionIds.map((id) => c.source.questions.find((x) => x.id === id)),
      (await readChoiceLists(q)).lists,
      displayCode,
    )
    if (listIssue) throw problem(409, listIssue)
    // The version as it is, plus the chosen additions at the end of their lists.
    const merged = structuredClone(c.published)
    for (const id of questionIds)
      merged.questions.push(structuredClone(c.source.questions.find((x) => x.id === id)))
    for (const o of options) {
      const from = fieldAt(c.source.questions.find((x) => x.id === o.question), o.path)
      fieldAt(merged.questions.find((x) => x.id === o.question), o.path).options
        .push(structuredClone(from.options.find((x) => x.id === o.option)))
    }
    const rows = catalogRows(merged)
    const key = (n) => n.type + ':' + n.code
    const existing = new Set(
      (await q(
        `SELECT m.entity_type AS type,m.code FROM version_definition d JOIN master_entity m ON m.id=d.entity_id WHERE d.version_id=?`,
        [c.version.id],
      )).map(key),
    )
    const added = rows.nodes.filter((n) => !existing.has(key(n)))
    // Only the chosen questions, their fields and options, and the chosen options may be new.
    const allowed = new Set(questionIds.map((id) => rows.questions.get(id)))
    for (const n of added) if (allowed.has(n.parent)) allowed.add(n)
    for (const o of options) {
      let at = rows.questions.get(o.question)
      for (const id of o.path) at = rows.nodes.find((n) => n.parent === at && n.type === 'FIELD' && n.body.id === id)
      allowed.add(rows.nodes.find((n) => n.parent === at && n.type === 'OPTION' && n.body.id === o.option))
    }
    const foreign = added.find((n) => !allowed.has(n))
    if (foreign)
      throw problem(409, 'The chosen items need ' + (foreign.type === 'DATA_POINT'
        ? 'the data point ' + (foreign.body.path || foreign.code)
        : foreign.type.toLowerCase() + ' ' + foreign.code) + ', which is not in this version.')
    const isNew = new Set(added)
    if (rows.links.some(([n, input]) => isNew.has(n) && !input))
      throw problem(409, 'Add every question the chosen evidence links to.')
    await insertRows(q, 'master_entity', ['entity_type', 'code'], added.map((n) => [n.type, n.code]),
      ' ON DUPLICATE KEY UPDATE id=master_entity.id')
    const codes = [...new Set(rows.nodes.map((n) => n.code))]
    const ids = new Map()
    for (let i = 0; i < codes.length; i += 500) {
      const part = codes.slice(i, i + 500)
      for (const m of await q(
        'SELECT id,entity_type AS type,code FROM master_entity WHERE code IN (' + part.map(() => '?').join(',') + ')', part))
        ids.set(key(m), m.id)
    }
    for (const n of rows.nodes) n.dbId = ids.get(key(n))
    const v = c.version.id
    // Parents come before their children, as the same-version foreign key requires.
    await insertRows(q, 'version_definition',
      ['version_id', 'entity_id', 'parent_entity_id', 'active', 'applicable', 'display_order', 'definition'],
      added.map((n) => [v, n.dbId, n.parent?.dbId ?? null, n.active, n.categoryEnabled, n.order, JSON.stringify(n.body)]))
    await insertRows(q, 'definition_source', ['version_id', 'entity_id', 'binding_kind', 'data_point_id'],
      rows.sources.filter(([n]) => isNew.has(n)).map(([n, kind, p]) => [v, n.dbId, kind, p.dbId]))
    await insertRows(q, 'indicator_setting',
      ['version_id', 'indicator_id', 'pillar_id', 'classification_code', 'critical', 'assess_indicator',
        'include_in_pillar', 'include_in_overall', 'include_in_findings'],
      rows.settings.filter(([n]) => isNew.has(n)).map(([n, p, ...rest]) => [v, n.dbId, p.dbId, ...rest]))
    await insertRows(q, 'indicator_input',
      ['version_id', 'indicator_id', 'input_entity_id', 'active', 'source_selection', 'display_order', 'field_code'],
      rows.links.filter(([n]) => isNew.has(n)).map(([n, p, ...rest]) => [v, n.dbId, p.dbId, ...rest]))
    for (const id of questionIds) {
      const entry = rows.questions.get(id)
      if (entry.assessmentRule) await writeQuestionRule(q, v, entry.dbId, entry.assessmentRule)
    }
    // Every cycle that already uses the version gets the additions switched off.
    const users = await q(
      `SELECT a.AssessmentCycleID AS id,a.source_code AS code,c.code AS category,a.policy FROM cycle_framework b
      JOIN category c ON c.id=b.category_id JOIN assessment_cycle a ON a.AssessmentCycleID=b.cycle_id
      WHERE b.version_id=? ORDER BY a.AssessmentCycleID FOR UPDATE`,
      [v],
    )
    const policies = new Map()
    for (const u of users) {
      const policy = policies.get(u.id) || json(u.policy) || {}
      policies.set(u.id, policy)
      const rules = ((policy.questionnaire ??= {})[u.category] ??= {})
      for (const id of questionIds) rules[id] = { ...rules[id], excluded: true }
      for (const o of options) {
        const choices = ((rules[o.question] ??= {}).choices ??= [])
        const entry = choices.find((x) => samePath(x.path, o.path))
        if (!entry) choices.push({ path: o.path, disabled: [o.option] })
        else if (!entry.disabled.includes(o.option)) entry.disabled.push(o.option)
      }
    }
    for (const [id, policy] of policies)
      await q(
        "UPDATE assessment_cycle SET policy=JSON_SET(policy,'$.questionnaire',JSON_EXTRACT(?,'$')),lock_version=lock_version+1 WHERE AssessmentCycleID=?",
        [JSON.stringify(policy.questionnaire), id],
      )
    // The cycle stays valid with its additions switched off, checked as a cycle save would be.
    const amended = await readCatalog(q, c.version)
    const effective = await cycleQuestionRules(q, c.cycle.id, structuredClone(policies.get(c.cycle.id).questionnaire))
    validateCycleQuestions(amended, effective[c.version.category] || {}, true)
    const summary = [
      ...questionIds.map((id) => 'Question ' + id),
      ...options.map((o) => 'Option ' + o.option + ' of ' + o.question + (o.path.length ? ' › ' + o.path.join(' › ') : '')),
    ]
    const added_at = new Date().toISOString()
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
      VALUES ((SELECT id FROM app_user WHERE external_subject=?),'amendPublishedVersion','FRAMEWORK',?,?)`,
      [actor, String(c.version.framework_id), JSON.stringify({
        actor, action: 'amendPublishedVersion', created_at: added_at,
        detail: { version: c.version.version_no, cycle: c.cycle.code, draft: c.draft.name, added: summary },
      })],
    )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Added questions from a draft','CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [c.cycle.code, ('Version ' + c.version.version_no + ' · switched off in ' + policies.size + ' cycles · ' + summary.join(', ')).slice(0, 512), actor],
    )
    return { added: summary, cycles: policies.size }
  })
}
