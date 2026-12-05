// These sections predate numbered IDs and use a shorter prefix in the questionnaire.
export function sectionAbbreviation(sectionId) {
  if (sectionId === 'profile') return 'PR'
  if (sectionId === 'reflections') return 'REF'
  return (sectionId || '').toUpperCase()
}

// Versioned numbers can change while responses and evidence links keep the entity ID.
export function displayCode(item) {
  return item.indicatorNumber
    ? sectionAbbreviation(item.section) + '-' + item.indicatorNumber
    : item.id
}

export function indicatorNumber(question) {
  if (question.indicatorNumber) return question.indicatorNumber
  const prefix = sectionAbbreviation(question.section) + '-'
  return question.id.startsWith(prefix) ? question.id.slice(prefix.length) : ''
}

export function questionId(section, number) {
  const match = /^(\d+)([a-z]?)$/i.exec(number.trim())
  if (!section || !match || /^0+$/.test(match[1])) return ''
  const digits = match[1].replace(/^0+/, '').padStart(2, '0')
  return sectionAbbreviation(section) + '-' + digits + match[2].toLowerCase()
}

export function suggestedNumber(section, codes) {
  let highest = 0n
  for (const id of codes) {
    const suffix = indicatorNumber({ section, id })
    const match = /^(\d+)[a-z]?$/i.exec(suffix)
    if (match && BigInt(match[1]) > highest) highest = BigInt(match[1])
  }
  return String(highest + 1n).padStart(2, '0')
}
