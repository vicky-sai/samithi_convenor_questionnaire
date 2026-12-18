// A new answer option added on an in-progress cycle. It is appended to the published version
// the cycle uses, without a new version, and copied into every working draft of that
// framework so the next version keeps it. Existing options, answers and settings do not
// change. The option is switched on in the cycle and category it is added from, unless the
// cycle would then be invalid, for example because a fulfilment rule gives every answer an
// outcome; every other cycle using the version gets it switched off.
import { json, transaction } from './database.js'
import { catalogRows, readCatalog } from './catalog-store.js'
import { cycleQuestionRules } from './question-assessment-store.js'
import { validateCycleQuestions } from './cycle-questionnaire.js'
import { validId } from './definitions.js'
import { cycleVersion } from './version-additions.js'
import { choiceFields, cycleQuestions } from '../src/data/cycle-questionnaire.js'
import { configuredEvidenceInputs, ruleError } from '../src/data/question-assessment.js'
import { label, sectionTitle } from '../src/framework.js'
import { displayCode } from '../src/data/definition-codes.js'

const problem = (status, message, extra) => Object.assign(Error(message), { status }, extra)
const purpose = 'Answer options can be added only to an in-progress cycle.'
const samePath = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function fieldAt(question, path) {
  let field = question
  for (const id of path) field = field?.fields?.find((f) => f.id === id)
  return field
}

// The choice questions and parts of questions that can take a new option: active ones with
// options of their own, not a Sai Connect list. Each names its pillar or section.
export function optionTargets(catalog) {
  const sections = new Map(catalog.sections.map((s) => [s.id, s]))
  return cycleQuestions(catalog)
    .filter((q) => q.sourceMode !== 'backend')
    .flatMap((q) =>
      choiceFields(q)
        .filter(({ field }) => Array.isArray(field.options) && !field.optionsSource && field.sourceMode !== 'backend')
        .map(({ field, path }) => ({
          question: q.id,
          code: displayCode(q),
          label: label(q.label),
          section: q.section,
          sectionName: sectionTitle(sections.get(q.section)) || q.section,
          path,
          field: path.length ? label(field.label) : '',
          options: field.options.map((o) => ({ id: o.id, label: label(o.label), active: o.active !== false })),
        })),
    )
}

// The request's option, checked.
export function optionRequest(b) {
  const path = b.path ?? []
  if (typeof b.question !== 'string' || !b.question || !Array.isArray(path) || path.some((id) => typeof id !== 'string'))
    throw problem(400, 'Choose the question to add the option to.')
  if (!validId(b.option))
    throw problem(400, 'Enter an option code of letters, digits, dots, dashes or underscores, starting with a letter or digit.')
  const text = typeof b.label === 'string' ? b.label.trim() : ''
  if (!text || text.length > 500) throw problem(400, 'Enter the option’s English wording, up to 500 characters.')
  return { question: b.question, path, option: b.option, label: text }
}

const optionBody = (o, active) => ({ id: o.option, label: { en: o.label }, active, categoryEnabled: true })

// The catalogue with the option at the end of its list.
function withOption(catalog, o, active) {
  const copy = structuredClone(catalog)
  fieldAt(copy.questions.find((x) => x.id === o.question), o.path).options.push(optionBody(o, active))
  return copy
}

// The rules a new option would make invalid: those valid before and not after.
export function brokenRules(before, after) {
  return after.questions
    .filter((q) => q.indicator?.assessmentRule)
    .filter((q) => {
      const prior = before.questions.find((x) => x.id === q.id)
      const was = prior?.indicator?.assessmentRule
        ? ruleError(prior.indicator.assessmentRule, configuredEvidenceInputs(prior, prior.indicator, before))
        : 'none'
      return !was && ruleError(q.indicator.assessmentRule, configuredEvidenceInputs(q, q.indicator, after))
    })
    .map((q) => q.id)
}

// What happens to a working draft: the option is added, added switched off where a rule of
// the draft would otherwise be invalid, or the draft is skipped.
export function draftPlan(catalog, o) {
  const question = catalog.questions.find((x) => x.id === o.question)
  if (!question) return { action: 'skip', reason: 'it does not have ' + o.question }
  const field = fieldAt(question, o.path)
  if (!field || !['choice', 'multi'].includes(field.type))
    return { action: 'skip', reason: 'it does not have that part of ' + o.question }
  if (field.optionsSource || !Array.isArray(field.options))
    return { action: 'skip', reason: 'its answers to ' + o.question + ' come from a Sai Connect list' }
  if (field.options.some((x) => x.id === o.option))
    return { action: 'skip', reason: 'it already has an answer option with the code ' + o.option }
  const broken = brokenRules(catalog, withOption(catalog, o, true))
  return broken.length
    ? { action: 'off', reason: 'the fulfilment rule of ' + broken.join(', ') + ' needs an outcome for it' }
    : { action: 'add' }
}

