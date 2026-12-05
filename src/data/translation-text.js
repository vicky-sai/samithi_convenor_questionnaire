export const wordingKeys = [
  'label',
  'help',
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
      if (key === 'translationStatus') return undefined
      if (localizedKeys.has(key) && value && typeof value === 'object')
        return { en: value.en }
      return value
    }),
  )
}
