import {
  applyCardEdit,
  assessmentSummary,
  bindSources,
  issue,
  matches,
  materialize,
  progress,
  sourceLocked,
  unitProfileConfirmed,
  unitProfileFields,
  visible,
} from './framework.js'
import { formCatalog, formView } from '../server/presentation.js'

// The convenor preview keeps its form in the browser window. Each step follows the
// server: a new form as newForm in server/fixtures.js starts it, and each edit as
// saveResponse in server/workspace.js applies it. Nothing is sent or stored.

export const previewUnit = {
  samithi: 'Sample Samithi',
  district: 'Sample district',
  state: 'Sample state',
  category: 'samithi',
}

export function startForm(catalog, source, unit) {
  const bound = bindSources(catalog, source)
  const answers = {}
  for (const q of bound.questions) {
    if (!matches(q.when, answers, source) || q.active === false) continue
    const v = materialize(q, undefined, source)
    if (v !== undefined && v !== null) answers[q.id] = v
  }
  const shown = new Set(visible(bound, answers, source).map((q) => q.id))
  for (const id of Object.keys(answers)) if (!shown.has(id)) delete answers[id]
  const at = new Date().toISOString()
  return {
    id: 'preview',
    unit: { ...unit },
    version: 'preview',
    source,
    answers,
    percent: progress(bound, answers, source).percent,
    confirmations: {},
    has_submitted: false,
    submitted_at: null,
    updated_at: at,
    history: [],
    audit: [],
    edits: {},
    skipped: [],
    revision: 0,
  }
}

// A question preview opens at its question, after the unit details a convenor confirms first.
export function confirmedForm(record) {
  return {
    ...record,
    confirmations: Object.fromEntries(unitProfileFields.map((field) => [field, true])),
  }
}

// Returns the next form, or throws the message the server would refuse the edit with.
export function previewEdit(record, catalog, action, id, value) {
  const f = structuredClone(record)
  const refuse = (message) => {
    throw Error(message)
  }
  if (action === 'confirm') {
    if (!unitProfileFields.includes(id) || typeof value !== 'boolean')
      refuse('Select a listed detail and confirm Yes or No.')
    f.confirmations[id] = value
  } else {
    if (!unitProfileConfirmed(f.confirmations, f.unit))
      refuse('Confirm Yes for all three unit details before continuing.')
    if (['answer', 'skip', 'clear'].includes(action)) {
      const q = visible(catalog, f.answers, f.source).find((item) => item.id === id)
      if (!q) refuse('This question is unavailable.')
      if (action === 'answer') {
        const problem = issue(q, materialize(q, value, f.source), f.source, f.answers, false, {
          answers: f.answers,
          questions: catalog.questions,
        })
        if (problem) refuse(problem)
      } else if (sourceLocked(q, f.source)) {
        refuse('This card is read-only.')
      }
      applyCardEdit(f, catalog, q, { action, id, value }, { actor: 'preview', at: new Date().toISOString() })
      f.percent = assessmentSummary(catalog, f).percent
    } else if (action === 'submit') {
      if (assessmentSummary(catalog, f).remaining.length)
        refuse('Complete the applicable questions before submitting.')
      f.has_submitted = true
      f.submitted_at = new Date().toISOString()
      f.submittedBy = 'Preview'
    } else refuse('Unknown action.')
  }
  f.updated_at = new Date().toISOString()
  f.revision++
  return f
}

// What the server sends a convenor's browser: the form catalogue and the form,
// with only the Sai Connect values its answers display.
export function convenorView(catalog, record) {
  const bound = bindSources(catalog, record.source)
  return { bound, catalog: formCatalog(bound), assessment: formView(record, bound) }
}

// The parts of a question that decide which Sai Connect data it reads.
export function sourceLinks(question) {
  const keys = ['dataPoint', 'source', 'sourceMode', 'optionsSource', 'rowSource', 'when']
  const pick = (item) =>
    item && typeof item === 'object'
      ? [Object.fromEntries(keys.filter((k) => item[k] !== undefined).map((k) => [k, item[k]])),
        (item.fields || []).map(pick)]
      : null
  return JSON.stringify(pick(question))
}

export function lastTwelveMonths(today = new Date()) {
  const iso = (d) => d.toISOString().slice(0, 10)
  const to = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))
  const from = new Date(to)
  from.setUTCFullYear(from.getUTCFullYear() - 1)
  from.setUTCDate(from.getUTCDate() + 1)
  return { from: iso(from), to: iso(to) }
}
