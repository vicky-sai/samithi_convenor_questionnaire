import { isDeepStrictEqual } from 'node:util'
import { englishCopy } from '../src/data/translation-text.js'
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

// Every wording that lacks a translation, and every translation waiting for approval, in the
// given languages, in the order the publish check reports them. English text that is not a
// string is reported too.
function* translationIssues(catalog, dictionaries, languages) {
  function* check(node, path) {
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
      if (typeof english !== 'string') {
        yield { kind: 'english', message: path + ' needs English text for ' + key + '.' }
        continue
      }
      const missing = languages.filter(
        ({ id }) =>
          !(typeof value?.[id] === 'string' && value[id].trim()) &&
          !(
            Object.hasOwn(dictionaries[id] || {}, english) &&
            dictionaries[id][english].trim()
          ),
      )
      if (missing.length)
        yield {
          kind: 'missing',
          phrase: english,
          message:
            path +
            ' (' +
            key +
            ') needs translations in ' +
            missing.map((l) => l.english).join(', ') +
            '.',
        }
    }
    for (const child of [
      ...(node.fields || []),
      ...(node.options || []),
      ...(node.summaries || []),
    ])
      yield* check(child, path + ' / ' + child.id)
  }
  for (const section of catalog.sections) {
    if (section.active === false || section.categoryEnabled === false) continue
    yield* check(section, section.id)
    for (const q of catalog.questions.filter((q) => q.section === section.id))
      yield* check(q, q.id)
  }
  const sections = new Set(
    catalog.sections
      .filter((s) => s.active !== false && s.categoryEnabled !== false)
      .map((s) => s.id),
  )
  // Sai Connect data point labels are not checked: respondents never see them, and
  // English is shown wherever one has no approved translation.
  for (const item of [
    ...catalog.sections,
    ...catalog.questions.filter((q) => sections.has(q.section)),
    ...(catalog.indicators || []).filter((i) => sections.has(i.section)),
  ]) {
    if (!item.reviewByPhrase) continue
    for (const field of wordingFields(item).filter((f) => f.active)) {
      const pending = languages.filter(({ id }) => {
        const status = item.reviewByPhrase[field.key]?.[id]
        return status && status !== 'approved'
      })
      if (pending.length)
        yield {
          kind: 'unapproved',
          phrase: item.id + ' ' + field.key,
          message:
            item.id +
            ' needs translation approval for “' +
            field.english +
            '” in ' +
            pending.map((l) => l.english).join(', ') +
            '.',
        }
    }
  }
}

// The first problem that stops publication, for the languages respondents can use (all
// regional languages unless given).
export function missingQuestionTranslation(catalog, dictionaries, languages = questionLanguages) {
  for (const issue of translationIssues(catalog, dictionaries, languages)) return issue.message
}

