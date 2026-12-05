import {
  cycleQuestions,
  choiceFields,
  cycleSettingKeys,
  indicatorTextSettings,
  cycleSettings,
} from '../src/data/cycle-questionnaire.js'
import { options } from '../src/framework.js'

function invalid(message) {
  throw Object.assign(Error(message), { status: 400 })
}
export const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function applyChoices(field, rules) {
  const here = rules.find((r) => !r.path.length)
  const result = { ...field }
  if (here) {
    result.cycleDisabledOptions = here.disabled
    result.options = (field.options || []).map((o) =>
      here.disabled.includes(o.id) ? { ...o, active: false } : o,
    )
  }
  if (field.fields)
    result.fields = field.fields.map((child) => {
      const children = rules
        .filter((r) => r.path[0] === child.id)
        .map((r) => ({ ...r, path: r.path.slice(1) }))
      return children.length ? applyChoices(child, children) : child
    })
  return result
}

export function applyCycleQuestions(master, rules) {
  if (!rules || !Object.keys(rules).length) return master
  const questions = cycleQuestions(master)
    .filter((q) => !rules[q.id]?.excluded)
    .map((q) => {
      const rule = rules[q.id]
      const field = rule?.choices?.length ? applyChoices(q, rule.choices) : q
      if (!rule?.settings) return field
      return {
        ...field,
        indicator: { questions: [], ...cycleSettings(q, rule.settings) },
      }
    })
  const included = new Set(questions.map((q) => q.id))
  const sections = new Set(questions.map((q) => q.section))
  function evidence(indicator) {
    return {
      ...indicator,
      questions: (indicator.questions || []).filter((id) => included.has(id)),
      inputLinks: Object.fromEntries(
        Object.entries(indicator.inputLinks || {}).filter(([id]) =>
          included.has(id),
        ),
      ),
    }
  }
  return {
    ...master,
    sections: master.sections.filter((s) => sections.has(s.id)),
    questions: questions.map((q) =>
      q.indicator ? { ...q, indicator: evidence(q.indicator) } : q,
    ),
    indicators: master.indicators
      .filter((i) => sections.has(i.section))
      .map(evidence),
  }
}

export function validateCycleQuestions(master, rules, opening) {
  if (!object(rules)) invalid('Choose questions from the published framework.')
  const available = new Map(cycleQuestions(master).map((q) => [q.id, q]))
  for (const [id, rule] of Object.entries(rules)) {
    const q = available.get(id)
    if (
      !q ||
      !object(rule) ||
      Object.keys(rule).some(
        (k) => !['excluded', 'choices', 'settings'].includes(k),
      )
    )
      invalid('Choose an active master question in this category: ' + id)
    if (rule.excluded !== undefined && typeof rule.excluded !== 'boolean')
      invalid('Choose whether to include ' + id + '.')
    if (rule.settings !== undefined) {
      if (!object(rule.settings))
        invalid('Check the indicator settings for ' + id + '.')
      for (const [key, value] of Object.entries(rule.settings)) {
        if (!cycleSettingKeys.includes(key))
          invalid('Unknown indicator setting on ' + id + '.')
        if (key === 'classification') {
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
  if (!opening || !Object.keys(rules).length) return
  const catalog = applyCycleQuestions(master, rules)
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
  function check(field, siblings, owner) {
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
