export const receiptActions = new Set([
  'submit',
  'publishConfig',
  'runQuestionAssessment',
  'runGradation',
  'captureOrganisation',
  'finalizeCapture',
  'generateSnapshot',
  'regenerateSnapshot',
  'applyCapture',
])

export function canonicalRequest(value) {
  return JSON.stringify(value, (_, item) => {
    if (item && typeof item === 'object' && !Array.isArray(item))
      return Object.fromEntries(
        Object.keys(item)
          .sort()
          .map((key) => [key, item[key]]),
      )
    return item
  })
}

// These operations identify one immutable source revision even across browser tabs.
export function versionedIntent(body) {
  if (
    !['submit', 'publishConfig'].includes(body.action) ||
    !Number.isSafeInteger(body.revision)
  )
    return null
  const { action, accessMode, unit, cycleId, id, editionId, revision } = body
  return { action, accessMode, unit, cycleId, id, editionId, revision }
}