// How many phrases of a catalogue have no translation in one language, and how many
// translations wait for approval.
export function languageGaps(catalog, dictionaries, locale) {
  const language = questionLanguages.filter(({ id }) => id === locale)
  const missing = new Set(),
    unapproved = new Set()
  for (const issue of translationIssues(catalog, dictionaries, language)) {
    if (issue.kind === 'missing') missing.add(issue.phrase)
    if (issue.kind === 'unapproved') unapproved.add(issue.phrase)
  }
  return { missing: missing.size, unapproved: unapproved.size }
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
  if (!isDeepStrictEqual(next.reviewByPhrase, prior?.reviewByPhrase))
    throw Object.assign(Error('Use Translations to change a review status.'), {
      status: 403,
    })
  for (const [key, value] of Object.entries(next)) {
    const old = prior?.[key]
    if (key === 'reviewByPhrase') continue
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

// What framework editors change in a definition: everything except regional
// wording and review statuses, which translators change.
function editorView(value) {
  if (Array.isArray(value)) return value.map(editorView)
  if (!value || typeof value !== 'object') return value
  const view = {}
  for (const [key, item] of Object.entries(value)) {
    if (key === 'reviewByPhrase' || key === 'translationStatus') continue
    const shown = localizedProperties.has(key)
      ? typeof item === 'string'
        ? item
        : item?.en
      : editorView(item)
    if (shown !== undefined) view[key] = shown
  }
  return view
}

// True when an editor's copy of a definition still matches the saved one.
// Translations saved in the meantime are not a conflicting edit.
export const sameForEditors = (a, b) =>
  a !== undefined &&
  b !== undefined &&
  isDeepStrictEqual(editorView(a), editorView(b))

// An edit made on an older copy keeps the regional wording and review statuses
// saved since then, because only translators change them.
export function withLatestTranslations(edited, latest) {
  if (!edited || typeof edited !== 'object') return edited
  if (Array.isArray(edited)) {
    const list = Array.isArray(latest) ? latest : []
    const byId = new Map(list.map((item) => [item?.id, item]))
    return edited.map((item, i) =>
      withLatestTranslations(item, item?.id ? byId.get(item.id) : list[i]),
    )
  }
  const next = {}
  for (const [key, value] of Object.entries(edited)) {
    if (key === 'reviewByPhrase' || key === 'translationStatus') continue
    next[key] = localizedProperties.has(key)
      ? latestWording(value, latest?.[key])
      : withLatestTranslations(value, latest?.[key])
  }
  for (const key of ['reviewByPhrase', 'translationStatus'])
    if (latest?.[key] !== undefined) next[key] = structuredClone(latest[key])
  return next
}
function latestWording(value, latest) {
  const regional =
    latest && typeof latest === 'object'
      ? Object.entries(latest).filter(([locale]) => locale !== 'en')
      : []
  if (!value || typeof value !== 'object') {
    if (!regional.length || typeof value !== 'string') return value
  }
  const english = typeof value === 'string' ? value : value.en
  return {
    ...(english !== undefined && { en: english }),
    ...Object.fromEntries(regional),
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
  function visit(node, path, context, parentActive = true) {
    const active =
      parentActive &&
      node.active !== false &&
      node.categoryEnabled !== false &&
      node.sourceMode !== 'backend'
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
        active,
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
          active,
        )
    }
  }
  visit(item, [], '')
  return result
}

export function setPhraseStatus(item, key, locale, status) {
  item.reviewByPhrase ??= {}
  const reviews = (item.reviewByPhrase[key] ??= {})
  reviews[locale] = status
}

export function trackEnglishChanges(item, prior) {
  if (!prior) return
  const old = new Map(wordingFields(prior).map((f) => [f.key, f.english]))
  const current = wordingFields(item)
  for (const { key, english, node, prop } of current) {
    if (!old.has(key)) {
      for (const { id } of questionLanguages)
        if (item.translationStatus?.[id] || node[prop]?.[id])
          setPhraseStatus(item, key, id, 'draft')
      continue
    }
    if (old.get(key) === english) continue
    for (const { id } of questionLanguages)
      setPhraseStatus(item, key, id, 'changed')
    item.reviewByPhrase[key].previousEnglish = old.get(key)
  }
  if (item.reviewByPhrase) {
    const keys = new Set(current.map((f) => f.key))
    for (const key of Object.keys(item.reviewByPhrase))
      if (!keys.has(key)) delete item.reviewByPhrase[key]
  }
}

// Regional wording belongs to each framework version, including when the English question is shared.
export function sharedQuestion(item, prior) {
  if (!prior) {
    const next = structuredClone(item)
    delete next.categoryOverride
    return next
  }
  const next = englishCopy(item)
  const old = new Map(wordingFields(prior).map((f) => [f.key, f]))
  for (const { key, node, prop, english } of wordingFields(next)) {
    const field = old.get(key)
    const value = field?.node[prop]
    if (value && typeof value === 'object')
      node[prop] = { ...value, en: english }
  }
  // Activation, placement, source bindings and evaluation belong to the category.
  function preserveMapping(node, old) {
    if (!old) return
    for (const key of [
      'active',
      'categoryEnabled',
      'section',
      'indicator',
      'source',
      'sourceMode',
      'dataPoint',
      'fallback',
      'optionMap',
      'optionsSource',
      'when',
      'required',
      'readOnly',
    ]) {
      if (Object.hasOwn(old, key)) node[key] = structuredClone(old[key])
      else delete node[key]
    }
    for (const group of ['fields', 'options']) {
      const byId = new Map((old[group] || []).map((child) => [child.id, child]))
      for (const child of node[group] || [])
        preserveMapping(child, byId.get(child.id))
    }
  }
  preserveMapping(next, prior)
  if (prior.reviewByPhrase)
    next.reviewByPhrase = structuredClone(prior.reviewByPhrase)
  if (prior.translationStatus)
    next.translationStatus = { ...prior.translationStatus }
  return next
}