// The option's row, under its question or part of a question, in one version.
async function insertOption(q, versionId, catalog, o, active) {
  const rows = catalogRows(withOption(catalog, o, active))
  let parent = rows.questions.get(o.question)
  for (const id of o.path) parent = rows.nodes.find((n) => n.parent === parent && n.type === 'FIELD' && n.body.id === id)
  const node = rows.nodes.find((n) => n.parent === parent && n.type === 'OPTION' && n.body.id === o.option)
  await q('INSERT INTO master_entity(entity_type,code) VALUES (?,?) ON DUPLICATE KEY UPDATE id=master_entity.id', ['OPTION', node.code])
  const id = async (n) => (await q('SELECT id FROM master_entity WHERE entity_type=? AND code=?', [n.type, n.code]))[0].id
  await q(
    `INSERT INTO version_definition(version_id,entity_id,parent_entity_id,active,applicable,display_order,definition)
    VALUES (?,?,?,?,?,?,?)`,
    [versionId, await id(node), await id(parent), node.active, node.categoryEnabled, node.order, JSON.stringify(node.body)],
  )
}

export function cycleOptions(b) {
  return transaction(async (q) => {
    const c = await cycleVersion(q, b, false, purpose)
    const catalog = await readCatalog(q, c.version)
    const targets = optionTargets(catalog)
    return {
      cycleId: c.cycle.code,
      revision: c.cycle.revision,
      category: c.version.category,
      categories: c.bindings.map((x) => x.category),
      version: c.version.version_no,
      targets,
      // The pillars and sections with questions that can take an option, in framework order.
      sections: catalog.sections
        .filter((s) => targets.some((t) => t.section === s.id))
        .map((s) => ({ id: s.id, name: sectionTitle(s) || s.id })),
      drafts: c.drafts.map((d) => d.name),
    }
  })
}

const list = (names) => names.join(', ')

