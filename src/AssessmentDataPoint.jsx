import React from 'react'
import { label, fields, options } from './framework.js'
import {
  aggregateLabels,
  hasRequiredRoster,
  recordsQuestions,
} from './data/record-calculation.js'

export function AssessmentDataPoint({ item, catalog, change }) {
  const spec = item.calculation
  const questions = recordsQuestions(catalog)
  const q = questions.find((q) => q.id === spec?.question)
  const children = q ? fields(q) : []
  const filter = children.find((f) => f.id === spec?.filter)
  const set = (patch) => change({ ...item, calculation: { ...spec, ...patch } })
  function select(name, value, list, onChange) {
    return (
      <label className="fa-field">
        <span>{name}</span>
        <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select…</option>
          {list.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <>
      <label className="fa-field">
        <span>Data point source</span>
        <select
          value={spec ? 'records' : 'connect'}
          onChange={(e) =>
            change(
              e.target.value === 'records'
                ? {
                    ...item,
                    path: 'assessment.' + item.id,
                    dataType: 'decimal',
                    calculation: {
                      question: '',
                      operation: 'count',
                      field: '',
                      filter: '',
                      option: '',
                    },
                  }
                : { ...item, path: '', calculation: undefined },
            )
          }
        >
          <option value="connect">Sai Connect</option>
          <option value="records">Calculate from submitted records</option>
        </select>
      </label>
      {spec && (
        <>
          {select(
            'Repeatable question',
            spec.question,
            questions.map((q) => [q.id, label(q.label)]),
            (question) =>
              set({
                question,
                field: '',
                filter: '',
                option: '',
                ...(spec.operation === 'rosterPercentage' &&
                  !hasRequiredRoster(
                    questions.find((q) => q.id === question),
                  ) && { operation: 'count' }),
              }),
          )}
          {select(
            'Calculation',
            spec.operation,
            Object.entries(aggregateLabels).filter(
              ([op]) => op !== 'rosterPercentage' || hasRequiredRoster(q),
            ),
            (operation) => set({ operation }),
          )}
          {spec.operation === 'rosterPercentage' && (
            <small>
              Each configured entry counts once. A missing entry or unanswered
              status makes the result unavailable.
            </small>
          )}
          {['sum', 'average'].includes(spec.operation) &&
            select(
              'Numeric field',
              spec.field,
              children
                .filter((f) => ['number', 'decimal'].includes(f.type))
                .map((f) => [f.id, label(f.label)]),
              (field) => set({ field }),
            )}
          {select(
            ['percentage', 'rosterPercentage'].includes(spec.operation)
              ? 'Count records matching'
              : 'Filter records (optional)',
            spec.filter,
            children
              .filter((f) => ['choice', 'multi'].includes(f.type))
              .map((f) => [f.id, label(f.label)]),
            (filter) => set({ filter, option: '' }),
          )}
          {filter &&
            select(
              'Matching option',
              spec.option,
              options(filter).map((o) => [o.id, label(o.label)]),
              (option) => set({ option }),
            )}
        </>
      )}
    </>
  )
}
