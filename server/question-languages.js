import {
  wordingKeys as textKeys,
  localizedKeys as localizedProperties,
} from '../src/data/translation-text.js'
import { languages } from '../src/data/catalog.js'

export const questionLanguages = languages.filter(
  (language) => language.id !== 'en',
)
const supportedLocales = new Set(languages.map(({ id }) => id))
export function validateCatalogLanguages(catalog) {
  function visit(node) {
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (!value || typeof value !== 'object') continue
      if (localizedProperties.has(key)) {
        if (Object.keys(value).some((locale) => !supportedLocales.has(locale)))
          throw Object.assign(
            Error('Choose a supported language for ' + key + '.'),
            { status: 400 },
          )
      } else visit(value)
    }
  }
  visit(catalog)
}

export function missingQuestionTranslation(catalog, dictionaries) {
  function check(node, path) {
    if (
      node.active === false ||
      node.categoryEnabled === false ||
      node.sourceMode === 'backend'
    )
      return
    for (const key of textKeys) {
      const value = node[key]
      const english = typeof value === 'string' ? value : value?.en
      if (!english) continue
      if (typeof english !== 'string')
        return path + ' needs English text for ' + key + '.'
      const missing = questionLanguages.filter(
        ({ id }) =>
          !(typeof value?.[id] === 'string' && value[id].trim()) &&
          !(
            Object.hasOwn(dictionaries[id] || {}, english) &&
            dictionaries[id][english].trim()
          ),
      )
      if (missing.length)
        return (
          path +
          ' (' +
          key +
          ') needs translations in ' +
          missing.map((l) => l.english).join(', ') +
          '.'
        )
    }
    for (const child of [
      ...(node.fields || []),
      ...(node.options || []),
      ...(node.summaries || []),
    ]) {
      const issue = check(child, path + ' / ' + child.id)
      if (issue) return issue
    }
  }
  for (const section of catalog.sections) {
    if (section.active === false || section.categoryEnabled === false) continue
    const issue = check(section, section.id)
    if (issue) return issue
    for (const q of catalog.questions.filter((q) => q.section === section.id)) {
      const issue = check(q, q.id)
      if (issue) return issue
    }
  }
}

// Compare by stable item code so reordering choices does not move translations.
export function checkEnglishEdits(next, prior) {
  if (!next || typeof next !== 'object') return
  if (Array.isArray(next)) {
    const byId = new Map(
      (Array.isArray(prior) ? prior : []).map((item) => [item?.id, item]),
    )
    next.forEach((item, i) =>
      checkEnglishEdits(item, item?.id ? byId.get(item.id) : prior?.[i]),
    )
    return
  }
  for (const [key, value] of Object.entries(next)) {
    const old = prior?.[key]
    if (key === 'translationKey' && old !== value)
      throw Object.assign(
        Error('Translation references cannot be changed here.'),
        { status: 403 },
      )
    if (localizedProperties.has(key)) {
      for (const { id } of questionLanguages) {
        if (old?.[id] !== value?.[id])
          throw Object.assign(
            Error(
              'Only translators can change regional-language wording or its review status.',
            ),
            { status: 403 },
          )
      }
    } else checkEnglishEdits(value, old)
  }
  for (const key of localizedProperties) {
    if (
      !(key in next) &&
      questionLanguages.some(({ id }) => prior?.[key]?.[id] !== undefined)
    )
      throw Object.assign(
        Error('Keep the existing translations when editing English wording.'),
        { status: 403 },
      )
  }
}

export const translationGroups = [
  'sections',
  'questions',
  'indicators',
  'dataPoints',
]

// Keys come from the stored draft. Clients can submit text for those keys only.
export function wordingFields(item) {
  const result = []
  function visit(node, path, context) {
    for (const prop of [...textKeys, 'description']) {
      const value = node[prop]
      const english = typeof value === 'string' ? value : value?.en
      if (!english) continue
      result.push({
        key: JSON.stringify([...path, prop]),
        node,
        prop,
        english,
        context,
      })
    }
    for (const [group, caption] of [
      ['options', 'Answer choice'],
      ['fields', 'Part'],
      ['summaries', 'Summary'],
    ]) {
      for (const [i, child] of (node[group] || []).entries())
        visit(
          child,
          [...path, group, child.id ?? i],
          [context, caption + ' ' + (i + 1)].filter(Boolean).join(' · '),
        )
    }
  }
  visit(item, [], '')
  return result
}