export function addCycleOption(b, actor) {
  const o = optionRequest(b)
  return transaction(async (q) => {
    const c = await cycleVersion(q, b, true, purpose)
    if (b.revision !== c.cycle.revision)
      throw problem(409, 'The cycle was edited in another session. Refresh and try again.')
    const [locked] = await q('SELECT lock_version FROM framework_version WHERE id=? FOR UPDATE', [c.version.id])
    const published = await readCatalog(q, c.version)
    const target = optionTargets(published).find((t) => t.question === o.question && samePath(t.path, o.path))
    if (!target) throw problem(400, 'Choose a question whose answers are options of its own.')
    if (target.options.some((x) => x.id === o.option))
      throw problem(409, o.question + ' already has an answer option with the code ' + o.option + '. Choose another code.')

    // The cycles using the version, with their questionnaires; this one keeps the option on
    // in the chosen category when it stays valid with it.
    const users = await q(
      `SELECT a.AssessmentCycleID AS id,a.source_code AS code,a.name,c.code AS category,a.policy FROM cycle_framework b
      JOIN category c ON c.id=b.category_id JOIN assessment_cycle a ON a.AssessmentCycleID=b.cycle_id
      WHERE b.version_id=? ORDER BY a.AssessmentCycleID FOR UPDATE`,
      [c.version.id],
    )
    const amended = withOption(published, o, true)
    const own = users.find((u) => u.id === c.cycle.id && u.category === c.version.category)
    const questionnaire = json(own.policy)?.questionnaire || {}
    const rules = await cycleQuestionRules(q, c.cycle.id, structuredClone(questionnaire))
    const issue = (catalog) => {
      try {
        validateCycleQuestions(catalog, structuredClone(rules[c.version.category] || {}), true)
        return ''
      } catch (e) {
        if (!e.status || e.status >= 500) throw e
        return e.message
      }
    }
    const already = issue(published)
    if (already) throw problem(409, 'Correct the cycle’s Questions and settings first: ' + already)
    const off = issue(amended)
    const drafts = []
    for (const d of c.drafts) drafts.push({ ...d, catalog: await readCatalog(q, d), plan: null })
    for (const d of drafts) d.plan = draftPlan(d.catalog, o)

    const others = [...new Set(users.filter((u) => u !== own).map((u) => (u.id === c.cycle.id ? u.name + ' (' + u.category + ')' : u.name)))]
    const name = '“' + o.label + '” (' + o.option + ') in ' + target.code + (o.path.length ? ' › ' + target.field : '')
    const draftText = (action) => list(drafts.filter((d) => d.plan.action === action).map((d) =>
      action === 'add' ? d.name : d.name + ', as ' + d.plan.reason))
    if (b.confirm !== true)
      throw problem(409, [
        'Version ' + c.version.version_no + ' is published. The answer option ' + name + ' is added at the end of its answers; nothing already in the version changes.',
        off
          ? 'It is switched off in ' + own.name + ', because the cycle is not valid with it: ' + off + ' Give it an outcome in Questions and settings, then switch it on.'
          : 'It is switched on in ' + own.name + ' for this unit category.',
        others.length ? 'It is switched off in the other cycles using version ' + c.version.version_no + ': ' + list(others) + '.' : '',
        drafts.length ? '' : 'This framework has no working draft to copy it into.',
        draftText('add') && 'It is copied into these working drafts: ' + draftText('add') + '.',
        draftText('off') && 'It is copied switched off into ' + draftText('off') + '.',
        draftText('skip') && 'These drafts are skipped: ' + draftText('skip') + '.',
      ].filter(Boolean).join(' '), { confirmRequired: true })

    await insertOption(q, c.version.id, published, o, true)
    await q('UPDATE framework_version SET lock_version=? WHERE id=?', [Number(locked.lock_version) + 1, c.version.id])
    const policies = new Map()
    for (const u of users) {
      if (u === own && !off) continue
      const policy = policies.get(u.id) || json(u.policy) || {}
      policies.set(u.id, policy)
      const rules = ((policy.questionnaire ??= {})[u.category] ??= {})
      const choices = ((rules[o.question] ??= {}).choices ??= [])
      const entry = choices.find((x) => samePath(x.path, o.path))
      if (!entry) choices.push({ path: o.path, disabled: [o.option] })
      else if (!entry.disabled.includes(o.option)) entry.disabled.push(o.option)
    }
    for (const [id, policy] of policies)
      await q(
        "UPDATE assessment_cycle SET policy=JSON_SET(policy,'$.questionnaire',JSON_EXTRACT(?,'$')),lock_version=lock_version+1 WHERE AssessmentCycleID=?",
        [JSON.stringify(policy.questionnaire), id],
      )
    if (!policies.has(c.cycle.id))
      await q('UPDATE assessment_cycle SET lock_version=lock_version+1 WHERE AssessmentCycleID=?', [c.cycle.id])
    // The cycle is valid as saved, checked as a cycle save would be.
    const [saved] = await q('SELECT policy FROM assessment_cycle WHERE AssessmentCycleID=?', [c.cycle.id])
    const effective = await cycleQuestionRules(q, c.cycle.id, json(saved.policy)?.questionnaire || {})
    validateCycleQuestions(await readCatalog(q, c.version), effective[c.version.category] || {}, true)

    for (const d of drafts) {
      if (d.plan.action === 'skip') continue
      await insertOption(q, d.id, d.catalog, o, d.plan.action === 'add')
      await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [d.id])
      await q('UPDATE framework SET portal_revision=portal_revision+1 WHERE id=?', [c.version.framework_id])
    }

    const report = {
      option: o.option,
      question: o.question,
      version: c.version.version_no,
      on: !off,
      off,
      cycles: others,
      drafts: drafts.map((d) => ({ name: d.name, action: d.plan.action, reason: d.plan.reason || '' })),
    }
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
      VALUES ((SELECT id FROM app_user WHERE external_subject=?),'addCycleOption','FRAMEWORK',?,?)`,
      [actor, String(c.version.framework_id), JSON.stringify({
        actor, action: 'addCycleOption', created_at: new Date().toISOString(),
        detail: { ...report, cycle: c.cycle.code, label: o.label, path: o.path },
      })],
    )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Added an answer option','CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        c.cycle.code,
        ('Version ' + c.version.version_no + ' · ' + name + ' · ' + (off ? 'switched off' : 'switched on') +
          ' · drafts: ' + (report.drafts.map((d) => d.name + ' ' + d.action).join(', ') || 'none')).slice(0, 512),
        actor,
      ],
    )
    return report
  })
}
