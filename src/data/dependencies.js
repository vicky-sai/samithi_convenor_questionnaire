// Where a question, one of its fields or one of their answer choices is used in a
// framework catalogue: display conditions, limits and totals, record settings, indicator
// evidence, assessment rules and data point calculations. The editor lists these uses, and
// the server names them when it refuses a removal. Gradation rules and cycles are kept
// outside the catalogue and are not listed.
//
// A target is { question, fields, option }: the question's code, the field codes from the
// question down to a field (empty for the question itself) and, for a choice, its code.
import { limitReference } from '../framework.js'
import { limitCodes } from './answer-limits.js'
import { displayCode } from './definition-codes.js'
import { configuredEvidenceInputs, ruleError } from './question-assessment.js'
import { calculationError } from './record-calculation.js'

const list = (value) => (Array.isArray(value) ? value.filter((v) => v && typeof v === 'object') : [])
const name = (item) => item?.label?.en || item?.id

function* leaves(when) {
  if (!when || typeof when !== 'object') return
  if (when.all || when.any) for (const row of list(when.all || when.any)) yield* leaves(row)
  else yield when
}

// The question or field at a path of field codes below a question.
function at(catalog, question, fields) {
  let item = list(catalog?.questions).find((q) => q.id === question)
  for (const id of fields) item = item && list(item.fields).find((f) => f.id === id)
  return item || null
}

// The catalogue without the target: the choice, the field or the question.
export function catalogWithout(catalog, target) {
  const path = target.fields || []
  if (!path.length && target.option == null)
    return { ...catalog, questions: list(catalog.questions).filter((q) => q.id !== target.question) }
  // The item that loses a choice, or the parent that loses a field.
  const changing = target.option == null ? path.slice(0, -1) : path
  function change(item, depth) {
    if (depth === changing.length)
      return target.option == null
        ? { ...item, fields: list(item.fields).filter((f) => f.id !== path.at(-1)) }
        : { ...item, options: list(item.options).filter((o) => o.id !== target.option) }
    return {
      ...item,
      fields: list(item.fields).map((f) => (f.id === changing[depth] ? change(f, depth + 1) : f)),
    }
  }
  return {
    ...catalog,
    questions: list(catalog.questions).map((q) => (q.id === target.question ? change(q, 0) : q)),
  }
}

