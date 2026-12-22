// One assessment cycle in the cycle list. The card shows what matters at a glance: the stage
// the cycle is at, its steps from set-up to overall gradation, the one next step, and how many
// units have submitted. Dates, coverage, counts by level and question versions are in Details.
import React, { useEffect, useRef } from 'react'
import { Check } from 'lucide-react'
import { CycleStats } from './SubmissionHistory.jsx'
import { cycleStage, formatInstant, formatRange, formatWindow } from './data/cycle-stage.js'
import { levelCount, levelLabel, levelNoun } from './data/admin-levels.js'
import { cycleLanguageIds } from './data/settings.js'
import { languageNames } from './CycleLanguages.jsx'

const progressKeys = { question: 'question', PILLAR: 'pillar', OVERALL: 'overall' }
const runVerbs = { question: 'Assessing', PILLAR: 'Grading pillars', OVERALL: 'Grading overall' }
const number = (n) => Number(n || 0).toLocaleString('en-IN')
const stepWords = { done: 'complete', current: 'current step', attention: 'needs attention', upcoming: 'not started', skipped: 'not needed' }

// A run in progress: how far it has got, with a way to stop after the current batch.
export function RunProgress({ run, onStop }) {
  const done = run.total == null ? null : Math.min(run.total, run.startDone + run.processed)
  return (
    <div className="cy-run" role="status" aria-live="polite">
      <span>
        {runVerbs[run.kind]}… {done == null ? number(run.processed) + ' processed' : number(done) + ' of ' + number(run.total)}
        {run.failed > 0 && ' · ' + number(run.failed) + ' set aside'}
      </span>
      {done != null && run.total > 0 && <progress max={run.total} value={done} aria-label="Progress" />}
      <button type="button" className="st-link" disabled={run.stopping} onClick={onStop}>
        {run.stopping ? 'Stopping…' : 'Stop'}
      </button>
    </div>
  )
}
// The level a run of this kind processes, for its starting count.
export const runLevel = (cycle, kind) => cycle.progress?.[progressKeys[kind]]

function unitCount(count, singular, plural) {
  return number(count) + ' ' + (count === 1 ? singular : plural)
}
function Coverage({ cycle }) {
  const { captureName, samithis, mandalis, states, districts, participants } = cycle.organisationCoverage || {}
  const level = cycle.level || 'unit'
  // A district, state or national cycle counts the bodies it covers.
  const total = level === 'unit' ? (samithis || 0) + (mandalis || 0) : participants || 0
  const counts = level === 'unit'
    ? [unitCount(total, 'unit', 'units'), unitCount(samithis || 0, 'Samithi', 'Samithis'), unitCount(mandalis || 0, 'Bhajan Mandali', 'Bhajan Mandalis')]
    : [levelCount(level, total)]
  if (level === 'unit' && (states || districts)) counts.push(unitCount(states, 'state', 'states'), unitCount(districts, 'district', 'districts'))
  return (
    <>
      <div>
        <dt>Linked snapshot</dt>
        <dd>{captureName || (cycle.captureId ? 'Snapshot ' + cycle.captureId : 'No linked snapshot')}</dd>
      </div>
      <div>
        <dt>Organisational coverage</dt>
        <dd>{total ? counts.join(' · ') : 'No ' + levelNoun(level, 0) + ' selected'}</dd>
      </div>
    </>
  )
}

function Versions({ cycle, frameworks }) {
  return frameworks
    .filter((f) => (f.level || 'unit') === (cycle.level || 'unit'))
    .map((f) => {
      const version = cycle.bindings[f.id]
      if (!version) return <li key={f.id}>{f.label} · Not included</li>
      const sections = cycle.coverage?.[f.id] || []
      const included = sections.reduce((n, s) => n + s.included, 0)
      const total = sections.reduce((n, s) => n + s.total, 0)
      return (
        <li key={f.id}>
          <details>
            <summary>
              {f.label} · Version {version} · {included} of {total} questions · {sections.filter((s) => s.included).length} of {sections.length}{' '}
              sections and pillars
            </summary>
            <ul>
              {sections.map((s, i) => (
                <li key={i}>
                  {s.section} · {s.included} of {s.total} questions
                </li>
              ))}
            </ul>
          </details>
        </li>
      )
    })
}

// Counts behind each assessment level: what it applies to, done, set aside, queued, no rules.
// Pillar and overall grades are drafts until finalised.
const gradeState = (level, finality) =>
  finality?.finalisedAt ? 'Final · ' + formatInstant(finality.finalisedAt) : level.done ? 'Draft' : '—'

