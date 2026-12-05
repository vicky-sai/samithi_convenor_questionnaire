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
