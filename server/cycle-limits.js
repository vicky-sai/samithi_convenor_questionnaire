// Answer limits changed on an in-progress cycle: the range a number or date accepts, the
// earlier answers that set its maximum, and how many options a multi-select answer takes.
// They change in the published version the cycle uses for each chosen unit category,
// without a new version, and are copied into the framework's working drafts so the next
// version keeps them. The rest of the question stays as published. Every cycle using the
// version works with the new limits. In those that take answers, an answer the new limits
// no longer accept is cleared, and a submitted questionnaire with one is reopened.
import { isDeepStrictEqual } from 'node:util'
import { json, transaction } from './database.js'
import { entityCode, readCatalog } from './catalog-store.js'
import { cycleQuestionRules } from './question-assessment-store.js'
import { applyCycleQuestions, object, validateCycleQuestions } from './cycle-questionnaire.js'
import { validateCatalog } from './definitions.js'
import { cycleOpenSql } from './cycle-window.js'
import { readForms, saveForm } from './form-store.js'
import { cycleVersions, fieldAt } from './cycle-options.js'
import { cycleQuestions } from '../src/data/cycle-questionnaire.js'
import { earlierLimitError, earlierLimits, limitName } from '../src/data/answer-limits.js'
import { limitKeys, limitSettingKeys, limitSettingName, limitSettings } from '../src/data/limit-settings.js'
import {
  applyCardEdit,
  assessmentSummary,
  bindSources,
  issue,
  label,
  limitReference,
  options,
  sectionTitle,
  validDate,
  visible,
} from '../src/framework.js'
import { displayCode } from '../src/data/definition-codes.js'

const problem = (status, message, extra) => Object.assign(Error(message), { status }, extra)
const purpose = 'Answer limits can be changed only on an in-progress cycle.'
const plain = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)))
const same = (a, b) => isDeepStrictEqual(plain(a), plain(b))
const samePath = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const targetKey = (t) => t.question + '|' + JSON.stringify(t.path)
const list = (names) => names.join(', ')
const and = (names) => (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0] || '')
const enabled = (item) => item.active !== false && item.categoryEnabled !== false
const numeric = (item) => ['number', 'decimal'].includes(item?.type)
const fits = (type, item) => (type === 'date' ? item?.type === 'date' : numeric(item))
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)
// "3 started and 1 submitted questionnaires have", "1 started questionnaire has".
const holders = (started, submitted) =>
  [started && started + ' started', submitted && submitted + ' submitted'].filter(Boolean).join(' and ') +
  (started + submitted === 1 ? ' questionnaire has' : ' questionnaires have')

// A part of a question with the questions before it and the answers beside it: the earlier
// questions for a question, the other fields of its group for a field.
function scope(catalog, question, path) {
  const index = catalog.questions.findIndex((x) => x.id === question)
  if (index < 0) return null
  const q = catalog.questions[index]
  const earlier = catalog.questions.slice(0, index)
  if (!path.length) return { q, item: q, earlier, siblings: earlier, nested: false }
  const parent = fieldAt(q, path.slice(0, -1))
  const item = fieldAt(q, path)
  if (!parent || !item) return null
  return { q, item, earlier, siblings: (parent.fields || []).filter((f) => f.id !== item.id), nested: true }
}

// The part's name in messages, such as "PR-03 · gents-youth · actual".
const ownerName = (s, path) => [displayCode(s.q), ...path].join(' · ')

// A readable name for an answer that sets a maximum.
function choiceName(catalog, s, id) {
  const ref = limitReference(id)
  if (!ref) return String(id)
  if (!ref.question) {
    const f = s.siblings.find((x) => x.id === ref.id)
    if (!f) return id
    return s.nested ? (label(f.label) || f.id) + ' · ' + f.id : displayCode(f) + ' · ' + label(f.label)
  }
  const q = catalog.questions.find((x) => x.id === ref.question)
  if (q && ref.part === '#answer') return displayCode(q) + ' · ' + label(q.label)
  return limitName(id, s.siblings, catalog.questions, (value) => label(value))
}