// The uses of the target. `scan` is the catalogue searched for references by code, without
// the target; `before` and `after` are the catalogue with and without it, compared for the
// rules and calculations that only the target makes valid. Each use has the phrase that
// names it, the noun for "Change that … first" and the item to open.
export function targetUses(target, scan, before, after = catalogWithout(before, target)) {
  const uses = []
  const add = (where, noun, open) => {
    if (!uses.some((u) => u.where === where)) uses.push({ where, noun, open })
  }
  const q = target.question
  const path = target.fields || []
  const choice = target.option != null
  const questions = list(scan?.questions)
  const owner = at(scan, q, []) || at(before, q, [])
  if (!owner) return uses
  const openQuestion = (item) => ({ kind: 'question', id: item.id })
  const inOwner = (item) => `${name(item)} in ${displayCode(owner)}`
  // The question or field that is the target or holds the choice, and the item whose
  // fields include it (none for a question, whose neighbours are the other questions).
  const itemId = path.at(-1) ?? q
  const parent = path.length ? at(scan, q, path.slice(0, -1)) : null
  if (path.length && !parent) return uses
  const neighbours = parent ? list(parent.fields) : questions

  // Display conditions of the questions, or of the fields beside the field.
  for (const other of neighbours) {
    if (other.id === itemId) continue
    for (const leaf of leaves(other.when))
      if (leaf.id === itemId && (!choice || (Array.isArray(leaf.values) && leaf.values.includes(target.option)))) {
        add(`the display condition of ${parent ? inOwner(other) : displayCode(other)}`, 'condition',
          openQuestion(parent ? owner : other))
        break
      }
  }

  if (!choice) {
    // Limits and totals. Fields name the fields beside them by code; a question names an
    // earlier question by code, or part of it with a slash (Q/#answer, Q/<field>, Q/#total,
    // and Q/<group>/<field> inside inner groups). A total also adds fields of inner groups
    // beside it by path (<group>/<field>) and, inside a group, fields around that group
    // with one ../ for each level up (../<group>/<field>).
    const own = (item) => [item.maxField, ...(item.maxFields || []), ...(item.totalOf || [])]
    if (parent)
      for (const other of neighbours)
        if (other.id !== itemId && own(other).includes(itemId))
          add(`the limits of ${inOwner(other)}`, 'limit', openQuestion(owner))
    const reaches = (code, at) => typeof code === 'string' && (code === at || code.startsWith(at + '/'))
    // Every total in the question that adds the target by path, read from the question
    // down: `row` lists the groups from the question to the total.
    function totals(item, row) {
      for (const other of list(item?.fields)) {
        for (const code of Array.isArray(other.totalOf) ? other.totalOf : []) {
          if (typeof code !== 'string' || !code.includes('/')) continue
          let rest = code, up = 0
          while (rest.startsWith('../')) {
            rest = rest.slice(3)
            up++
          }
          if (up <= row.length && reaches([...row.slice(0, row.length - up), rest].join('/'), path.join('/')))
            add(`the limits of ${inOwner(other)}`, 'limit', openQuestion(owner))
        }
        totals(other, [...row, other.id])
      }
    }
    if (path.length) totals(owner, [])
    for (const other of questions) {
      if (other.id === q) continue
      const named = path.length === 0
        ? own(other).includes(q) || limitCodes(other).some((code) => limitReference(code)?.question === q)
        : limitCodes(other).some((code) => reaches(code, q + '/' + path.join('/')))
      if (named) add(`the limits of ${displayCode(other)}`, 'limit', openQuestion(other))
    }
  }

  // Record settings of the item holding the field: unique and fixed rows, starting entries
  // and summaries.
  if (parent) {
    const holds = (value) => value === target.option || (Array.isArray(value) && value.includes(target.option))
    const used = choice
      ? list(parent.summaries).some((s) => s.field === itemId && holds(s.values)) ||
        list(parent.initialRows).some((row) => holds(row[itemId]))
      : parent.fixedRowsBy === itemId || (Array.isArray(parent.uniqueBy) && parent.uniqueBy.includes(itemId)) ||
        list(parent.summaries).some((s) => s.field === itemId) ||
        list(parent.initialRows).some((row) => Object.hasOwn(row, itemId))
    if (used)
      add(`the record settings of ${parent === owner || path.length === 1 ? displayCode(owner) : inOwner(parent)}`,
        'setting', openQuestion(owner))
  }

  // Indicator evidence: a question an indicator reads, or the field it reads from it.
  if (!choice && path.length <= 1) {
    const indicators = [
      ...questions.filter((item) => item.indicator).map((item) => ({ settings: item.indicator, by: item, owned: true })),
      ...list(scan?.indicators).map((item) => ({ settings: item, by: item, owned: false })),
    ]
    for (const { settings, by, owned } of indicators) {
      const reads = Array.isArray(settings.questions) ? settings.questions : []
      const used = path.length === 0
        ? (!owned || by.id !== q) && reads.includes(q)
        : (reads.includes(q) && settings.inputLinks?.[q]?.field === itemId) ||
          (owned && by.id === q && settings.responseInput?.field === itemId)
      if (used)
        add(`the indicator evidence of ${displayCode(by)}`, 'link',
          owned ? openQuestion(by) : { kind: 'indicator', id: by.id })
    }
  }

  // Assessment rules and calculations that the catalogue without the target breaks. Only
  // a rule of the question itself, or of an indicator reading it, can read the target.
  const removesQuestion = !path.length && !choice
  const afterQuestions = list(after?.questions)
  for (const item of list(before?.questions)) {
    const rule = item.indicator?.assessmentRule
    if (rule == null || (removesQuestion && item.id === q)) continue
    if (item.id !== q && !(Array.isArray(item.indicator.questions) && item.indicator.questions.includes(q))) continue
    const later = afterQuestions.find((p) => p.id === item.id)
    if (!later?.indicator) continue
    if (ruleError(later.indicator.assessmentRule, configuredEvidenceInputs(later, later.indicator, after)) &&
      !ruleError(rule, configuredEvidenceInputs(item, item.indicator, before)))
      add(`the assessment rule of ${displayCode(item)}`, 'rule', openQuestion(item))
  }
  for (const point of list(before?.dataPoints))
    if (point.calculation?.question === q &&
      calculationError(point.calculation, after) && !calculationError(point.calculation, before))
      add(`the calculation of the data point ${name(point)}`, 'calculation', { kind: 'point', id: point.id })
  return uses
}

// The uses of an item in the catalogue as it is, for the editor.
export function itemUses(catalog, target) {
  const after = catalogWithout(catalog, target)
  return targetUses(target, after, catalog, after)
}

// "… is used in A and B. Change those first." for a refusal message.
export function usesSentence(subject, uses) {
  const places = uses.map((u) => u.where)
  const joined = places.length > 1 ? places.slice(0, -1).join(', ') + ' and ' + places.at(-1) : places[0]
  return `${subject} is used in ${joined}. Change ${uses.length > 1 ? 'those' : 'that ' + uses[0].noun} first.`
}
