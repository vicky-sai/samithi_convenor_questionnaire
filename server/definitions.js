import { isDeepStrictEqual } from 'node:util'
import { responseSourceError } from '../src/data/evidence-source.js'
import {calculationError} from '../src/data/record-calculation.js'
import {configuredEvidenceInputs, ruleError} from '../src/data/question-assessment.js'
import { displayCode, indicatorNumber, questionId } from '../src/data/definition-codes.js'
import { validateCatalogLanguages } from './question-languages.js'
import { limitPart, limitReference, options, singleGroup, validDate } from '../src/framework.js'
import { earlierLimitError } from '../src/data/answer-limits.js'
import { catalogWithout, targetUses, usesSentence } from '../src/data/dependencies.js'
export const validId = (id) =>
  typeof id === 'string' &&
  /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,249}$/.test(id) &&
  ![
    'constructor',
    'prototype',
    '__proto__',
    'toString',
    'valueOf',
    'hasOwnProperty',
  ].includes(id)
const validSourcePath = (path) =>
  typeof path === 'string' &&
  path.split('.').every((key) => validId(key.replace(/\[\]$/, '')))
// `removable` lists the choices and fields, by path, that may leave the catalogue: those in
// no published version of the framework and used nowhere (see removedChoices and removedFields).
export function validateCatalog(c, old, publish = false, removable = new Set()) {
  const fail = (msg) => {
    throw Object.assign(new Error(msg), { status: 400 })
  }
  if (
    !c ||
    !Array.isArray(c.sections) ||
    !Array.isArray(c.questions) ||
    !Array.isArray(c.indicators)
  )
    fail('Supply sections, questions and indicators.')
  if (
    c.period &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(c.period.from) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(c.period.to) ||
      c.period.from > c.period.to)
  )
    fail('Check the reference period dates.')
  validateCatalogLanguages(c)
  // `parentPath` and `kind` name where removable choices or fields of this list are listed.
  function definitions(list, prior = [], parentPath, kind = 'option') {
    if (!Array.isArray(list) || list.length > 2000)
      fail('Invalid definition list.')
    const ids = list.map((o) => o?.id)
    if (ids.some((id) => !validId(id)) || new Set(ids).size !== ids.length)
      fail('Definitions need unique stable IDs.')
    if (prior.some((o) => !ids.includes(o.id) &&
      !(parentPath && removable.has(parentPath + '/' + kind + '/' + o.id))))
      fail('Deactivate previously saved definitions to preserve their IDs.')
    for (const o of list)
      for (const k of ['active', 'categoryEnabled'])
        if (o[k] != null && typeof o[k] !== 'boolean')
          fail('Choose a valid ' + k + ' setting for ' + o.id + '.')
    for (const o of list)
      if (typeof o.label?.en !== 'string' || !o.label.en.trim())
        fail('An English label is required for ' + o.id + '.')
  }
  function condition(w, previous, depth = 0) {
    if (!w) return
    if (depth > 10) fail('Display conditions are too deeply nested.')
    if (w.all || w.any) {
      const rows = w.all || w.any
      if (!Array.isArray(rows) || !rows.length)
        fail('A condition group needs a condition.')
      rows.forEach((r) => condition(r, previous, depth + 1))
    } else {
      if (
        typeof w.id !== 'string' ||
        !Array.isArray(w.values) ||
        !w.values.length
      )
        fail('Complete the display condition.')
      if (w.id.startsWith('source.')) return
      const p = previous.find(
        (v) => v.id === w.id && (!publish || v.active !== false),
      )
      if (!p)
        fail(
          'A display condition must reference an earlier available field: ' +
            w.id,
        )
      if (
        p.options &&
        w.values.some(
          (id) => !(publish ? options(p) : p.options).some((o) => o.id === id),
        )
      )
        fail('A display condition refers to an unavailable option.')
    }
  }
  const points = c.dataPoints || []
  definitions(points, old?.dataPoints)
  for (const p of points)
    if (!validSourcePath(p.path))
      fail('Enter a valid response path for ' + p.id + '.')
  for (const p of points) {
    const priorOptions = old?.dataPoints?.find(point => point.id === p.id)?.options
    if (p.options || priorOptions) definitions(p.options || [],priorOptions)
  }
  for (const p of points) if (p.calculation) {
    const error=calculationError(p.calculation,c)
    if (error) fail(p.id + ' · ' + error)
  }
  // `earlier` lists the questions before the top-level question that holds `q`.
  // `outer` lists, for a field of a group inside another, the fields before each group
  // around it, the nearest first, which its total can add with ../ codes.
  function field(q, prior, previous, depth = 0, siblings = previous, path = q.id, earlier = previous, outer = []) {
    if (q.allowAddRecords != null && typeof q.allowAddRecords !== 'boolean')
      fail('Choose whether respondents can add records for ' + q.id + '.')
    if (q.type === 'records' && q.allowAddRecords === false &&
        (q.minRows != null && (!Number.isInteger(q.minRows) || q.minRows < 0 || q.minRows > 500)))
      fail('Choose a minimum from 0 to 500 records for ' + q.id + '.')
    if (q.required != null && typeof q.required !== 'boolean')
      fail('Choose whether a response is required for ' + q.id + '.')
    if (
      q.choiceDisplay != null &&
      (q.type !== 'choice' || !['radio', 'dropdown'].includes(q.choiceDisplay))
    )
      fail('Choose a supported single-select layout.')
    if (q.dataPoint && !points.some((p) => p.id === q.dataPoint && !p.calculation))
      fail('The linked data point is missing.')
    if (q.fields?.length === 0 && publish && q.active !== false)
      fail('Add at least one subfield to ' + q.id + '.')
    if (
      q.sourceMode &&
      !['manual', 'prefill', 'readOnly', 'parallel', 'backend'].includes(
        q.sourceMode,
      )
    )
      fail('Choose a valid source mode.')
    if (
      depth > 8 ||
      ![
        'choice',
        'multi',
        'text',
        'date',
        'number',
        'decimal',
        'records',
        'group',
      ].includes(q.type)
    )
      fail('Unsupported field type.')
    if (!publish || q.active !== false) condition(q.when, previous)
    if (
      (q.min != null && !Number.isFinite(q.min)) ||
      (q.max != null && !Number.isFinite(q.max)) ||
      (q.min != null && q.max != null && q.max < q.min)
    )
      fail('Invalid minimum or maximum.')
    if ([q.minDate, q.maxDate].some(v => v != null && (q.type !== 'date' || !validDate(v))) ||
        (q.minDate && q.maxDate && q.minDate > q.maxDate)) fail('Check the earliest and latest dates for ' + q.id + '.')
    if ([q.unknown,q.applicable].some(v => v != null && typeof v !== 'boolean'))
      fail('Choose a valid special-answer setting for ' + q.id + '.')
    if (q.maxFields != null && !Array.isArray(q.maxFields)) fail('Choose valid limiting responses for ' + q.id + '.')
    if (q.maxField || q.maxFields?.length) {
      for (const id of [q.maxField, ...(q.maxFields || [])].filter(Boolean)) {
        if (limitReference(id)?.question) {
          const error = earlierLimitError(q, id, earlier, path.split('/field/').join(' · '))
          if (error) fail(error)
          continue
        }
        const ref = siblings.find(f => f.id === id && f.id !== q.id)
        if (!ref || !(q.type === 'date' ? ref.type === 'date' : ['number', 'decimal'].includes(q.type) &&
          ['number', 'decimal'].includes(ref.type))) fail('Choose a compatible limiting response for ' + q.id + '.')
      }
    }
    // A total can add a number field of an inner single-record group beside it, by its path
    // (group/field), and, inside a group, a number field before that group or in a group
    // before it, with one ../ for each level up. Plain codes are the fields beside it, as before.
    for (const code of Array.isArray(q.totalOf) ? q.totalOf : []) {
      if (typeof code !== 'string' || !code.includes('/')) continue
      let rest = code, up = 0
      while (rest.startsWith('../')) {
        rest = rest.slice(3)
        up++
      }
      const [first, ...more] = rest.split('/')
      const scope = up ? outer[up - 1] : siblings
      const target = scope?.find((f) => f.id === first && f.id !== q.id)
      const part = more.length ? target && limitPart(target, more)?.field : target
      if (!part || !['number', 'decimal'].includes(part.type))
        fail('Choose fields to add together for ' + q.id + '. ' + rest.split('/').join(' · ') +
          (up ? ' is not a number field before its group.' : ' is not a number field of a group beside it.'))
    }
    if (q.source && !validSourcePath(q.source))
      fail('Invalid source mapping path.')
    if (q.options) definitions(q.options, prior?.options, path)
    if (q.type === 'multi') {
      if (q.min != null && (!Number.isSafeInteger(q.min) || q.min < 0))
        fail('Minimum selections must be a whole number of zero or more.')
      if (q.max != null && (!Number.isSafeInteger(q.max) || q.max < 1))
        fail('Maximum selections must be a positive whole number.')
      if (
        publish &&
        q.active !== false &&
        !q.optionsSource &&
        q.min > 1 &&
        q.min > options(q).filter((option) => !option.exclusive).length
      )
        fail(
          'Add more active choices or lower the minimum selections for ' +
            q.id +
            '.',
        )
    }
    if (
      ['choice', 'multi'].includes(q.type) &&
      publish &&
      q.active !== false &&
      !options(q).length
    )
      fail('An active selection field needs an available option.')
    if (q.fields || ['group', 'records'].includes(q.type)) {
      definitions(q.fields, prior?.fields, path, 'field')
      q.fields.forEach((f, i) =>
        field(
          f,
          prior?.fields?.find((p) => p.id === f.id),
          q.fields.slice(0, i),
          depth + 1,
          q.fields,
          path + '/field/' + f.id,
          earlier,
          depth > 0 && singleGroup(q) ? [previous, ...outer] : [],
        ),
      )
    }
  }
  for (const key of ['sections', 'questions', 'indicators'])
    definitions(c[key], old?.[key])
  for (const group of ['questions', 'indicators']) {
    const existing = new Map((old?.[group] || []).map((q) => [q.id, q]))
    for (const q of c[group]) {
      const prior = existing.get(q.id)
      // A question can move to another section with a number under that section's
      // abbreviation. Evidence-only indicators stay in their pillar.
      if (prior && prior.section !== q.section) {
        if (group !== 'questions')
          fail('The section or pillar is locked. To use another section, copy the indicator.')
        if (questionId(q.section, indicatorNumber(q)) !== displayCode(q))
          fail(`Choose an indicator number in the new section for ${displayCode(prior)}.`)
      }
      if (
        q.indicatorNumber !== undefined &&
        (typeof q.indicatorNumber !== 'string' ||
          !q.indicatorNumber ||
          displayCode(q).length > 120 ||
          questionId(q.section, q.indicatorNumber) !== displayCode(q))
      )
        fail('Enter an indicator number such as 04 or 01a.')
    }
  }
  const questionIds = new Set(c.questions.map((q) => q.id))
  if (
    old &&
    c.indicators.some(
      (i) =>
        questionIds.has(i.id) &&
        !(
          old.indicators.some((p) => p.id === i.id) &&
          old.questions.some((p) => p.id === i.id)
        ),
    )
  ) {
    fail('That indicator ID is already in use.')
  }
  const ordered = c.sections.flatMap((s) =>
    c.questions.filter((q) => q.section === s.id),
  )
  if (ordered.length !== c.questions.length)
    fail('Each question needs an existing section.')
  const enabledSection = (id) =>
    c.sections.some(
      (s) => s.id === id && s.active !== false && s.categoryEnabled !== false,
    )
  ordered.forEach((q, i) =>
    field(
      publish && (!enabledSection(q.section) || q.categoryEnabled === false)
        ? { ...q, active: false }
        : q,
      old?.questions?.find((p) => p.id === q.id),
      ordered
        .slice(0, i)
        .filter(
          (p) =>
            !publish ||
            (enabledSection(p.section) && p.categoryEnabled !== false),
        ),
    ),
  )
  for (const i of c.indicators) {
    if (!c.sections.some((s) => s.id === i.section))
      fail('Choose an existing section for ' + i.id + '.')
    if (
      !c.sections.some((s) => s.id === i.section && s.kind === 'pillar') &&
      old &&
      !old.indicators.some(
        (prev) => prev.id === i.id && prev.section === i.section,
      )
    )
      fail('Choose a developmental pillar for ' + i.id + '.')
    validateSettings(i)
  }
  if (publish && c.questions.some(q=>q.indicator?.assessmentRule && q.indicator.evaluationEnabled)) {
    const missing=c.questions.find(q=>q.active!==false && q.categoryEnabled!==false && enabledSection(q.section) && q.indicator?.evaluationEnabled && !q.indicator.assessmentRule)
    if (missing) fail(missing.id+' needs a fulfilment rule before publishing, or turn off assessment for this question.')
  }
  for (const q of c.questions)
    if (q.indicator !== undefined) validateSettings(q.indicator, q)

  function validateSettings(i, owner) {
    if (
      !i ||
      !['E', 'C', 'EN', 'D'].includes(i.classification) ||
      !Array.isArray(i.questions) ||
      i.questions.some((id) => !c.questions.some((q) => q.id === id)) ||
      (owner && i.questions.includes(owner.id)) ||
      (i.dataPoints !== undefined && !Array.isArray(i.dataPoints))
    )
      fail('Check the indicator classification and links.')
    if (
      i.requiredFrequency != null &&
      (typeof i.requiredFrequency !== 'string' ||
        i.requiredFrequency.length > 100)
    )
      fail('Enter a frequency of up to 100 characters.')
    if (new Set(i.questions).size !== i.questions.length)
      fail('Each question can be linked once per indicator.')
    for (const key of [
      'applicability',
      'formula',
      'outcomeRules',
      'findings',
      'responsibility',
    ])
      if (i[key] != null && typeof i[key] !== 'string')
        fail('Enter text for ' + key + '.')
    for (const key of [
      'evaluationEnabled',
      'pillarIncluded',
      'overallIncluded',
      'findingsIncluded',
      'inclusionEnabled',
      'critical',
      'active',
    ])
      if (i[key] != null && typeof i[key] !== 'boolean')
        fail('Choose a valid flag for ' + key + '.')
    if ((i.dataPoints || []).some((id) => !points.some((p) => p.id === id)))
      fail('An indicator refers to a missing source data point.')
    if (owner && i.assessmentRule != null) {
      const error = ruleError(i.assessmentRule,configuredEvidenceInputs(owner,i,c))
      if (error) fail(owner.id + ' · ' + error)
    }
    const prior = owner
      ? old?.questions.find(q => q.id === owner.id)?.indicator
      : old?.indicators.find(indicator => indicator.id === i.id)
    function checkLink(link, question, previousLink) {
      validateInput(link, question)
      const error = responseSourceError(question, link, c)
      if (!error) return
      // Permit unrelated draft edits while an existing legacy mapping awaits repair.
      const previousQuestion = old?.questions.find(q => q.id === question.id)
      if (!publish && isDeepStrictEqual(i, prior) && previousQuestion &&
          responseSourceError(previousQuestion, previousLink, old) === error) return
      fail(question === owner ? error : (owner?.id || i.id) + ' · ' + error)
    }
    if (owner) checkLink(i.responseInput, owner, prior?.responseInput)
    for (const id of i.questions) {
      checkLink(i.inputLinks?.[id], c.questions.find(q => q.id === id), prior?.inputLinks?.[id])
    }
  }
  function validateInput(link, q) {
    if (
      link !== undefined &&
      (!link || typeof link !== 'object' || Array.isArray(link))
    )
      fail('Choose a valid input mapping.')
    if (
      link?.source &&
      !['confirmed', 'manual', 'original', 'derived'].includes(link.source)
    )
      fail('Choose a supported input source.')
    if (link?.active != null && typeof link.active !== 'boolean')
      fail('Choose an active or inactive mapping.')
    if (link?.field && !q.fields?.some((f) => f.id === link.field))
      fail('An indicator refers to a missing field.')
  }
  if (
    publish &&
    !ordered.some(
      (q) =>
        q.active !== false &&
        q.categoryEnabled !== false &&
        enabledSection(q.section),
    )
  )
    fail('Publish at least one visible question.')
}