// The questions and parts of questions with answer limits: active numbers, decimals, dates
// and multi-select answers, each with its pillar or section.
export function limitTargets(catalog) {
  const sections = new Map(catalog.sections.map((s) => [s.id, s]))
  const targets = []
  for (const q of cycleQuestions(catalog)) {
    const walk = (item, path, names) => {
      if (!enabled(item) || item.sourceMode === 'backend') return
      if (limitKeys(item.type).length)
        targets.push({
          question: q.id,
          code: displayCode(q),
          label: label(q.label),
          section: q.section,
          sectionName: sectionTitle(sections.get(q.section)) || q.section,
          path,
          field: names.join(' › '),
          type: item.type,
        })
      for (const f of item.fields || []) walk(f, [...path, f.id], [...names, label(f.label) || f.id])
    }
    walk(q, [], [])
  }
  return targets
}

// The answers that can set the maximum of a number, decimal or date, as the question editor
// offers them: earlier questions and the parts of earlier single-record groups and, for a
// field of a group, the other fields of its group.
export function limitChoices(catalog, question, path) {
  const s = scope(catalog, question, path)
  if (!s || !['number', 'decimal', 'date'].includes(s.item.type)) return []
  const type = s.item.type
  const choices = new Map()
  for (const f of s.siblings)
    if (enabled(f) && f.sourceMode !== 'backend' && fits(type, f)) choices.set(f.id, choiceName(catalog, s, f.id))
  for (const c of earlierLimits(type, s.earlier.filter(enabled), s.nested))
    if ((s.nested || c.field || c.total) && !choices.has(c.id)) choices.set(c.id, choiceName(catalog, s, c.id))
  return [...choices].map(([id, name]) => ({ id, name }))
}

const limitIds = (settings) => [settings.maxField, ...(settings.maxFields || [])].filter(Boolean)

// The request's question, part and limits, checked for shape.
export function limitRequest(b, settings = true) {
  const path = b.path ?? []
  if (typeof b.question !== 'string' || !b.question || !Array.isArray(path) || path.length > 8 ||
    path.some((id) => typeof id !== 'string' || !id))
    throw problem(400, 'Choose the question whose answer limits change.')
  if (!settings) return { question: b.question, path }
  if (!object(b.settings) || !Object.keys(b.settings).length ||
    Object.keys(b.settings).some((key) => !limitSettingKeys.includes(key)))
    throw problem(400, 'Choose the answer limits to change.')
  return { question: b.question, path, settings: b.settings }
}

// The limits after the request: a requested limit replaces the current one, and a blank one
// removes it. Limits not in the request stay.
export function nextLimits(type, before, requested) {
  const keys = limitKeys(type)
  const unknown = Object.keys(requested).find((key) => !keys.includes(key))
  if (unknown) throw problem(400, 'This answer does not take the limit “' + limitSettingName(unknown, type) + '”.')
  const next = { ...before }
  for (const [key, value] of Object.entries(requested))
    if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) delete next[key]
    else next[key] = structuredClone(value)
  return limitSettings({ type, ...next })
}

// Why the limits cannot apply to the part of the question, or '' when they can. These are
// the checks saving a draft makes, with publishing's check of the minimum selections.
export function limitSettingsError(catalog, question, path, settings) {
  const s = scope(catalog, question, path)
  if (!s) return 'The question is not in this version.'
  const { item } = s
  const owner = ownerName(s, path)
  const { min, max, minDate, maxDate, maxField, maxFields } = settings
  const finite = (value) => typeof value === 'number' && Number.isFinite(value)
  if (item.type === 'multi') {
    if (min != null && (!Number.isSafeInteger(min) || min < 0))
      return 'Minimum selections must be a whole number of zero or more.'
    if (max != null && (!Number.isSafeInteger(max) || max < 1))
      return 'Maximum selections must be a positive whole number.'
    if (min != null && max != null && max < min)
      return 'Maximum selections cannot be fewer than minimum selections for ' + owner + '.'
    if (!item.optionsSource && min > 1 && min > options(item).filter((o) => !o.exclusive).length)
      return 'Add more active choices or lower the minimum selections for ' + owner + '.'
    return ''
  }
  if (numeric(item)) {
    if ((min != null && !finite(min)) || (max != null && !finite(max)))
      return 'Enter numbers for the minimum and maximum values of ' + owner + '.'
    if (min != null && max != null && max < min)
      return 'The maximum value cannot be less than the minimum value for ' + owner + '.'
  }
  if (item.type === 'date' &&
    ([minDate, maxDate].some((value) => value != null && !validDate(value)) || (minDate && maxDate && minDate > maxDate)))
    return 'Check the earliest and latest dates for ' + owner + '.'
  if (maxField != null && (typeof maxField !== 'string' || !maxField))
    return 'Choose a compatible limiting response for ' + owner + '.'
  if (maxFields != null && (!Array.isArray(maxFields) || maxFields.length > 100 ||
    maxFields.some((id) => typeof id !== 'string' || !id) || new Set(maxFields).size !== maxFields.length))
    return 'Choose valid limiting responses for ' + owner + '.'
  for (const id of limitIds(settings)) {
    if (limitReference(id)?.question) {
      const error = earlierLimitError(item, id, s.earlier, owner)
      if (error) return error
      continue
    }
    const ref = s.siblings.find((f) => f.id === id)
    if (!ref || !fits(item.type, ref)) return 'Choose a compatible limiting response for ' + owner + '.'
  }
  return ''
}

