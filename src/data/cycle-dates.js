export const cycleStatusLabel = (status) =>
  ({
    draft: 'Draft',
    open: 'In progress',
    closed: 'Completed',
    archived: 'Archived',
    prepared: 'Prepared',
  })[status] || status

export function firstFutureDate(now = new Date()) {
  // India uses UTC+05:30 year-round. All four fields are calendar dates.
  return new Date(now.getTime() + (24 * 60 + 330) * 60_000)
    .toISOString()
    .slice(0, 10)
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
  for (const [field, label] of Object.entries(labels)) {
    const date = cycle[field]
    if (
      (date == null || date === '') &&
      (partial || field === 'opensOn' || field === 'closesOn')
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
      date < firstFuture &&
      !(previous && previous.status !== 'draft' && date === previous[field])
    )
      return (
        '“' + label + '” must be ' + firstFuture + ' or later (India time).'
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
