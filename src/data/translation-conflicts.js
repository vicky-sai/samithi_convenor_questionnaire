// After another session saves the same edition, keep a translator's unsaved
// work against the latest wording. A phrase is marked when the other session
// changed its saved text or status. Typed text is kept; a review mark is kept
// only when its phrase is unchanged, because it applies to the wording it was
// given for. Typed text that now matches the saved wording is no longer a change.
export function keepUnsavedWork({ before, after, changes, reviews }) {
  const phrases = (list) =>
    new Map(list.items.flatMap((i) => i.fields.map((f) => [f.key, f])))
  const previous = phrases(before),
    latest = phrases(after)
  const changedElsewhere = (key) => {
    const old = previous.get(key),
      now = latest.get(key)
    return !old || now.text !== old.text || now.status !== old.status
  }
  const kept = { changes: {}, reviews: {}, conflicts: {}, removed: 0 }
  for (const [key, text] of Object.entries(changes)) {
    const now = latest.get(key)
    if (!now) kept.removed++
    else if (now.text !== text) {
      kept.changes[key] = text
      if (changedElsewhere(key)) kept.conflicts[key] = now
    }
  }
  for (const [key, status] of Object.entries(reviews)) {
    if (!latest.has(key)) continue
    if (changedElsewhere(key)) kept.conflicts[key] = latest.get(key)
    else kept.reviews[key] = status
  }
  return kept
}