// The catalogue with the part's limits replaced.
export function withLimits(catalog, question, path, settings) {
  const copy = structuredClone(catalog)
  const item = fieldAt(copy.questions.find((x) => x.id === question), path)
  for (const key of limitKeys(item.type))
    if (settings[key] === undefined) delete item[key]
    else item[key] = structuredClone(settings[key])
  return copy
}

// The limits that differ, with their new values; undefined removes one.
export function changedLimits(type, before, next) {
  return Object.fromEntries(limitKeys(type).filter((key) => !same(before[key], next[key])).map((key) => [key, next[key]]))
}

// The whole version checked as saving a draft checks it. A version that did not pass before
// the change is not held against it: the change itself is checked on its own.
function catalogError(before, after) {
  try {
    validateCatalog(structuredClone(before), before)
  } catch (e) {
    if (e.status === 400) return ''
    throw e
  }
  try {
    validateCatalog(structuredClone(after), before)
  } catch (e) {
    if (e.status === 400) return e.message
    throw e
  }
  return ''
}

// Whether the new limits refuse a form's answer that the old ones accepted, checked as
// saving an answer checks it and as completing the form does. `before` and `after` are the
// form's questionnaire with the old and the new limits.
export function brokenAnswer(before, after, id, form) {
  const was = before.questions.find((x) => x.id === id)
  const now = after.questions.find((x) => x.id === id)
  const value = form.answers?.[id]
  if (!was || !now || value === undefined || value === null) return false
  if (!visible(after, form.answers, form.source).some((x) => x.id === id)) return false
  const context = (catalog) => ({ answers: form.answers, questions: catalog.questions })
  return [false, true].some((complete) =>
    !issue(was, value, form.source, form.answers, complete, context(before)) &&
    Boolean(issue(now, value, form.source, form.answers, complete, context(after))))
}

// What happens to a working draft. A changed limit is copied where the draft still has the
// published value; a draft that already has the new value needs nothing, and one that has a
// value of its own keeps it. A draft without the part, or where the limits would not be
// valid, is skipped.
export function draftLimitPlan(catalog, question, path, type, before, next) {
  const s = scope(catalog, question, path)
  const code = s ? displayCode(s.q) : question
  if (!s) return { action: 'skip', reason: path.length ? 'it does not have that part of ' + code : 'it does not have ' + code }
  if (s.item.type !== type) return { action: 'skip', reason: 'its ' + ownerName(s, path) + ' takes another type of answer' }
  const current = limitSettings(s.item)
  const set = {}
  const kept = []
  for (const [key, value] of Object.entries(changedLimits(type, before, next))) {
    if (same(current[key], value)) continue
    if (same(current[key], before[key])) set[key] = value
    else kept.push(limitSettingName(key, type))
  }
  const keeps = kept.length ? 'it keeps its own ' + and(kept) : ''
  if (!Object.keys(set).length)
    return kept.length ? { action: 'skip', reason: keeps } : { action: 'same', reason: 'it already has these limits' }
  const result = { ...current }
  for (const [key, value] of Object.entries(set))
    if (value === undefined) delete result[key]
    else result[key] = value
  const error = limitSettingsError(catalog, question, path, result) ||
    catalogError(catalog, withLimits(catalog, question, path, result))
  if (error) return { action: 'skip', reason: error }
  return { action: 'copy', set, ...(keeps && { reason: keeps }) }
}

