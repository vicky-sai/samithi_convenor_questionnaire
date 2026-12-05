import { languages } from '../src/data/catalog.js'

export const questionLanguages = languages.filter(
  (language) => language.id !== 'en',
)
const textKeys = [
  'label',
  'help',
  'subsection',
  'unknownLabel',
  'detailLabel',
  'totalLabel',
]

const supportedLocales = new Set(languages.map(({ id }) => id))
const localizedProperties = new Set([
  ...textKeys,
  'description',
  'translationStatus',
])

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
