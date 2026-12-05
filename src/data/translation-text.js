export const wordingKeys = [
  'label',
  'help',
  'instructions',
  'subsection',
  'unknownLabel',
  'detailLabel',
  'totalLabel',
]
export const localizedKeys = new Set([
  ...wordingKeys,
  'description',
  'translationStatus',
])

// A newly copied item starts with its English original. Translators own regional drafts.
export function englishCopy(item) {
  return JSON.parse(
    JSON.stringify(item, (key, value) => {
      if (
        ['translationStatus', 'reviewByPhrase', 'categoryOverride'].includes(
          key,
        )
      )
        return undefined
      if (localizedKeys.has(key) && value && typeof value === 'object')
        return { en: value.en }
      return value
    }),
  )
}