// The part's limits in one stored version, changed in place: only the limit properties of
// its definition are written.
async function writeLimits(q, versionId, question, path, values) {
  let body = 'd.definition'
  const params = []
  for (const [key, value] of Object.entries(values)) {
    // Keys come only from the fixed list of limit properties.
    if (!limitSettingKeys.includes(key)) throw problem(400, 'Choose the answer limits to change.')
    if (value === undefined) body = `JSON_REMOVE(${body},'$.${key}')`
    else {
      body = `JSON_SET(${body},'$.${key}',JSON_EXTRACT(?,'$'))`
      params.push(JSON.stringify(value))
    }
  }
  const result = await q(
    `UPDATE version_definition d JOIN master_entity m ON m.id=d.entity_id SET d.definition=${body}
    WHERE d.version_id=? AND m.entity_type=? AND m.code=?`,
    [...params, versionId, path.length ? 'FIELD' : 'QUESTION', entityCode(question, path.map((id) => ['field', id]))],
  )
  if (result.affectedRows !== 1) throw problem(409, 'The version changed in another session. Reload and try again.')
}

// A value as the confirmation shows it.
function shown(key, value, name) {
  if (value === undefined || value === null || (Array.isArray(value) && !value.length)) return 'none'
  if (key === 'maxField') return name(value)
  if (key === 'maxFields') return value.map(name).join(', ')
  return String(value)
}

// The question's part, its type and its current and new limits in each chosen version. The
// part must be one with limits in every version, with the same type of answer.
function versionParts(versions, chosen, r, several) {
  const parts = []
  for (const v of [...new Set(chosen.map((x) => x.id))].map((id) => versions.get(id))) {
    const target = limitTargets(v.catalog).find((t) => t.question === r.question && samePath(t.path, r.path))
    if (!target)
      throw problem(400, 'Choose a question with answer limits' + (several ? ' in every chosen unit category.' : '.'))
    if (parts.length && parts[0].type !== target.type)
      throw problem(400, 'The question takes a different type of answer in the chosen unit categories. Change its limits for one category at a time.')
    const s = scope(v.catalog, r.question, r.path)
    parts.push({ v, s, target, type: target.type, before: limitSettings(s.item) })
  }
  return parts
}

export function cycleLimits(b) {
  return transaction(async (q) => {
    const { c, chosen, versions, drafts, nameOf } = await cycleVersions(q, b, false, purpose)
    const catalogs = [...new Set(chosen.map((x) => x.id))].map((id) => versions.get(id).catalog)
    const lists = catalogs.map(limitTargets)
    const targets = lists[0].filter((t) =>
      lists.every((l) => l.some((x) => targetKey(x) === targetKey(t) && x.type === t.type)))
    let detail = null
    if (b.question != null) {
      const r = limitRequest(b, false)
      const parts = versionParts(versions, chosen, r, versions.size > 1)
      const choiceLists = parts.map((p) => limitChoices(p.v.catalog, r.question, r.path))
      const names = {}
      for (const p of parts)
        for (const id of limitIds(p.before)) names[id] ??= choiceName(p.v.catalog, p.s, id)
      detail = {
        question: r.question,
        path: r.path,
        type: parts[0].type,
        settings: parts[0].before,
        // Only answers every chosen version offers.
        choices: choiceLists[0].filter((choice) => choiceLists.every((l) => l.some((x) => x.id === choice.id))),
        names,
        versions: parts.map((p) => ({
          version: p.v.version_no,
          categories: chosen.filter((x) => x.id === p.v.id).map((x) => nameOf(x.category)),
          settings: p.before,
        })),
      }
    }
    return {
      cycleId: c.cycle.code,
      revision: c.cycle.revision,
      categories: c.bindings.map((x) => x.category),
      names: Object.fromEntries(c.bindings.map((x) => [x.category, nameOf(x.category)])),
      chosen: chosen.map((x) => ({ category: x.category, version: x.version_no })),
      // Categories not chosen whose version is a chosen one: its limits change for them too.
      shared: c.bindings.filter((x) => !chosen.some((y) => y.category === x.category) && versions.has(x.id))
        .map((x) => x.category),
      targets,
      sections: catalogs[0].sections
        .filter((s) => targets.some((t) => t.section === s.id))
        .map((s) => ({ id: s.id, name: sectionTitle(s) || s.id })),
      drafts: drafts.map((d) => d.name),
      detail,
    }
  })
}

