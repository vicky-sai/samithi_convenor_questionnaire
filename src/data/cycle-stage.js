// Where an assessment cycle is in its journey: set up, submissions, then question assessment,
// pillar gradation and overall gradation. Each assessment level must be complete before the
// next runs. Pillar and overall grades are drafts until finalised, pillar grades first. The
// cycle card shows the stage, each step's state and the one next step.

export const cycleSteps = [
  ['setup', 'Set up'],
  ['submissions', 'Submissions'],
  ['question', 'Question assessment'],
  ['pillar', 'Pillar gradation'],
  ['overall', 'Overall gradation'],
]
const levels = ['question', 'pillar', 'overall']
// The run that processes each level.
export const levelRuns = { question: 'question', pillar: 'PILLAR', overall: 'OVERALL' }

// 2027-02-01 → 1 Feb 2027
export function formatDay(date) {
  if (!date) return ''
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
export function formatRange(from, to) {
  if (!from || !to) return formatDay(from || to)
  if (from.slice(0, 4) !== to.slice(0, 4)) return formatDay(from) + ' – ' + formatDay(to)
  return formatDay(from).replace(/ \d{4}$/, '') + ' – ' + formatDay(to)
}
// The submission window. Without an opening date submissions start when the cycle is
// opened; without a close date they continue until the cycle is marked Completed.
export function formatWindow(opensOn, closesOn) {
  if (opensOn && closesOn) return formatRange(opensOn, closesOn)
  if (closesOn) return 'Until ' + formatDay(closesOn)
  return (opensOn ? 'From ' + formatDay(opensOn) : 'No dates') + ' · open until marked Completed'
}
// An instant, such as when grades were finalised, as its India date.
export const formatInstant = (iso) => (iso ? formatDay(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) : '')
// A convenor with no form started has nothing to fill in when none of their cycles accepts
// submissions: each is deactivated, closed, not yet open or outside its window, or there is
// none. They see that no questionnaire is active, not the chosen cycle's state. A form
// already started still shows its saved responses.
export const nothingToFill = (workspace, record) =>
  !record && !(workspace?.cycles || []).some((c) => c.writable)

const count = (n, one, many) => n.toLocaleString('en-IN') + ' ' + (n === 1 ? one : many)
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1)

