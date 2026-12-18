// Translation fixes for an in-progress cycle. A phrase is corrected in a working draft of
// the framework (translated, reviewed and approved there), then copied into the published
// version the cycle uses, without a new version. Only the regional wording of a phrase
// whose English is the same in both changes; the version is otherwise untouched. Every
// cycle using the version shows the new wording. For each corrected question, answers in
// this cycle can stay, be cleared where the questionnaire is not submitted, or also be
// cleared in submitted questionnaires, which are reopened.
import { json, transaction } from './database.js'
import { entityCode, languagePacks } from './catalog-store.js'
import { cycleQuestionRules } from './question-assessment-store.js'
import { applyCycleQuestions, object } from './cycle-questionnaire.js'
import { cycleOpenSql } from './cycle-window.js'
import { readForms, saveForm } from './form-store.js'
import { context } from './version-additions.js'
import { questionLanguages, translationGroups, wordingFields } from './question-languages.js'
import { applyCardEdit, bindSources, label } from '../src/framework.js'
import { displayCode } from '../src/data/definition-codes.js'

const problem = (status, message) => Object.assign(Error(message), { status })
const purpose = 'Translation fixes can be applied only to an in-progress cycle.'
export const answerEffects = ['none', 'clear', 'reopen']
const status = (item, key, locale) =>
  item.reviewByPhrase?.[key]?.[locale] || item.translationStatus?.[locale] || 'draft'
// The wording respondents see in a language: the phrase's own, else the shared wording of the
// version's translation release, as the questionnaire shows it.
function shown(field, locale, dictionary) {
  const own = field.node[field.prop]?.[locale]
  if (typeof own === 'string' && own.trim()) return own
  return dictionary && Object.hasOwn(dictionary, field.english) ? dictionary[field.english] : ''
}
export const fixId = (p) => JSON.stringify([p.group, p.itemId, p.key, p.locale])
const answered = (value) => value !== undefined && value !== null && value !== ''

// The approved draft wording that differs from the version's, phrase by phrase.
export function translationDifferences(published, draft, versionPacks, draftPacks) {
  const list = []
  for (const group of translationGroups) {
    const drafts = new Map((draft[group] || []).map((x) => [x.id, x]))
    for (const item of published[group] || []) {
      const source = drafts.get(item.id)
      if (!source) continue
      const sourceFields = new Map(wordingFields(source).map((f) => [f.key, f]))
      for (const field of wordingFields(item)) {
        const other = sourceFields.get(field.key)
        if (!field.active || !other || other.english !== field.english) continue
        for (const { id: locale } of questionLanguages) {
          if (status(source, field.key, locale) !== 'approved') continue
          const to = shown(other, locale, draftPacks[locale]).trim()
          const from = shown(field, locale, versionPacks[locale])
          if (!to || to === from) continue
          list.push({
            group,
            itemId: item.id,
            code: displayCode(item),
            item: label(item.label) || item.id,
            key: field.key,
            context: field.context,
            english: field.english,
            locale,
            from,
            to,
          })
        }
      }
    }
  }
  return list
}

// The stored entity a phrase belongs to, and where in its definition the phrase is. Fields
// and options are entities of their own; summaries are kept in their owner's definition.
export function phraseLocation(group, item, key) {
  const steps = JSON.parse(key)
  const prop = steps.pop()
  let type =
    group === 'sections'
      ? item.kind === 'pillar' ? 'PILLAR' : 'SECTION'
      : { questions: 'QUESTION', indicators: 'INDICATOR', dataPoints: 'DATA_POINT' }[group]
  const children = []
  let path = []
  for (let i = 0; i < steps.length; i += 2) {
    const [list, id] = [steps[i], steps[i + 1]]
    if (list === 'summaries') path.push(list, id)
    else {
      type = list === 'fields' ? 'FIELD' : 'OPTION'
      children.push([list === 'fields' ? 'field' : 'option', id])
      path = []
    }
  }
  return { type, code: entityCode(item.id, children), path, prop }
}

// The summary (or other listed part) of a definition at a path of list names and ids.
function nodeAt(body, path) {
  let node = body
  for (let i = 0; i < path.length; i += 2) {
    const list = node?.[path[i]]
    const id = path[i + 1]
    node = Array.isArray(list)
      ? (list.find((x) => x?.id === id) ?? (typeof id === 'number' ? list[id] : undefined))
      : undefined
  }
  return node
}