// Malformed input yields nothing in these helpers; validateCatalog reports it.
const list = (value) => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : [])

// Answer choices that a catalogue drops from questions and fields it keeps. Each has
// the path of its stored entity (question, then field and option steps) and the list
// whose display conditions may refer to it.
export function removedChoices(next, old) {
  const removed = []
  function walk(item, prior, owner, steps, scope) {
    if (!prior) return
    const kept = new Set(list(item.options).map((o) => o.id))
    for (const option of list(prior.options))
      if (!kept.has(option.id))
        removed.push({
          owner, item, option, scope,
          steps: [...steps, ['option', option.id]],
          path: [owner.id, ...steps.flat(), 'option', option.id].join('/'),
        })
    for (const f of list(item.fields))
      walk(f, list(prior.fields).find((p) => p.id === f.id), owner, [...steps, ['field', f.id]], list(item.fields))
  }
  const questions = list(next?.questions)
  for (const q of questions)
    walk(q, list(old?.questions).find((p) => p.id === q.id), q, [], questions)
  return removed
}

// Fields that a catalogue drops from questions and fields it keeps, with the same shape as
// removedChoices. A removed field takes its own fields and choices with it.
export function removedFields(next, old) {
  const removed = []
  function walk(item, prior, owner, steps) {
    if (!prior) return
    const kept = new Set(list(item.fields).map((f) => f.id))
    for (const field of list(prior.fields))
      if (!kept.has(field.id))
        removed.push({
          owner, item, field,
          steps: [...steps, ['field', field.id]],
          path: [owner.id, ...steps.flat(), 'field', field.id].join('/'),
        })
    for (const f of list(item.fields))
      walk(f, list(prior.fields).find((p) => p.id === f.id), owner, [...steps, ['field', f.id]])
  }
  for (const q of list(next?.questions))
    walk(q, list(old?.questions).find((p) => p.id === q.id), q, [])
  return removed
}

