import { formatDay } from './cycle-stage.js'

export const cycleStatusLabel = (status) =>
  ({
    draft: 'Draft',
    open: 'In progress',
    closed: 'Completed',
    archived: 'Archived',
    prepared: 'Prepared',
  })[status] || status

// Today's date in India, YYYY-MM-DD.
export const indiaToday = (now = new Date()) =>
  new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10)

export function firstFutureDate(now = new Date()) {
  // India uses UTC+05:30 year-round. All four fields are calendar dates.
  return new Date(now.getTime() + (24 * 60 + 330) * 60_000)
    .toISOString()
    .slice(0, 10)
}

// The reporting period starts tomorrow or later. The submission window may open or close
// today: the opening day counts from 00:00 and the close date until midnight, India time.
const dayBefore = (date) => {
  const day = new Date(date + 'T00:00:00Z')
  day.setUTCDate(day.getUTCDate() - 1)
  return day.toISOString().slice(0, 10)
}

export function cycleDateIssue(
  cycle,
  previous,
  others,
  firstFuture = firstFutureDate(),
  partial = false,
) {
  const labels = {
    dateFrom: 'Date from',
    dateTo: 'Date to',
    opensOn: 'Opens on',
    closesOn: 'Closes on',
  }
  const windowFields = ['opensOn', 'closesOn']
  for (const [field, label] of Object.entries(labels)) {
    const date = cycle[field]
    const earliest = windowFields.includes(field) ? dayBefore(firstFuture) : firstFuture
    if (
      (date == null || date === '') &&
      (partial || windowFields.includes(field))
    )
      continue
    if (
      typeof date !== 'string' ||
      !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      return 'Enter a valid date for “' + label + '”.'
    if (
      date < earliest &&
      !(previous && previous.status !== 'draft' && date === previous[field])
    )
      return (
        '“' + label + '” must be ' + earliest + ' or later (India time).'
      )
  }
  if (cycle.dateFrom && cycle.dateTo && cycle.dateFrom > cycle.dateTo)
    return 'Date to must be on or after Date from.'
  if (cycle.opensOn && cycle.closesOn && cycle.opensOn > cycle.closesOn)
    return 'Closes on must be on or after Opens on.'
  if (!cycle.dateFrom || !cycle.dateTo) return ''
  const conflict = others.find(
    (other) =>
      (!cycle.id || other.id !== cycle.id) &&
      ['open', 'closed', 'archived'].includes(other.status) &&
      other.dateFrom <= cycle.dateTo &&
      other.dateTo >= cycle.dateFrom,
  )
  if (conflict)
    return (
      'The reporting period overlaps “' +
      conflict.name +
      '” (' +
      conflict.dateFrom +
      ' – ' +
      conflict.dateTo +
      '). Choose a different reporting period.'
    )
  return ''
}

// What changing an in-progress cycle's submission window means for convenors. A later
// close date is an extension and needs no warning; other changes to when they can submit do.
export function windowChangeWarnings(previous, next, today = indiaToday()) {
  const before = { opens: previous?.opensOn || '', closes: previous?.closesOn || '' }
  const after = { opens: next?.opensOn || '', closes: next?.closesOn || '' }
  const warnings = []
  if (before.closes && !after.closes)
    warnings.push('Without a close date, convenors can submit until the cycle is marked Completed, and question assessment cannot run until then.')
  else if (!before.closes && after.closes)
    warnings.push('Submissions will stop after ' + formatDay(after.closes) + '. Until now the cycle had no close date.')
  else if (after.closes < before.closes)
    warnings.push('Submissions will stop after ' + formatDay(after.closes) + ' instead of ' + formatDay(before.closes) + ', so convenors have less time.')
  const accepting = !before.opens || before.opens <= today
  if (after.opens > today && after.opens !== before.opens)
    warnings.push(accepting
      ? 'Convenors cannot enter or submit answers until ' + formatDay(after.opens) + '. Answers already saved are kept.'
      : 'Submissions will start on ' + formatDay(after.opens) + ' instead of ' + formatDay(before.opens) + '.')
  else if (!accepting && (!after.opens || after.opens <= today))
    warnings.push('Convenors can submit from today instead of ' + formatDay(before.opens) + '.')
  return warnings
}