// The definition with one phrase's wording in one language replaced, or null when the
// phrase is not there with that English. A phrase stored as a translation reference gets
// the reference's wording as its own first.
export function withWording(body, { path, prop, english, locale, text }, referenced) {
  const node = nodeAt(body, path)
  const value = node?.[prop]
  const wording =
    typeof value === 'string' ? { en: value }
      : value?.translationKey ? referenced
        : object(value) ? { ...value }
          : null
  if (!node || wording?.en !== english) return null
  node[prop] = { ...wording, [locale]: text }
  return body
}

async function referenceWording(q, release, key) {
  const rows = await q(
    `SELECT t.locale_code,t.content FROM translation_entry t JOIN translation_key k ON k.id=t.key_id
    WHERE t.release_id=? AND k.code=?`,
    [release, key],
  )
  return rows.length ? Object.fromEntries(rows.map((r) => [r.locale_code, r.content])) : null
}

// The categories of the cycle that use the chosen version: both may share one version.
const sharing = (c) => c.bindings.filter((x) => x.id === c.version.id).map((x) => x.category)

async function answerCounts(q, c, questions) {
  const counts = {}
  if (!questions.size) return counts
  const categories = sharing(c)
  for (const f of await readForms(q, { cycleId: c.cycle.code })) {
    if (!categories.includes(f.unit?.category)) continue
    for (const id of questions)
      if (answered(f.answers?.[id])) {
        const n = (counts[id] ??= { unsubmitted: 0, submitted: 0 })
        if (f.has_submitted) n.submitted++
        else n.unsubmitted++
      }
  }
  return counts
}

async function otherCycles(q, c) {
  return (
    await q(
      `SELECT DISTINCT a.AssessmentCycleID AS id,a.name FROM cycle_framework b
      JOIN assessment_cycle a ON a.AssessmentCycleID=b.cycle_id
      WHERE b.version_id=? AND a.AssessmentCycleID<>? ORDER BY a.AssessmentCycleID`,
      [c.version.id, c.cycle.id],
    )
  ).map((r) => r.name)
}

async function writable(q, c) {
  const [row] = await q(`SELECT (${cycleOpenSql}) AS writable FROM assessment_cycle WHERE AssessmentCycleID=?`, [c.cycle.id])
  return Boolean(row?.writable)
}

async function differences(q, c) {
  return translationDifferences(
    c.published,
    c.source,
    await languagePacks(q, null, c.version.translation_release_id),
    await languagePacks(q, null, c.draft.translation_release_id),
  )
}

export function translationFixes(b) {
  return transaction(async (q) => {
    const c = await context(q, b, false, purpose)
    const fixes = await differences(q, c)
    const questions = new Set(fixes.filter((p) => p.group === 'questions').map((p) => p.itemId))
    return {
      cycleId: c.cycle.code,
      revision: c.cycle.revision,
      category: c.version.category,
      categories: c.bindings.map((x) => x.category),
      version: c.version.version_no,
      draftId: c.draft.id,
      drafts: c.drafts.map(({ id, name }) => ({ id, name })),
      fixes,
      answers: await answerCounts(q, c, questions),
      others: await otherCycles(q, c),
      writable: await writable(q, c),
    }
  })
}

