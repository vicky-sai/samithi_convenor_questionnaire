import { responseSourceError } from '../src/data/evidence-source.js'
import {configuredEvidenceInputs, ruleError} from '../src/data/question-assessment.js'
import {
  cycleQuestions,
  choiceFields,
  applyCycleQuestions,
  cycleSettingKeys,
  indicatorTextSettings,
  cycleSettings,
} from '../src/data/cycle-questionnaire.js'
import { fields, limitPart, limitPath, limitReference, options } from '../src/framework.js'

function invalid(message) {
  throw Object.assign(Error(message), { status: 400 })
}
export const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

// The same shape the framework accepts for an evidence source.
const validLink = (link, question) =>
  Boolean(question) && object(link) &&
  (link.source === undefined || ['confirmed', 'manual', 'original', 'derived'].includes(link.source)) &&
  (link.active == null || typeof link.active === 'boolean') &&
  (link.field === undefined || question.fields?.some((f) => f.id === link.field))

export { applyCycleQuestions }

export function validateCycleQuestions(master, rules, opening) {
  if (!object(rules)) invalid('Choose questions from the published framework.')
  const available = new Map(cycleQuestions(master).map((q) => [q.id, q]))
  // Evidence may refer to any question of the version, as in the framework.
  const versionQuestions = new Map(master.questions.map((q) => [q.id, q]))
  for (const [id, rule] of Object.entries(rules)) {
    const q = available.get(id)
    if (
      !q ||
      !object(rule) ||
      Object.keys(rule).some(
        (k) => !['excluded', 'choices', 'settings', 'answerOptions'].includes(k),
      )
    )
      invalid('Choose an active master question in this category: ' + id)
    if (rule.answerOptions !== undefined && (!object(rule.answerOptions) ||
      Object.entries(rule.answerOptions).some(([key,v]) => !['unknown','applicable'].includes(key) || typeof v !== 'boolean')))
      invalid('Choose valid answer options for ' + id + '.')
    if (rule.excluded !== undefined && typeof rule.excluded !== 'boolean')
      invalid('Choose whether to include ' + id + '.')
    if (rule.settings !== undefined) {
      if (!object(rule.settings))
        invalid('Check the indicator settings for ' + id + '.')
      for (const [key, value] of Object.entries(rule.settings)) {
        if (!cycleSettingKeys.includes(key))
          invalid('Unknown indicator setting on ' + id + '.')
        if (key === 'assessmentRule') {
          if (!object(value)) invalid('Choose a valid assessment rule.')
          const settings=cycleSettings(q,rule.settings)
          const error=ruleError(value,configuredEvidenceInputs(q,settings,master))
          if (rule.excluded && error) invalid(id + ' · ' + error)
        } else if (key === 'questions' || key === 'dataPoints') {
          const known = key === 'questions'
            ? [...versionQuestions.keys()].filter((other) => other !== id)
            : (master.dataPoints || []).map((p) => p.id)
          if (!Array.isArray(value) || new Set(value).size !== value.length ||
            value.some((x) => !known.includes(x)))
            invalid('Check the evidence linked to ' + id + '.')
        } else if (key === 'responseInput' || key === 'inputLinks') {
          // As in the framework, links to questions that are not linked are ignored.
          const linked = cycleSettings(q, rule.settings).questions || []
          const links = key === 'responseInput' ? [[id, value]]
            : object(value) ? Object.entries(value).filter(([target]) => linked.includes(target)) : null
          if (!links || links.some(([target, link]) => !validLink(link, target === id ? q : versionQuestions.get(target))))
            invalid('Check the evidence sources for ' + id + '.')
        } else if (key === 'classification') {
          if (!master.indicatorClasses.some((c) => c.code === value))
            invalid('Choose a master indicator classification for ' + id + '.')
        } else if (indicatorTextSettings.includes(key)) {
          if (
            typeof value !== 'string' ||
            value.length > (key === 'requiredFrequency' ? 100 : 6000)
          )
            invalid('Check the indicator text on ' + id + '.')
        } else if (typeof value !== 'boolean')
          invalid('Check the indicator settings on ' + id + '.')
      }
    }
    if (rule.choices !== undefined) {
      if (!Array.isArray(rule.choices))
        invalid('Choose response options from the master question.')
      const fields = new Map(
        choiceFields(q).map(({ field, path }) => [JSON.stringify(path), field]),
      )
      for (const choice of rule.choices) {
        const key = JSON.stringify(choice?.path),
          field = fields.get(key)
        if (
          !field ||
          !Array.isArray(choice.disabled) ||
          new Set(choice.disabled).size !== choice.disabled.length ||
          choice.disabled.some((id) => !options(field).some((o) => o.id === id))
        )
          invalid('Choose active master response options for ' + id + '.')
        fields.delete(key)
      }
    }
  }
  const catalog = applyCycleQuestions(master, rules)
  const questions=cycleQuestions(catalog)
  const assessing=questions.some(q=>q.indicator?.evaluationEnabled && q.indicator?.assessmentRule)
  for (const q of questions) {
    if (opening && assessing && q.indicator?.evaluationEnabled && !q.indicator.assessmentRule)
      invalid(q.id+' needs a fulfilment rule before opening, or turn off assessment for this question.')
    const settings = q.indicator
    if (!settings?.assessmentRule) continue
    if (settings.evaluationEnabled) {
      const ownError = responseSourceError(q, settings.responseInput, catalog)
      if (ownError) invalid(ownError)
      for (const id of settings.questions || []) {
        const question = catalog.questions.find(candidate => candidate.id === id)
        const linkError = responseSourceError(question, settings.inputLinks?.[id], catalog)
        if (linkError) invalid(q.id + ' · ' + linkError)
      }
    }
    const error = ruleError(settings.assessmentRule,configuredEvidenceInputs(q,settings,catalog))
    if (error) invalid(q.id + ' · ' + error)
  }
  if (!opening || !Object.keys(rules).length) return
  if (!catalog.questions.some((q) => q.sourceMode !== 'backend'))
    invalid('Include at least one question for this category.')
  const included = new Map(catalog.questions.map((q) => [q.id, q]))
  function missingDependency(w, siblings) {
    if (!w || w.id?.startsWith('source.')) return null
    if (w.all || w.any) {
      const missing = (w.all || w.any).map((child) =>
        missingDependency(child, siblings),
      )
      return w.any && missing.includes(null)
        ? null
        : missing.find(Boolean) || null
    }
    const parent = siblings.get(w.id)
    return !parent ||
      w.values?.every((id) => parent.cycleDisabledOptions?.includes(id))
      ? w.id
      : null
  }
  // A limit names a response in its own scope, or part of an earlier question (Q/...).
  function limitIncluded(id, siblings) {
    const ref = limitReference(id)
    if (!ref?.question) return siblings.has(id)
    const question = included.get(ref.question)
    if (!question) return false
    if (['#answer', '#total'].includes(ref.part) || fields(question).some((f) => f.id === ref.part)) return true
    // A field or total inside an inner group, by its path.
    const path = limitPath(ref)
    return path.length > 1 && Boolean(limitPart(question, path))
  }
  function check(field, siblings, owner) {
    if ([field.maxField, ...(field.maxFields || [])].some(id => id && !limitIncluded(id, siblings)))
      invalid('Include the limiting response for ' + owner + '.')
    const missing = missingDependency(field.when, siblings)
    if (missing)
      invalid(
        owner +
          ' depends on ' +
          missing +
          '. Include the question and a matching response, or remove ' +
          owner +
          ' from this cycle.',
      )
    if (field.cycleDisabledOptions?.length) {
      const choices = options(field)
      if (
        !field.optionsSource &&
        (!choices.length ||
          (field.type === 'multi' &&
            field.min > 1 &&
            choices.filter((o) => !o.exclusive).length < field.min))
      )
        invalid('Enable enough response options to answer ' + owner + '.')
    }
    const children = (field.fields || []).filter((f) => f.active !== false)
    const byId = new Map(children.map((f) => [f.id, f]))
    children.forEach((f) => check(f, byId, owner))
  }
  catalog.questions.forEach((q) => check(q, included, q.id))
}
