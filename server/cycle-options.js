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
import { cycleVersion, frameworkDrafts } from './version-additions.js'
import { choiceFields, cycleQuestions } from '../src/data/cycle-questionnaire.js'
import { configuredEvidenceInputs, ruleError } from '../src/data/question-assessment.js'
import { label, sectionTitle } from '../src/framework.js'
import { displayCode } from '../src/data/definition-codes.js'

const problem = (status, message, extra) => Object.assign(Error(message), { status }, extra)
const purpose = 'Answer options can be added only to an in-progress cycle.'
const samePath = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const targetKey = (t) => t.question + '|' + JSON.stringify(t.path)
const list = (names) => names.join(', ')
const and = (names) => (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0] || '')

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

// The unit categories a request names: `categories`, or the single `category` of earlier
// requests. None means every category of the cycle.
export function requestedCategories(b) {
  const named = Array.isArray(b.categories) ? b.categories : b.category != null ? [b.category] : []
  if (named.length > 20 || named.some((c) => typeof c !== 'string' || !c) || new Set(named).size !== named.length)
    throw problem(400, 'Choose the unit categories to add the option for.')
  return named
}

// The questions every chosen version has as targets, with the options of all of them, so a
// code used in any of them counts as taken.
export function commonTargets(catalogs) {
  const lists = catalogs.map(optionTargets)
  return lists[0]
    .filter((t) => lists.every((l) => l.some((x) => targetKey(x) === targetKey(t))))
    .map((t) => {
      const options = new Map()
      for (const l of lists)
        for (const o of l.find((x) => targetKey(x) === targetKey(t)).options) if (!options.has(o.id)) options.set(o.id, o)
      return { ...t, options: [...options.values()] }
    })
}

// The cycle, the chosen categories with their names and versions, each distinct version once
// with its catalogue, and the working drafts of the versions' frameworks. `why` explains
// a refusal when the cycle is not in progress. Changing answer limits uses it too.
export async function cycleVersions(q, b, lock, why = purpose) {
  return load(q, b, lock, why)
}
async function load(q, b, lock, why = purpose) {
  const c = await cycleVersion(q, { ...b, category: null }, lock, why)
  const named = requestedCategories(b)
  const codes = named.length ? named : c.bindings.map((x) => x.category)
  const chosen = codes.map((code) => {
    const binding = c.bindings.find((x) => x.category === code)
    if (!binding) throw problem(400, 'Choose unit categories of this cycle.')
    return binding
  })
  // A category's name as the Frameworks and Cycles screens show it: its framework's label,
  // else the category's English label.
  const names = new Map(
    (await q(
      `SELECT c.code,COALESCE(
        (SELECT f.portal_label FROM framework f WHERE f.code=c.code),
        (SELECT x.portal_label FROM framework x WHERE x.category_id=c.id AND x.portal_label IS NOT NULL ORDER BY x.id LIMIT 1),
        (SELECT e.content FROM translation_key k JOIN translation_entry e ON e.key_id=k.id
          WHERE k.code=c.label_key AND e.locale_code='en' ORDER BY e.release_id DESC LIMIT 1),
        c.code) AS name
      FROM category c`,
    )).map((r) => [r.code, r.name]),
  )
  const nameOf = (code) => names.get(code) || code
  const versions = new Map()
  for (const x of [...chosen].sort((a, b) => a.id - b.id)) {
    if (versions.has(x.id)) continue
    const [row] = lock ? await q('SELECT lock_version FROM framework_version WHERE id=? FOR UPDATE', [x.id]) : [{}]
    versions.set(x.id, { ...x, revision: Number(row.lock_version), catalog: await readCatalog(q, x) })
  }
  const drafts = []
  for (const id of new Set(chosen.map((x) => x.framework_id))) drafts.push(...(await frameworkDrafts(q, id)))
  return { c, chosen, versions, drafts, nameOf }
}