export const choiceName = (r) =>
  `“${r.option.label?.en || r.option.id}” in ${displayCode(r.owner)}` +
  (r.item === r.owner ? '' : ` (${r.item.label?.en || r.item.id})`)

export const fieldName = (r) =>
  `The field “${r.field.label?.en || r.field.id}” in ${displayCode(r.owner)}` +
  (r.item === r.owner ? '' : ` (${r.item.label?.en || r.item.id})`)

export const removedName = (r) => (r.option ? choiceName(r) : fieldName(r))

// Why the removed choices and fields (from removedChoices and removedFields) cannot go:
// every use of each in the catalogue, such as a display condition, an assessment rule or
// a data point calculation. Each is looked for in the catalogue as saved, with only the
// other removed items gone, so removing a field together with the field using it is fine.
export function removedItemUse(next, old, removed) {
  if (!removed.length) return undefined
  // The catalogue with every removed choice and field put back.
  function restore(item, prior) {
    if (!prior) return item
    const copy = { ...item }
    if (prior.options) {
      const kept = new Set(list(item.options).map((o) => o.id))
      copy.options = [...list(item.options), ...list(prior.options).filter((o) => !kept.has(o.id))]
    }
    if (item.fields || prior.fields) {
      const kept = new Set(list(item.fields).map((f) => f.id))
      copy.fields = [
        ...list(item.fields).map((f) => restore(f, list(prior.fields).find((p) => p.id === f.id))),
        ...list(prior.fields).filter((f) => !kept.has(f.id)),
      ]
    }
    return copy
  }
  const restored = {
    ...next,
    questions: list(next.questions).map((q) => restore(q, list(old?.questions).find((p) => p.id === q.id))),
  }
  const problems = []
  for (const r of removed) {
    const target = {
      question: r.owner.id,
      fields: r.steps.filter(([kind]) => kind === 'field').map(([, id]) => id),
      ...(r.option && { option: r.option.id }),
    }
    const uses = targetUses(target, next, restored, catalogWithout(restored, target))
    if (uses.length) problems.push(usesSentence(removedName(r), uses))
  }
  return problems.length ? problems.join(' ') : undefined
}

// Kept for the removal of choices, which removedItemUse now also covers.
export const removedChoiceUse = removedItemUse