export function changeCycleLimits(b, actor, hooks) {
  const r = limitRequest(b)
  // The first, unconfirmed request only reports, so it takes no locks and does not hold up
  // convenors saving answers while it reads them.
  const lock = b.confirm === true
  return transaction(async (q) => {
    const { c, chosen, versions, drafts, nameOf } = await cycleVersions(q, b, lock, purpose)
    if (b.revision !== c.cycle.revision)
      throw problem(409, 'The cycle was edited in another session. Refresh and try again.')
    const several = versions.size > 1
    const parts = versionParts(versions, chosen, r, several)
    const type = parts[0].type
    const changes = []
    for (const p of parts) {
      const next = nextLimits(type, p.before, r.settings)
      const error = limitSettingsError(p.v.catalog, r.question, r.path, next)
      if (error) throw problem(400, (several ? 'Version ' + p.v.version_no + ': ' : '') + error)
      if (same(p.before, next)) continue
      const after = withLimits(p.v.catalog, r.question, r.path, next)
      const whole = catalogError(p.v.catalog, after)
      if (whole) throw problem(400, (several ? 'Version ' + p.v.version_no + ': ' : '') + whole)
      changes.push({ ...p, next, after })
    }
    if (!changes.length) throw problem(400, 'These are the current limits. Change a limit first.')
    const changed = new Map(changes.map((x) => [x.v.id, x]))
    const ids = [...changed.keys()]
    const marks = ids.map(() => '?').join(',')
    const first = changes[0]
    const code = displayCode(first.s.q)
    const partName = code + (first.target.field ? ' › ' + first.target.field : '')
    const name = (id) => choiceName(first.after, scope(first.after, r.question, r.path), id)
    const changeText = Object.keys(changedLimits(type, first.before, first.next)).map((key) =>
      limitSettingName(key, type) + ' from ' + shown(key, first.before[key], name) + ' to ' + shown(key, first.next[key], name))
    const numbers = changes.map((x) => x.v.version_no)
    const versionText = (changes.length > 1 ? 'versions ' : 'version ') + and(numbers.map(String))

    // The cycles using the changed versions, and the categories that use them there.
    const bindings = await q(
      `SELECT b.cycle_id AS cycleId,g.code AS category,b.version_id AS versionId FROM cycle_framework b
      JOIN category g ON g.id=b.category_id WHERE b.version_id IN (${marks}) ORDER BY b.cycle_id,g.code`,
      ids,
    )
    const cycleIds = [...new Set(bindings.map((x) => x.cycleId))]
    const cycles = cycleIds.length
      ? await q(
        `SELECT AssessmentCycleID AS id,source_code AS code,name,policy,(${cycleOpenSql}) AS writable
        FROM assessment_cycle WHERE AssessmentCycleID IN (${cycleIds.map(() => '?').join(',')})
        ORDER BY AssessmentCycleID` + (lock ? ' FOR UPDATE' : ''),
        cycleIds,
      )
      : []
    const rulesOf = new Map()
    for (const u of cycles) {
      const rules = await cycleQuestionRules(q, u.id, structuredClone(json(u.policy)?.questionnaire || {}))
      rulesOf.set(u.id, rules)
      // A cycle stays valid with the new limits, as a cycle save would check it.
      for (const x of bindings.filter((y) => y.cycleId === u.id)) {
        const change = changed.get(x.versionId)
        const check = (catalog) => {
          try {
            validateCycleQuestions(catalog, structuredClone(rules[x.category] || {}), true)
            return ''
          } catch (e) {
            if (!e.status || e.status >= 500) throw e
            return e.message
          }
        }
        const error = !check(change.v.catalog) && check(change.after)
        if (error) throw problem(400, u.name + ' (' + nameOf(x.category) + ') cannot use the new limits: ' + error)
      }
    }

    // Answers the new limits refuse, in the cycles that take answers.
    const plans = []
    for (const u of cycles.filter((x) => x.writable)) {
      const rows = await q(
        `SELECT a.id,a.version_id AS versionId,g.code AS category FROM assessment a
        JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
        LEFT JOIN category g ON g.id=a.category_id
        JOIN assessment_revision r ON r.id=(SELECT latest.id FROM assessment_revision latest
          WHERE latest.assessment_id=a.id ORDER BY latest.revision_no DESC LIMIT 1)
        JOIN response s ON s.revision_id=r.id AND s.state='KNOWN'
        JOIN version_definition d ON d.version_id=a.version_id AND d.entity_id=s.field_id
        JOIN master_entity m ON m.id=d.entity_id AND m.entity_type='QUESTION'
        WHERE a.cycle_id=? AND a.version_id IN (${marks})
          AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code)=?
          AND (c.snapshot_generation IS NULL OR EXISTS(SELECT 1 FROM organisation_snapshot o
            WHERE o.AssessmentCycleID=a.cycle_id AND o.unit_id=a.unit_id AND o.selected=1))
        ORDER BY a.id`,
        [u.id, ...ids, r.question],
      )
      // Each category's questionnaire in the cycle, with the old and the new limits.
      const views = new Map()
      const view = (versionId, category) => {
        const key = versionId + '|' + category
        if (!views.has(key)) {
          const change = changed.get(versionId)
          const rules = rulesOf.get(u.id)[category]
          views.set(key, {
            before: applyCycleQuestions(structuredClone(change.v.catalog), rules),
            after: applyCycleQuestions(structuredClone(change.after), rules),
          })
        }
        return views.get(key)
      }
      const found = []
      for (const row of rows) {
        const [f] = await readForms(q, { assessmentId: row.id })
        if (!f) continue
        const { before, after } = view(row.versionId, row.category || f.unit?.category)
        const bound = bindSources(after, f.source)
        if (brokenAnswer(bindSources(before, f.source), bound, r.question, f)) found.push({ f, bound })
      }
      plans.push({
        u,
        found,
        started: found.filter((x) => !x.f.has_submitted).length,
        submitted: found.filter((x) => x.f.has_submitted).length,
      })
    }
    const clearing = plans.some((p) => p.found.length)
    if (clearing) hooks.authorise(['reopen'])
    const resting = cycles.filter((u) => !u.writable).map((u) => u.name)

    for (const d of drafts) {
      const base = changes.find((x) => x.v.framework_id === d.framework_id)
      // A draft of a framework whose version did not change is not part of this change.
      if (!base) {
        d.plan = { action: 'none' }
        continue
      }
      d.catalog = await readCatalog(q, d)
      d.plan = draftLimitPlan(d.catalog, r.question, r.path, type, base.before, base.next)
    }
    const draftText = (action) => list(drafts.filter((d) => d.plan.action === action).map((d) =>
      d.plan.reason && action !== 'same' ? d.name + ', as ' + d.plan.reason : d.name))
    const sharedNames = c.bindings
      .filter((x) => !chosen.some((y) => y.category === x.category) && changed.has(x.id))
      .map((x) => nameOf(x.category))

    if (b.confirm !== true)
      throw problem(409, [
        'Changing ' + partName + ': ' + changeText.join('; ') + '.',
        'This changes ' + versionText + ' without a new version; nothing else in ' + (changes.length > 1 ? 'them' : 'it') + ' changes.',
        sharedNames.length ? and(sharedNames) + ' ' + (sharedNames.length > 1 ? 'use' : 'uses') + ' the same version in ' +
          c.cycle.name + ', so the new limits apply there too.' : '',
        'Every cycle using ' + versionText + ' works with the new limits: ' + list(cycles.map((u) => u.name)) + '.',
        ...plans.map((p) => p.found.length
          ? p.u.name + ': ' + holders(p.started, p.submitted) + ' an answer to ' + code + ' that the new limits do not accept. ' +
            (p.found.length === 1 ? 'That answer is cleared' : 'Those answers are cleared') +
            (p.submitted ? ', and the submitted ' + (p.submitted === 1 ? 'questionnaire is' : 'questionnaires are') +
              ' reopened for the convenor to answer again and resubmit.' : ', for the convenor to answer again.')
          : p.u.name + ': no answer given so far is outside the new limits.'),
        resting.length ? 'Cycles that do not take answers now keep their answers as they are: ' + list(resting) + '.' : '',
        drafts.length ? '' : 'There is no working draft to copy the limits into.',
        draftText('copy') && 'The new limits are copied into these working drafts: ' + draftText('copy') + '.',
        draftText('same') && 'These working drafts already have them: ' + draftText('same') + '.',
        draftText('skip') && 'These working drafts are skipped: ' + draftText('skip') + '.',
      ].filter(Boolean).join(' '), { confirmRequired: true })

    for (const x of changes) {
      await writeLimits(q, x.v.id, r.question, r.path, changedLimits(type, x.before, x.next))
      await q('UPDATE framework_version SET lock_version=? WHERE id=?', [x.v.revision + 1, x.v.id])
    }
    await q('UPDATE assessment_cycle SET lock_version=lock_version+1 WHERE AssessmentCycleID=?', [c.cycle.id])
    for (const d of drafts) {
      if (d.plan.action !== 'copy') continue
      await writeLimits(q, d.id, r.question, r.path, d.plan.set)
      await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [d.id])
      await q('UPDATE framework SET portal_revision=portal_revision+1 WHERE id=?', [d.framework_id])
    }

    // The refused answers are cleared, as clearing a card does; submitted questionnaires are
    // reopened first, so the submission keeps the answers as given.
    const reason = 'Answer limits changed: ' + partName
    for (const p of plans) {
      p.cleared = 0
      p.reopened = 0
      for (const { f, bound } of p.found) {
        if (f.has_submitted) {
          hooks.reopen(f, reason)
          p.reopened++
        }
        f.answers = structuredClone(f.answers)
        f.edits = structuredClone(f.edits || {})
        applyCardEdit(f, bound, bound.questions.find((x) => x.id === r.question), { action: 'clear' })
        f.percent = assessmentSummary(bound, f).percent
        if (!(await saveForm(q, f, f.revision, false, f.unitId)))
          throw problem(409, 'A questionnaire was saved in another session. Try again.')
        p.cleared++
      }
    }

    const report = {
      question: code,
      field: first.target.field,
      versions: numbers,
      changes: changeText,
      cycles: plans.map((p) => ({ name: p.u.name, cleared: p.cleared, reopened: p.reopened })),
      resting,
      drafts: drafts.filter((d) => d.plan.action !== 'none')
        .map((d) => ({ name: d.name, action: d.plan.action, reason: d.plan.reason || '' })),
    }
    for (const frameworkId of new Set(changes.map((x) => x.v.framework_id)))
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
        VALUES ((SELECT id FROM app_user WHERE external_subject=?),'changeCycleLimits','FRAMEWORK',?,?)`,
        [actor, String(frameworkId), JSON.stringify({
          actor, action: 'changeCycleLimits', created_at: new Date().toISOString(),
          detail: { ...report, cycle: c.cycle.code, path: r.path, from: first.before, to: first.next },
        })],
      )
    // Each cycle's history: the cycle it was changed from, and the others where answers changed.
    for (const u of cycles) {
      const p = plans.find((x) => x.u.id === u.id)
      if (u.id !== c.cycle.id && !p?.cleared) continue
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
        SELECT id,'Changed answer limits','CYCLE',?,? FROM app_user WHERE external_subject=?`,
        [
          u.code,
          ((changes.length > 1 ? 'Versions ' : 'Version ') + and(numbers.map(String)) + ' · ' + partName + ' · ' +
            changeText.join('; ') + ' · ' + plural(p?.cleared || 0, 'answer', 'answers') + ' cleared · ' +
            plural(p?.reopened || 0, 'submission', 'submissions') + ' reopened' +
            (u.id === c.cycle.id ? '' : ' · changed from ' + c.cycle.name)).slice(0, 512),
          actor,
        ],
      )
    }
    return report
  })
}