export function cycleOptions(b) {
  return transaction(async (q) => {
    const { c, chosen, versions, drafts, nameOf } = await load(q, b, false)
    const catalogs = [...new Set(chosen.map((x) => x.id))].map((id) => versions.get(id).catalog)
    const targets = commonTargets(catalogs)
    return {
      cycleId: c.cycle.code,
      revision: c.cycle.revision,
      // Every unit category of the cycle, and those chosen, each with its version.
      categories: c.bindings.map((x) => x.category),
      names: Object.fromEntries(c.bindings.map((x) => [x.category, nameOf(x.category)])),
      chosen: chosen.map((x) => ({ category: x.category, version: x.version_no })),
      category: chosen[0].category,
      version: chosen[0].version_no,
      targets,
      // The pillars and sections with questions that can take an option, in framework order.
      sections: catalogs[0].sections
        .filter((s) => targets.some((t) => t.section === s.id))
        .map((s) => ({ id: s.id, name: sectionTitle(s) || s.id })),
      drafts: drafts.map((d) => d.name),
    }
  })
}

export function addCycleOption(b, actor) {
  const o = optionRequest(b)
  return transaction(async (q) => {
    const { c, chosen, versions, drafts, nameOf } = await load(q, b, true)
    if (b.revision !== c.cycle.revision)
      throw problem(409, 'The cycle was edited in another session. Refresh and try again.')
    const several = versions.size > 1
    let target
    for (const v of versions.values()) {
      const found = optionTargets(v.catalog).find((t) => t.question === o.question && samePath(t.path, o.path))
      if (!found)
        throw problem(400, 'Choose a question whose answers are options of its own' + (several ? ' in every chosen unit category.' : '.'))
      if (found.options.some((x) => x.id === o.option))
        throw problem(409, o.question + ' already has an answer option with the code ' + o.option +
          (several ? ' in version ' + v.version_no : '') + '. Choose another code.')
      target ??= found
    }

    // The cycles using the versions, with their questionnaires. This cycle keeps the option on
    // in each chosen category where it stays valid with it.
    const ids = [...versions.keys()]
    const users = await q(
      `SELECT a.AssessmentCycleID AS id,a.source_code AS code,a.name,c.code AS category,a.policy FROM cycle_framework b
      JOIN category c ON c.id=b.category_id JOIN assessment_cycle a ON a.AssessmentCycleID=b.cycle_id
      WHERE b.version_id IN (${ids.map(() => '?').join(',')}) ORDER BY a.AssessmentCycleID FOR UPDATE`,
      ids,
    )
    const own = (u) => u.id === c.cycle.id && chosen.some((x) => x.category === u.category)
    const mine = users.find((u) => u.id === c.cycle.id)
    const rules = await cycleQuestionRules(q, c.cycle.id, structuredClone(json(mine.policy)?.questionnaire || {}))
    const issue = (catalog, category) => {
      try {
        validateCycleQuestions(catalog, structuredClone(rules[category] || {}), true)
        return ''
      } catch (e) {
        if (!e.status || e.status >= 500) throw e
        return e.message
      }
    }
    const off = {}
    for (const x of chosen) {
      const { catalog } = versions.get(x.id)
      const already = issue(catalog, x.category)
      if (already)
        throw problem(409, 'Correct the cycle’s Questions and settings for ' + nameOf(x.category) + ' first: ' + already)
      off[x.category] = issue(withOption(catalog, o, true), x.category)
    }
    for (const d of drafts) {
      d.catalog = await readCatalog(q, d)
      d.plan = draftPlan(d.catalog, o)
    }

    const others = [...new Set(users.filter((u) => !own(u)).map((u) =>
      (u.id === c.cycle.id ? u.name + ' (' + nameOf(u.category) + ')' : u.name)))]
    const name = '“' + o.label + '” (' + o.option + ') in ' + target.code + (o.path.length ? ' › ' + target.field : '')
    const numbers = [...versions.values()].map((v) => v.version_no)
    const versionText = (several ? 'versions ' : 'version ') + and(numbers.map(String))
    const switchedOn = chosen.filter((x) => !off[x.category]).map((x) => nameOf(x.category))
    const draftText = (action) => list(drafts.filter((d) => d.plan.action === action).map((d) =>
      action === 'add' ? d.name : d.name + ', as ' + d.plan.reason))
    if (b.confirm !== true)
      throw problem(409, [
        (several ? 'Versions ' + and(numbers.map(String)) + ' are published.' : 'Version ' + numbers[0] + ' is published.') +
          ' The answer option ' + name + ' is added at the end of its answers' + (several ? ' in each' : '') + '; nothing already in ' +
          (several ? 'them' : 'the version') + ' changes.',
        switchedOn.length ? 'It is switched on in ' + c.cycle.name + ' for ' + and(switchedOn) + '.' : '',
        ...chosen.filter((x) => off[x.category]).map((x) =>
          'It is switched off in ' + c.cycle.name + ' for ' + nameOf(x.category) + ', because the cycle is not valid with it: ' +
          off[x.category] + ' Give it an outcome in Questions and settings, then switch it on.'),
        others.length ? 'It is switched off in the other cycles using ' + versionText + ': ' + list(others) + '.' : '',
        drafts.length ? '' : 'There is no working draft to copy it into.',
        draftText('add') && 'It is copied into these working drafts: ' + draftText('add') + '.',
        draftText('off') && 'It is copied switched off into ' + draftText('off') + '.',
        draftText('skip') && 'These drafts are skipped: ' + draftText('skip') + '.',
      ].filter(Boolean).join(' '), { confirmRequired: true })

    for (const v of versions.values()) {
      await insertOption(q, v.id, v.catalog, o, true)
      await q('UPDATE framework_version SET lock_version=? WHERE id=?', [v.revision + 1, v.id])
    }
    const policies = new Map()
    for (const u of users) {
      if (own(u) && !off[u.category]) continue
      const policy = policies.get(u.id) || json(u.policy) || {}
      policies.set(u.id, policy)
      const categoryRules = ((policy.questionnaire ??= {})[u.category] ??= {})
      const choices = ((categoryRules[o.question] ??= {}).choices ??= [])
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
    // The cycle is valid as saved in every chosen category, checked as a cycle save would be.
    const [saved] = await q('SELECT policy FROM assessment_cycle WHERE AssessmentCycleID=?', [c.cycle.id])
    const effective = await cycleQuestionRules(q, c.cycle.id, json(saved.policy)?.questionnaire || {})
    for (const x of chosen) validateCycleQuestions(await readCatalog(q, x), effective[x.category] || {}, true)

    for (const d of drafts) {
      if (d.plan.action === 'skip') continue
      await insertOption(q, d.id, d.catalog, o, d.plan.action === 'add')
      await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [d.id])
      await q('UPDATE framework SET portal_revision=portal_revision+1 WHERE id=?', [d.framework_id])
    }

    const report = {
      option: o.option,
      question: o.question,
      categories: chosen.map((x) => ({
        category: x.category, name: nameOf(x.category), version: x.version_no, on: !off[x.category], off: off[x.category],
      })),
      versions: numbers,
      cycles: others,
      drafts: drafts.map((d) => ({ name: d.name, action: d.plan.action, reason: d.plan.reason || '' })),
    }
    for (const frameworkId of new Set([...versions.values()].map((v) => v.framework_id)))
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
        VALUES ((SELECT id FROM app_user WHERE external_subject=?),'addCycleOption','FRAMEWORK',?,?)`,
        [actor, String(frameworkId), JSON.stringify({
          actor, action: 'addCycleOption', created_at: new Date().toISOString(),
          detail: { ...report, cycle: c.cycle.code, label: o.label, path: o.path },
        })],
      )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Added an answer option','CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        c.cycle.code,
        ((several ? 'Versions ' : 'Version ') + and(numbers.map(String)) + ' · ' + name + ' · ' +
          report.categories.map((x) => x.name + (x.on ? ' on' : ' off')).join(', ') +
          ' · drafts: ' + (report.drafts.map((d) => d.name + ' ' + d.action).join(', ') || 'none')).slice(0, 512),
        actor,
      ],
    )
    return report
  })
}