// today is the India date, YYYY-MM-DD. Returns the stage (key, label, tone), the steps with
// their state (done, current, attention, upcoming or skipped) and caption, and the next step.
export function cycleStage(cycle, today) {
  const steps = Object.fromEntries(cycleSteps.map(([key, name]) => [key, { key, name, state: 'upcoming', caption: '' }]))
  const result = (key, label, tone, next) => ({ key, label, tone, steps: cycleSteps.map(([k]) => steps[k]), next })

  if (cycle.status === 'draft') {
    Object.assign(steps.setup, { state: 'current', caption: 'In progress' })
    return result('setup', 'Setting up', 'neutral', {
      text: 'Finish setting up the cycle, then open it for submissions.',
      action: { kind: 'edit', step: 0, label: 'Continue setup' },
    })
  }
  steps.setup.state = 'done'
  const closed = ['closed', 'archived'].includes(cycle.status) || Boolean(cycle.closesOn && cycle.closesOn < today)
  if (!closed) {
    const scheduled = Boolean(cycle.opensOn && cycle.opensOn > today)
    Object.assign(steps.submissions, {
      state: 'current',
      caption: scheduled ? 'Opens ' + formatDay(cycle.opensOn) : cycle.closesOn ? 'Until ' + formatDay(cycle.closesOn) : 'Open',
    })
    if (scheduled)
      return result('scheduled', 'Opens ' + formatDay(cycle.opensOn), 'info', {
        text: 'Convenors can submit from ' + formatDay(cycle.opensOn) + (cycle.closesOn ? ' to ' + formatDay(cycle.closesOn) : '') + '.',
      })
    return result('open', 'Open for submissions', 'info', {
      text: cycle.closesOn ? 'Convenors can submit until ' + formatDay(cycle.closesOn) + '.' : 'Convenors can submit.',
      action: { kind: 'track', label: 'View submissions' },
    })
  }
  Object.assign(steps.submissions, { state: 'done', caption: cycle.closesOn ? 'Closed ' + formatDay(cycle.closesOn) : 'Closed' })

  const p = cycle.progress
  if (!p?.submitted) {
    for (const k of levels) Object.assign(steps[k], { state: 'skipped', caption: 'Nothing to assess' })
    return result('empty', 'Closed · no submissions', 'neutral', {
      text: 'No unit submitted before the cycle closed, so there is nothing to assess.',
    })
  }
  const wait = (from) => levels.slice(levels.indexOf(from) + 1).forEach((k) => (steps[k].caption = 'Waiting'))
  const finality = cycle.finality
  const finalised = (k) => finality?.[k]?.finalisedAt || null
  const finalise = (k) => ({ kind: 'finalise', level: levelRuns[k], token: finality?.[k]?.token, label: 'Finalise ' + k + ' grades' })
  // Pillar grades can be finalised once pillar gradation is complete, while overall gradation goes on.
  const pillarReady = p.pillar.total > 0 && p.pillar.done >= p.pillar.total && !finalised('pillar')
  const atLevel = (stage) => {
    if (stage.key === 'overall' && pillarReady && !stage.next.secondary) stage.next.secondary = finalise('pillar')
    return stage
  }
  const levelStage = () => {
    for (const k of levels) {
      const level = p[k]
      const step = steps[k]
      const name = step.name
      const run = levelRuns[k]
      if (!level.total) {
        Object.assign(step, { state: 'attention', caption: 'No rules' })
        wait(k)
        return result(k, name + ' · needs rules', 'attention', {
          text: k === 'question'
            ? 'None of the submitted questionnaires has question assessment rules. Add rules to the cycle’s questions to assess them.'
            : 'No ' + lower(name) + ' rules apply to the submitted questionnaires. Give the cycle gradation rules to grade them.',
          action: k === 'question'
            ? { kind: 'edit', step: 1, label: 'Questions and settings' }
            : { kind: 'edit', step: 3, label: 'Gradation rules' },
        })
      }
      step.caption = level.done.toLocaleString('en-IN') + ' of ' + level.total.toLocaleString('en-IN')
      if (level.done >= level.total) {
        step.state = 'done'
        if (k !== 'question') step.caption += finalised(k) ? ' · Final' : ' · Draft'
        continue
      }
      wait(k)
      if (level.failed) step.caption += ' · ' + level.failed.toLocaleString('en-IN') + ' set aside'
      const waiting = level.total - level.done - level.failed
      const verb = k === 'question' ? 'assess' : 'grade'
      if (waiting > 0) {
        step.state = level.failed ? 'attention' : 'current'
        return result(k, name, level.failed ? 'attention' : 'active', {
          text: count(waiting, 'submitted revision', 'submitted revisions') + ' to ' + verb +
            (level.failed ? ', and ' + count(level.failed, 'set aside', 'set aside') + ' after failing.' : '.'),
          action: { kind: 'run', level: run, label: 'Run ' + lower(name) },
          ...(level.failed && { secondary: { kind: 'retry', level: run, label: 'Retry ' + count(level.failed, 'set aside', 'set aside') } }),
        })
      }
      // Only set-aside revisions remain: the next level waits for their retry.
      step.state = 'attention'
      const after = k === 'overall' ? 'The cycle is fully graded once they are.' : levels[levels.indexOf(k) + 1] === 'pillar'
        ? 'Pillar gradation waits until they are assessed.' : 'Overall gradation waits until they are graded.'
      return result(k, name + ' · ' + level.failed.toLocaleString('en-IN') + ' set aside', 'attention', {
        text: count(level.failed, 'submitted revision was', 'submitted revisions were') +
          ' set aside after failing. The reason is recorded with each run; retry once the cause is fixed. ' + after,
        action: { kind: 'retry', level: run, label: 'Retry set-aside revisions' },
      })
    }
    return null
  }
  const stage = levelStage()
  if (stage) return atLevel(stage)
  const left = p.question.unruled + p.pillar.unruled + p.overall.unruled
  const leftOut = left ? ' ' + count(left, 'submitted questionnaire was', 'submitted questionnaires were') + ' left out for lack of rules; see Details.' : ''
  if (!finalised('pillar'))
    return result('finalise', 'Graded · draft', 'active', {
      text: 'Pillar and overall grades are drafts that only admins see. Review them, then finalise the pillar grades and the overall grades to release them.' + leftOut,
      action: finalise('pillar'),
    })
  if (!finalised('overall'))
    return result('finalise', 'Graded · overall draft', 'active', {
      text: 'Pillar grades are final since ' + formatInstant(finalised('pillar')) + '. Overall grades are drafts that only admins see; finalise them to release them.' + leftOut,
      action: finalise('overall'),
    })
  return result('graded', 'Graded · final', 'success', {
    text: 'Pillar and overall grades are final since ' + formatInstant(finalised('overall')) + ', and Sai viewers see them where Settings show grades.' + leftOut,
    action: { kind: 'track', label: 'View submissions' },
  })
}
