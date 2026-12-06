import React, { useState } from 'react'
import { label } from './framework.js'
import {
  allowed,
  evidenceInputs,
  evaluateQuestion,
  operators,
  outcomes,
  ruleError,
  sections,
} from './data/question-assessment.js'

function Field({ name, children }) {
  return (
    <label className="fa-field">
      <span>{name}</span>
      {children}
    </label>
  )
}
function Select({ name, value, items, onChange }) {
  return (
    <Field name={name}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map(([key, title]) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </select>
    </Field>
  )
}
const methodFor = (i) =>
  i?.type === 'choice' ? 'direct' : i?.type === 'multi' ? 'multi' : 'value'
const methodNames = {
  direct: 'Direct response mapping',
  multi: 'Multiple-selection assessment',
  value: 'Value-based assessment',
}
function condition(input) {
  return {
    key: crypto.randomUUID(),
    input: input.key,
    op: allowed(input.type)[0],
    values: [],
    count: 1,
  }
}
function newRule(input) {
  const method = methodFor(input)
  return {
    primary: input.key,
    method,
    gateFailure: 'NF',
    mapping: [],
    findings: [],
    groups:
      method === 'direct'
        ? {}
        : { full: { join: 'all', min: 1, rows: [condition(input)] } },
  }
}
function Action({ children, click }) {
  return (
    <button type="button" className="fa-action" onClick={click}>
      {children}
    </button>
  )
}
function ConditionGroup({ name, group, inputs, primary, update }) {
  const inputChoices = inputs.map((i) => [i.key, i.name])
  const setRows = (rows) => update({ ...group, rows })
  return (
    <fieldset className="fa-stack fa-checks">
      <legend>{sections[name]}</legend>
      {!group ? (
        <Action
          click={() =>
            update({ join: 'all', min: 1, rows: [condition(primary)] })
          }
        >
          Add condition
        </Action>
      ) : (
        <>
          {group.rows.length > 1 && (
            <Select
              name="Match conditions"
              value={group.join}
              items={Object.entries({
                all: 'All',
                any: 'Any',
                minimum: 'At least N',
              })}
              onChange={(join) => update({ ...group, join })}
            />
          )}
          {group.join === 'minimum' && (
            <Field name="Minimum conditions">
              <input
                type="number"
                min="1"
                max={group.rows.length}
                value={group.min}
                onChange={(e) =>
                  update({ ...group, min: Number(e.target.value) })
                }
              />
            </Field>
          )}
          {group.rows.map((row, index) => {
            const input = inputs.find((i) => i.key === row.input)
            function change(next) {
              setRows(group.rows.map((r, i) => (i === index ? next : r)))
            }
            return (
              <div className="fa-stack qa-condition" key={index}>
                <div className="qa-pair">
                  <Select
                    name="Evidence"
                    value={row.input}
                    items={inputChoices}
                    onChange={(key) =>
                      change({
                        ...condition(inputs.find((i) => i.key === key)),
                        key: row.key,
                      })
                    }
                  />
                  <Select
                    name="Comparison"
                    value={row.op}
                    items={(input ? allowed(input.type) : []).map((k) => [
                      k,
                      operators[k],
                    ])}
                    onChange={(op) => change({ ...row, op, values: [] })}
                  />
                </div>
                {row.op !== 'na' &&
                  (['choice', 'multi'].includes(input?.type) ? (
                    <fieldset className="fa-checks">
                      <legend>Qualifying options</legend>
                      {input.options.map((o) => (
                        <label key={o.id} className="fa-tick">
                          <input
                            type="checkbox"
                            checked={row.values.includes(o.id)}
                            onChange={(e) =>
                              change({
                                ...row,
                                values: e.target.checked
                                  ? [...row.values, o.id]
                                  : row.values.filter((x) => x !== o.id),
                              })
                            }
                          />
                          {label(o.label)}
                        </label>
                      ))}
                    </fieldset>
                  ) : (
                    <div className="qa-pair">
                      {Array.from(
                        { length: row.op === 'between' ? 2 : 1 },
                        (_, i) => (
                          <Field
                            key={i}
                            name={
                              row.op === 'between'
                                ? i
                                  ? 'Upper bound'
                                  : 'Lower bound'
                                : 'Value'
                            }
                          >
                            <input
                              type={
                                input?.type === 'date'
                                  ? 'date'
                                  : ['number', 'decimal'].includes(input?.type)
                                    ? 'number'
                                    : 'text'
                              }
                              step="any"
                              value={row.values[i] ?? ''}
                              onChange={(e) => {
                                const values = [...row.values]
                                values[i] = e.target.value
                                change({ ...row, values })
                              }}
                            />
                          </Field>
                        ),
                      )}
                    </div>
                  ))}
                {['count', 'exact'].includes(row.op) && (
                  <Field name="Qualifying selection count">
                    <input
                      type="number"
                      min="0"
                      value={row.count}
                      onChange={(e) =>
                        change({ ...row, count: Number(e.target.value) })
                      }
                    />
                  </Field>
                )}
                <Action
                  click={() =>
                    group.rows.length === 1
                      ? update(null)
                      : setRows(group.rows.filter((_, i) => i !== index))
                  }
                >
                  Remove condition
                </Action>
              </div>
            )
          })}
          <Action click={() => setRows([...group.rows, condition(primary)])}>
            Add another condition
          </Action>
        </>
      )}
    </fieldset>
  )
}

function Simulator({ rule, inputs }) {
  const [values, setValues] = useState({})
  const keys = new Set([
    rule.primary,
    ...Object.values(rule.groups).flatMap((g) => g.rows.map((r) => r.input)),
  ])
  const result = evaluateQuestion(rule, inputs, values)
  return (
    <details className="fa-disclosure">
      <summary>Test this question</summary>
      <div className="fa-stack">
        <small>
          Try sample evidence here. A blank value tests missing evidence.
        </small>
        {inputs
          .filter((i) => keys.has(i.key))
          .map((i) => (
            <Field name={i.name} key={i.key}>
              {i.options?.length && ['choice', 'multi'].includes(i.type) ? (
                <select
                  multiple={i.type === 'multi'}
                  value={
                    values[i.key]?.notApplicable
                      ? i.type === 'multi'
                        ? []
                        : ''
                      : (values[i.key] ?? (i.type === 'multi' ? [] : ''))
                  }
                  onChange={(e) =>
                    setValues({
                      ...values,
                      [i.key]:
                        i.type === 'multi'
                          ? Array.from(e.target.selectedOptions, (o) => o.value)
                          : e.target.value,
                    })
                  }
                >
                  {i.type === 'choice' && (
                    <option value="">Missing evidence</option>
                  )}
                  {i.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {label(o.label)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={
                    i.type === 'date'
                      ? 'date'
                      : ['number', 'decimal'].includes(i.type)
                        ? 'number'
                        : 'text'
                  }
                  step="any"
                  value={
                    values[i.key]?.notApplicable ? '' : (values[i.key] ?? '')
                  }
                  onChange={(e) =>
                    setValues({ ...values, [i.key]: e.target.value })
                  }
                />
              )}
            </Field>
          ))}
        {inputs
          .filter((i) => keys.has(i.key) && i.field?.applicable)
          .map((i) => (
            <label key={i.key} className="fa-tick">
              <input
                type="checkbox"
                checked={Boolean(values[i.key]?.notApplicable)}
                onChange={(e) =>
                  setValues({
                    ...values,
                    [i.key]: e.target.checked
                      ? { notApplicable: true }
                      : undefined,
                  })
                }
              />
              Record {i.name} as not applicable
            </label>
          ))}
        <div aria-live="polite" className="fa-note">
          <strong>{outcomes[result.outcome] || 'Check configuration'}</strong>
          <p>{result.reason}</p>
          {result.trace.map((t) => (
            <div key={t.group + t.index}>
              {sections[t.group] || 'Option mapping'} ·{' '}
              {inputs.find((i) => i.key === t.input)?.name} ·{' '}
              {t.truth === null
                ? 'Unknown'
                : t.truth
                  ? 'Matched'
                  : 'Did not match'}
            </div>
          ))}
          {result.findings.map((f, i) => (
            <p key={i}>
              {[f.text, f.action, f.owner].filter(Boolean).join(' · ')}
            </p>
          ))}
        </div>
      </div>
    </details>
  )
}
export function QuestionAssessment({ owner, item, catalog, change }) {
  const inputs = evidenceInputs(owner, item, catalog),
    rule = item.assessmentRule
  const update = (assessmentRule) => change({ ...item, assessmentRule })
  const primary = inputs.find((i) => i.key === rule?.primary)
  if (!item.evaluationEnabled)
    return <p className="fa-note">Assessment is disabled for this question.</p>
  if (!inputs.length)
    return (
      <div className="fa-stack">
        <p className="fa-note">
          Select a field, linked response or data point under Evidence settings
          to configure fulfilment.
        </p>
        {rule && (
          <Action click={() => update(undefined)}>
            Clear fulfilment rules
          </Action>
        )}
      </div>
    )
  if (!rule)
    return (
      <Action click={() => update(newRule(inputs[0]))}>
        Configure fulfilment rules
      </Action>
    )
  function group(name, next) {
    const groups = { ...rule.groups }
    if (next) groups[name] = next
    else delete groups[name]
    update({ ...rule, groups })
  }
  const triggers = Object.entries(rule.groups).flatMap(([name, g]) =>
    g.rows.flatMap((r, i) =>
      r.key ? [[r.key, sections[name] + ' · condition ' + (i + 1)]] : [],
    ),
  )
  const error = ruleError(rule, inputs)
  return (
    <section className="fa-stack qa-editor">
      <h4>Question assessment</h4>
      <Select
        name="Primary evidence"
        value={rule.primary}
        items={[
          ...(!primary ? [['', 'Choose evidence']] : []),
          ...inputs.map((i) => [i.key, i.name]),
        ]}
        onChange={(key) => {
          const input = inputs.find((i) => i.key === key)
          if (!input) return
          const next = newRule(input)
          const groups = { ...next.groups }
          for (const name of ['applies', 'gate', 'conflict'])
            if (rule.groups[name]) groups[name] = rule.groups[name]
          update({
            ...next,
            groups,
            gateFailure: rule.gateFailure,
            findings: rule.findings,
          })
        }}
      />
      {primary && (
        <>
          <strong>{methodNames[rule.method]}</strong>
          <ConditionGroup
            name="applies"
            group={rule.groups.applies}
            {...{ inputs, primary }}
            update={(g) => group('applies', g)}
          />
          {rule.method === 'direct' &&
            primary.options.map((o) => (
              <Select
                key={o.id}
                name={label(o.label)}
                value={
                  rule.mapping.find((m) => m.option === o.id)?.outcome || ''
                }
                items={[
                  ['', 'Select an outcome'],
                  ...['F', 'PF', 'NF'].map((k) => [k, outcomes[k]]),
                ]}
                onChange={(outcome) =>
                  update({
                    ...rule,
                    mapping: [
                      ...rule.mapping.filter(
                        (m) =>
                          m.option !== o.id &&
                          primary.options.some((c) => c.id === m.option),
                      ),
                      { option: o.id, outcome },
                    ],
                  })
                }
              />
            ))}
          {(rule.method === 'direct'
            ? ['gate', 'conflict']
            : ['full', 'partial', 'gate', 'conflict']
          ).map((name) => (
            <ConditionGroup
              key={name}
              name={name}
              group={rule.groups[name]}
              {...{ inputs, primary }}
              update={(g) => group(name, g)}
            />
          ))}
          {rule.groups.gate && (
            <Select
              name="If additional conditions fail"
              value={rule.gateFailure}
              items={['NF', 'PF'].map((k) => [k, outcomes[k]])}
              onChange={(gateFailure) => update({ ...rule, gateFailure })}
            />
          )}
          {rule.method !== 'direct' && (
            <small>
              Full fulfilment is checked first. Known evidence that meets
              neither expectation is recorded as Not fulfilled.
            </small>
          )}
          <details className="fa-disclosure">
            <summary>Developmental findings</summary>
            <div className="fa-stack">
              {rule.findings.map((f, index) => {
                const set = (k, v) =>
                  update({
                    ...rule,
                    findings: rule.findings.map((a, i) =>
                      i === index ? { ...a, [k]: v } : a,
                    ),
                  })
                return (
                  <div className="fa-stack" key={index}>
                    <Select
                      name="Finding trigger"
                      value={f.condition || f.outcome}
                      items={[...Object.entries(outcomes), ...triggers]}
                      onChange={(v) =>
                        update({
                          ...rule,
                          findings: rule.findings.map((other, i) =>
                            i === index
                              ? {
                                  ...f,
                                  outcome: Object.hasOwn(outcomes, v)
                                    ? v
                                    : undefined,
                                  condition: Object.hasOwn(outcomes, v)
                                    ? undefined
                                    : v,
                                  matched: true,
                                }
                              : other,
                          ),
                        })
                      }
                    />
                    {f.condition && (
                      <Select
                        name="When the condition is"
                        value={f.matched ? 'yes' : 'no'}
                        items={[
                          ['yes', 'Satisfied'],
                          ['no', 'Not satisfied'],
                        ]}
                        onChange={(v) => set('matched', v === 'yes')}
                      />
                    )}
                    {[
                      ['text', 'Finding'],
                      ['action', 'Recommended action'],
                      ['owner', 'Responsibility'],
                    ].map(([k, title]) => (
                      <Field key={k} name={title}>
                        <input
                          value={f[k]}
                          maxLength={2000}
                          onChange={(e) => set(k, e.target.value)}
                        />
                      </Field>
                    ))}
                    <Action
                      click={() =>
                        update({
                          ...rule,
                          findings: rule.findings.filter((_, i) => i !== index),
                        })
                      }
                    >
                      Remove finding
                    </Action>
                  </div>
                )
              })}
              <Action
                click={() =>
                  update({
                    ...rule,
                    findings: [
                      ...rule.findings,
                      { outcome: 'NF', text: '', action: '', owner: '' },
                    ],
                  })
                }
              >
                Add finding
              </Action>
            </div>
          </details>
          {error ? (
            <p role="status" className="fa-note">
              {error}
            </p>
          ) : (
            <Simulator key={rule.primary} rule={rule} inputs={inputs} />
          )}
        </>
      )}
      <Action click={() => update(undefined)}>Clear fulfilment rules</Action>
    </section>
  )
}