function LevelCounts({ progress, finality }) {
  return (
    <table className="st-stats cy-levels">
      <caption className="cy-sr">Assessment progress by level</caption>
      <thead>
        <tr>
          <th scope="col">Level</th>
          <th scope="col">Applies to</th>
          <th scope="col">Done</th>
          <th scope="col">Set aside</th>
          <th scope="col">Queued</th>
          <th scope="col">No rules</th>
          <th scope="col">Grades</th>
        </tr>
      </thead>
      <tbody>
        {[['question', 'Question assessment'], ['pillar', 'Pillar gradation'], ['overall', 'Overall gradation']].map(([k, name]) => (
          <tr key={k}>
            <th scope="row">{name}</th>
            <td>{number(progress[k].total)}</td>
            <td>{number(progress[k].done)}</td>
            <td>{number(progress[k].failed)}</td>
            <td>{number(progress[k].queued)}</td>
            <td>{number(progress[k].unruled)}</td>
            <td>{k === 'question' ? '—' : gradeState(progress[k], finality?.[k])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// Further actions, folded into a menu so the card leads with the next step.
function MoreMenu({ id, name, items }) {
  const menu = useRef(null)
  const summary = useRef(null)
  useEffect(() => {
    const close = (e) => {
      if (!menu.current?.open) return
      if (e.type === 'keydown' ? e.key === 'Escape' : !menu.current.contains(e.target)) {
        menu.current.open = false
        if (e.type === 'keydown') summary.current?.focus()
      }
    }
    document.addEventListener('click', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  if (!items.length) return null
  return (
    <details className="cy-more" ref={menu}>
      <summary ref={summary} id={'cycle-more-' + id} className="fa-action" aria-label={'More actions for ' + name}>
        More
      </summary>
      <div className="cy-menu">
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            className={item.danger ? 'is-danger' : ''}
            disabled={item.disabled}
            onClick={() => {
              menu.current.open = false
              // Dialogs opened from here return focus to the menu button.
              summary.current?.focus()
              item.onClick()
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </details>
  )
}

export function CycleCard({ cycle: c, card, scoped, frameworks, today, can, busy, running, runBlocked, on }) {
  const stage = cycleStage(c, today)
  const deactivated = c.deactivated
  const next = deactivated
    ? {
        text: 'Deactivated. No submissions are accepted, and nothing is assessed or graded. Reactivate the cycle to continue.',
        action: { kind: 'activate', label: 'Reactivate' },
      }
    : stage.next
  const allowed = (a) =>
    a &&
    ({ run: can.run, retry: can.run, finalise: can.run, edit: can.edit, track: can.track, activate: can.publish }[a.kind] ? a : null)
  const primary = allowed(next.action)
  const secondary = allowed(next.secondary)
  const act = (a) => {
    if (a.kind === 'run' || a.kind === 'retry') on.run(a.level, a.kind === 'retry')
    else if (a.kind === 'finalise') on.finalise(a.level, a.token)
    else if (a.kind === 'edit') on.edit(a.step)
    else if (a.kind === 'track') on.track()
    else if (a.kind === 'activate') on.toggleActive()
  }
  const button = (a, accent) =>
    a && (
      <button
        type="button"
        className={'fa-action' + (accent ? ' accent' : '')}
        disabled={busy || (['run', 'retry', 'finalise'].includes(a.kind) && runBlocked)}
        onClick={() => act(a)}
      >
        {a.label}
      </button>
    )
  const open = c.status === 'open'
  const more = [
    { label: 'Unit coverage', onClick: () => on.edit(2) },
    can.configure && open && c.closesOn && { label: 'Extend close date', onClick: on.extend, disabled: busy },
    can.configure && c.status !== 'archived' && { label: 'Languages', onClick: on.languages, disabled: busy },
    can.publish && c.id !== 'initial' && open && !deactivated && { label: 'Add questions from draft', onClick: on.add, disabled: busy },
    can.publish && c.id !== 'initial' && open && !deactivated && { label: 'Apply translation fixes from draft', onClick: on.fixes, disabled: busy },
    can.publish && c.id !== 'initial' && open && !deactivated && { label: 'Add an answer option', onClick: on.option, disabled: busy },
    can.publish && c.id !== 'initial' && open && !deactivated && { label: 'Reorder answer options', onClick: on.order, disabled: busy },
    can.publish && c.id !== 'initial' && open && !deactivated && { label: 'Change answer limits', onClick: on.limits, disabled: busy },
    // Final grades go back to draft with a reason; pillar grades take the overall grades with them.
    can.run && !deactivated && c.finality?.pillar.finalisedAt && { label: 'Reopen pillar grades', onClick: () => on.reopen('PILLAR'), disabled: busy || runBlocked },
    can.run && !deactivated && c.finality?.overall.finalisedAt && { label: 'Reopen overall grades', onClick: () => on.reopen('OVERALL'), disabled: busy || runBlocked },
    can.publish && c.id !== 'initial' && c.status !== 'draft' && !deactivated && { label: 'Deactivate', onClick: on.toggleActive, danger: true, disabled: busy },
  ].filter(Boolean)
  const totals = card
    ? Object.values(card.categories || {}).reduce((t, x) => ({ required: t.required + x.required, submitted: t.submitted + x.submitted }), { required: 0, submitted: 0 })
    : null
  const percent = totals?.required ? (100 * totals.submitted) / totals.required : 0
  const scopeText = (c.level || 'unit') === 'unit'
    ? frameworks.filter((f) => (f.level || 'unit') === 'unit' && c.bindings[f.id]).map((f) => f.label).join(' · ') || levelLabel('unit')
    : levelLabel(c.level) + ' level'
  const currentStep = { scheduled: 'submissions', open: 'submissions', empty: null, finalise: null, graded: null }[stage.key] ?? stage.key
  return (
    <article className={'cy-card cy-tone-' + (deactivated ? 'muted' : stage.tone) + (deactivated ? ' is-deactivated' : '')} aria-label={c.name}>
      <header className="cy-head">
        <div className="cy-title">
          <div className="cy-title-line">
            <h3>{c.name}</h3>
            <span className="cy-stage">{stage.label}</span>
            {c.status === 'archived' && <span className="cy-tag">Archived</span>}
            {deactivated && <span className="cy-tag is-danger">Deactivated</span>}
          </div>
          <p className="cy-meta">
            {formatRange(c.dateFrom, c.dateTo)} · {scopeText}
          </p>
        </div>
        <div className="cy-head-actions">
          {can.track && primary?.kind !== 'track' && (
            <button type="button" className="fa-action" onClick={on.track}>
              View submissions
            </button>
          )}
          {can.edit && (
            <button id={'cycle-edit-' + c.id} type="button" className="fa-action" aria-label={'Edit ' + c.name} onClick={() => on.edit(0)}>
              Edit
            </button>
          )}
          <MoreMenu id={c.id} name={c.name} items={more} />
        </div>
      </header>

      <ol className="cy-steps" aria-label="Cycle stages">
        {stage.steps.map((s, i) => (
          <li key={s.key} className={'cy-step is-' + s.state} aria-current={s.key === currentStep ? 'step' : undefined}>
            <span className="cy-dot" aria-hidden="true">
              {s.state === 'done' ? <Check size={15} strokeWidth={3} /> : s.state === 'attention' ? '!' : i + 1}
            </span>
            <span className="cy-step-name">{s.name}</span>
            {s.caption && <small>{s.caption}</small>}
            <span className="cy-sr"> · {stepWords[s.state]}</span>
          </li>
        ))}
      </ol>

      <div className="cy-next">
        <div className="cy-next-text">
          <span className="cy-next-label">{deactivated ? 'Paused' : stage.key === 'graded' ? 'Complete' : 'Next step'}</span>
          <p>{next.text}</p>
        </div>
        {running ? (
          <RunProgress run={running} onStop={on.stop} />
        ) : (
          (primary || secondary) && (
            <div className="cy-next-actions">
              {button(primary, true)}
              {button(secondary, false)}
            </div>
          )
        )}
      </div>

      {totals ? (
        <div className="cy-submissions">
          <span className="cy-submissions-label">Submissions</span>
          <span className="cy-bar" aria-hidden="true">
            <span style={{ inlineSize: Math.min(100, percent) + '%' }} />
          </span>
          <span className="cy-submissions-count">
            <strong>{number(totals.submitted)}</strong> of {number(totals.required)} · {percent > 0 && percent < 10 ? percent.toFixed(1) : Math.round(percent)}%
          </span>
        </div>
      ) : (
        scoped && c.status !== 'draft' && <p className="cy-meta">Not in your submission scope.</p>
      )}

      <details className="cy-details">
        <summary>Details</summary>
        <div className="cy-details-body">
          <dl className="cy-facts">
            <div>
              <dt>Reporting period</dt>
              <dd>{formatRange(c.dateFrom, c.dateTo)}</dd>
            </div>
            <div>
              <dt>Submission window</dt>
              <dd>{formatWindow(c.opensOn, c.closesOn)}</dd>
            </div>
            <Coverage cycle={c} />
            <div>
              <dt>Languages</dt>
              <dd>{c.languages ? languageNames(cycleLanguageIds(c.languages)) : 'As in Settings'}</dd>
            </div>
          </dl>
          {card && !deactivated && (
            <section>
              <h4>Submissions by category</h4>
              <CycleStats categories={card.categories} />
            </section>
          )}
          {c.progress && (
            <section>
              <h4>Assessment and gradation</h4>
              <LevelCounts progress={c.progress} finality={c.finality} />
            </section>
          )}
          <section>
            <h4>Questionnaire versions</h4>
            <ul className="cy-versions">
              <Versions cycle={c} frameworks={frameworks} />
            </ul>
          </section>
          {deactivated && (
            <p className="cy-meta">Submissions already made stay viewable, read-only, and are left out of assessment and progress figures.</p>
          )}
        </div>
      </details>
    </article>
  )
}