export function applyTranslationFixes(b, actor, hooks) {
  const chosen = Array.isArray(b.fixes) ? b.fixes : null
  if (!chosen?.length || chosen.length > 10000) throw problem(400, 'Choose the translation fixes to apply.')
  const effects = b.effects ?? {}
  if (!object(effects) || Object.values(effects).some((e) => !answerEffects.includes(e)))
    throw problem(400, 'Choose what happens to the answers of each question.')
  return transaction(async (q) => {
    const c = await context(q, b, true, purpose)
    if (b.revision !== c.cycle.revision)
      throw problem(409, 'The cycle was edited in another session. Refresh and try again.')
    await q('SELECT id FROM framework_version WHERE id=? FOR UPDATE', [c.version.id])
    const offered = new Map((await differences(q, c)).map((p) => [fixId(p), p]))
    const picked = new Map()
    for (const p of chosen) {
      const fix = object(p) && offered.get(fixId(p))
      if (!fix) throw problem(409, 'A chosen fix is no longer offered. Reload the list and try again.')
      if (picked.has(fixId(fix))) throw problem(400, 'Choose each fix once.')
      picked.set(fixId(fix), fix)
    }
    const fixes = [...picked.values()]
    const questions = new Set(fixes.filter((p) => p.group === 'questions').map((p) => p.itemId))
    if (Object.keys(effects).some((id) => !questions.has(id)))
      throw problem(400, 'Choose what happens to the answers of a question being corrected.')
    const clearing = [...questions].filter((id) => (effects[id] ?? 'none') !== 'none')
    if (clearing.length) {
      hooks.authorise(['reopen'])
      if (!(await writable(q, c)))
        throw problem(409, 'Answers can be cleared only while the cycle takes answers. Extend the close date, or apply the fixes and keep the answers.')
    }

    // The version's wording, entity by entity.
    const entities = new Map()
    for (const fix of fixes) {
      const item = c.published[fix.group].find((x) => x.id === fix.itemId)
      const at = phraseLocation(fix.group, item, fix.key)
      const key = at.type + ':' + at.code
      if (!entities.has(key)) entities.set(key, { type: at.type, code: at.code, edits: [] })
      entities.get(key).edits.push({ ...at, english: fix.english, locale: fix.locale, text: fix.to })
    }
    for (const { type, code, edits } of entities.values()) {
      const [row] = await q(
        `SELECT d.entity_id AS id,d.definition FROM version_definition d JOIN master_entity m ON m.id=d.entity_id
        WHERE d.version_id=? AND m.entity_type=? AND m.code=?`,
        [c.version.id, type, code],
      )
      let body = row && json(row.definition)
      for (const edit of edits) {
        const ref = body && nodeAt(body, edit.path)?.[edit.prop]?.translationKey
        const referenced = ref ? await referenceWording(q, c.version.translation_release_id, ref) : null
        body = body && withWording(body, edit, referenced)
      }
      if (!body) throw problem(409, 'The version changed in another session. Reload the list and try again.')
      await q('UPDATE version_definition SET definition=? WHERE version_id=? AND entity_id=?', [JSON.stringify(body), c.version.id, row.id])
    }
    await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [c.version.id])

    // Answers to the corrected questions, in this cycle only.
    let cleared = 0,
      reopened = 0
    if (clearing.length) {
      const [cycle] = await q('SELECT policy FROM assessment_cycle WHERE AssessmentCycleID=?', [c.cycle.id])
      const rules = await cycleQuestionRules(q, c.cycle.id, json(cycle.policy)?.questionnaire || {})
      const categories = sharing(c)
      for (const f of await readForms(q, { cycleId: c.cycle.code })) {
        if (!categories.includes(f.unit?.category)) continue
        const targets = clearing.filter((id) => answered(f.answers?.[id]) && (!f.has_submitted || effects[id] === 'reopen'))
        if (!targets.length) continue
        const catalog = bindSources(applyCycleQuestions(structuredClone(c.published), rules[f.unit.category]), f.source)
        const items = targets.map((id) => catalog.questions.find((x) => x.id === id)).filter(Boolean)
        if (!items.length) continue
        if (f.has_submitted) {
          hooks.reopen(f, 'Translation corrected: ' + items.map(displayCode).join(', '))
          reopened++
        }
        // The reopened revision keeps the submitted answers; the new one has them cleared.
        f.answers = structuredClone(f.answers)
        f.edits = structuredClone(f.edits || {})
        for (const item of items) applyCardEdit(f, catalog, item, { action: 'clear' })
        cleared += items.length
        if (!(await saveForm(q, f, f.revision, false, f.unitId)))
          throw problem(409, 'A questionnaire was saved in another session. Reload the list and try again.')
      }
    }

    const others = await otherCycles(q, c)
    const summary = fixes.map((p) => p.code + ' · ' + p.locale + ' · ' + p.english)
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
      VALUES ((SELECT id FROM app_user WHERE external_subject=?),'applyTranslationFixes','FRAMEWORK',?,?)`,
      [actor, String(c.version.framework_id), JSON.stringify({
        actor, action: 'applyTranslationFixes', created_at: new Date().toISOString(),
        detail: { version: c.version.version_no, cycle: c.cycle.code, draft: c.draft.name, fixes: summary, cleared, reopened, cycles: others },
      })],
    )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Applied translation fixes from a draft','CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        c.cycle.code,
        (`Version ${c.version.version_no} · ${fixes.length} phrases corrected · ${cleared} answers cleared · ${reopened} submissions reopened · ` +
          summary.join(', ')).slice(0, 512),
        actor,
      ],
    )
    return { fixed: fixes.length, version: c.version.version_no, cleared, reopened, cycles: others }
  })
}
