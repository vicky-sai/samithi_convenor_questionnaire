import React, { useState } from 'react'
import { fields, label } from './framework.js'
import { calculationError } from './data/record-calculation.js'
import { useConfirmation } from './Confirmation.jsx'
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
const typeNames = {
  choice: 'Single choice',
  multi: 'Multiple choice',
  text: 'Text',
  number: 'Whole number',
  decimal: 'Decimal number',
  date: 'Date',
}
const ruleHelp = {
  choice: 'Choose the outcome for each answer option.',
  multi: 'Choose which options qualify and how many must be selected.',
  date: 'Choose a date comparison or an inclusive date range.',
  text: 'Enter the exact text to compare. Matching is case-sensitive.',
  number: 'Set the number or inclusive range that fulfils the expectation.',
  decimal: 'Set the value or inclusive range that fulfils the expectation.',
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
    <fieldset className="qa-group fa-stack">
      <legend>{sections[name]}</legend>
      {!group ? (
        <Action
          click={() =>
            update({ join: 'all', min: 1, rows: [condition(primary)] })
          }
        >
          {name === 'partial' ? 'Add a partial expectation' : 'Add condition'}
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
                  {(inputs.length > 1 || !input) && (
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
                  )}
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
                {(name !== 'full' || group.rows.length > 1) && (
                  <Action
                    click={() =>
                      group.rows.length === 1
                        ? update(null)
                        : setRows(group.rows.filter((_, i) => i !== index))
                    }
                  >
                    Remove condition
                  </Action>
                )}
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
    <details className="fa-disclosure qa-test">
      <summary>Test this question</summary>
      <div className="fa-stack">
        <small>
          Try sample evidence here. A blank value tests missing evidence.
        </small>
        {inputs
          .filter((i) => keys.has(i.key))
          .map((i) =>
            i.type === 'multi' ? (
              <fieldset className="fa-checks" key={i.key}>
                <legend>{i.name}</legend>
                {i.options.map((o) => (
                  <label className="fa-tick" key={o.id}>
                    <input
                      type="checkbox"
                      checked={
                        Array.isArray(values[i.key]) &&
                        values[i.key].includes(o.id)
                      }
                      onChange={(e) => {
                        const choices = Array.isArray(values[i.key])
                          ? values[i.key]
                          : []
                        setValues({
                          ...values,
                          [i.key]: e.target.checked
                            ? [...choices, o.id]
                            : choices.filter((v) => v !== o.id),
                        })
                      }}
                    />
                    {label(o.label)}
                  </label>
                ))}
              </fieldset>
            ) : (
              <Field name={i.name} key={i.key}>
                {i.type === 'choice' ? (
                  <select
                    value={
                      values[i.key]?.notApplicable ? '' : (values[i.key] ?? '')
                    }
                    onChange={(e) =>
                      setValues({ ...values, [i.key]: e.target.value })
                    }
                  >
                    <option value="">Missing evidence</option>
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
            ),
          )}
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
export function QuestionAssessment({
  owner,
  item,
  catalog,
  change,
  editableEvidence = true,
  children,
}) {
  const ask = useConfirmation()
  const inputs = evidenceInputs(owner, item, catalog)
  const saved = item.assessmentRule
  // Show an empty editor without adding a rule just by opening the tab.
  const rule = saved || (inputs.length ? newRule(inputs[0]) : null)
  const primary = inputs.find((i) => i.key === rule?.primary)
  const update = (assessmentRule) => change({ ...item, assessmentRule })
  const recordSource = owner.type === 'records' || owner.allowAddRecords
  const ownFields =
    owner.type === 'group' && !recordSource
      ? fields(owner).filter((field) => Object.hasOwn(typeNames, field.type))
      : []
  const recordPoints =
    recordSource && editableEvidence
      ? (catalog.dataPoints || []).filter(
          (p) =>
            p.active !== false &&
            p.calculation?.question === owner.id &&
            !calculationError(p.calculation, catalog) &&
            !inputs.some((i) => i.key === 'p/' + p.id),
        )
      : []
  const compatible = primary && rule.method === methodFor(primary)

  async function selectPrimary(key, settings = item) {
    const available = evidenceInputs(owner, settings, catalog)
    const nextInput = available.find((i) => i.key === key)
    if (!nextInput) return
    const next = newRule(nextInput)
    if (saved) {
      if (
        !(await ask(
          'Change assessment evidence?',
          'Changing the evidence replaces the current mappings or expectations and removes findings tied to those conditions.',
          'Change evidence',
        ))
      )
        return
      for (const name of ['applies', 'gate', 'conflict'])
        if (saved.groups[name]) next.groups[name] = saved.groups[name]
      next.gateFailure = saved.gateFailure
      const retained = new Set(
        Object.values(next.groups).flatMap((g) => g.rows.map((row) => row.key)),
      )
      next.findings = saved.findings.filter(
        (f) => !f.condition || retained.has(f.condition),
      )
    }
    change({ ...settings, assessmentRule: next })
  }

  function group(name, next) {
    const groups = { ...rule.groups }
    if (next) groups[name] = next
    else delete groups[name]
    update({ ...rule, groups })
  }
  const triggers = Object.entries(rule?.groups || {}).flatMap(([name, g]) =>
    g.rows.flatMap((r, i) =>
      r.key ? [[r.key, sections[name] + ' · condition ' + (i + 1)]] : [],
    ),
  )
  const error = rule && ruleError(rule, inputs)
  const extraCount = ['applies', 'gate', 'conflict'].filter(
    (k) => rule?.groups[k],
  ).length
  const ownField = item.responseInput?.field
  const sourceNames = {
    confirmed: 'Confirmed response',
    original: 'Original source',
    manual: 'Manual response',
    derived: 'Calculated field',
  }
  const choices = [
    ...inputs.map((i) => [
      i.key,
      i.key === 'self'
        ? (sourceNames[i.source] || 'This question’s answer') +
          (ownField ? ' · ' + label(i.field.label) : '')
        : i.name,
    ]),
    ...recordPoints.map((p) => ['p/' + p.id, label(p.label)]),
  ]
  return (
    <section className="qa-editor fa-stack" aria-label="Question assessment">
      <section className="qa-source fa-stack">
        <h4>Evidence to assess</h4>
        {label(owner.label) && (
          <p className="qa-question">{label(owner.label)}</p>
        )}
        {editableEvidence && ownFields.length > 0 && (
          <Select
            name="Field from this response"
            value={ownField || ''}
            items={[
              ['', 'Choose a field'],
              ...ownFields.map((f) => [f.id, label(f.label)]),
            ]}
            onChange={(field) => {
              if (field)
                selectPrimary('self', {
                  ...item,
                  responseInput: { ...item.responseInput, active: true, field },
                })
            }}
          />
        )}
        {choices.length > 0 &&
          (choices.length > 1 || !primary ? (
            <Select
              name="Primary evidence"
              value={primary?.key || ''}
              items={[
                ...(!primary ? [['', 'Choose evidence']] : []),
                ...choices,
              ]}
              onChange={(key) => {
                if (!key) return
                const add = recordPoints.find((p) => 'p/' + p.id === key)
                selectPrimary(
                  key,
                  add
                    ? {
                        ...item,
                        dataPoints: [
                          ...new Set([...(item.dataPoints || []), add.id]),
                        ],
                      }
                    : item,
                )
              }}
            />
          ) : (
            <p className="qa-current">
              {choices[0][1]}{' '}
              <span>· {typeNames[primary.type] || primary.type}</span>
            </p>
          ))}
        {!choices.length && (
          <small>
            {recordSource
              ? 'Select a calculated data point for these records, such as a count, sum or percentage. You can create one under Data points.'
              : ownFields.length && editableEvidence
                ? 'Choose the field whose answer determines fulfilment.'
                : editableEvidence
                  ? 'Choose a linked response or data point to use as evidence.'
                  : 'Configure evidence for this question in the master framework.'}
          </small>
        )}
        {children && (
          <details className="qa-links">
            <summary>Evidence sources and linked responses</summary>
            {children}
          </details>
        )}
      </section>
      {compatible && (
        <>
          <section className="qa-expectations fa-stack">
            <h4>Fulfilment rules</h4>
            <p className="qa-help">
              {ruleHelp[primary.type] || 'Set the expectation for this value.'}
            </p>
            {rule.method === 'direct' ? (
              <div className="qa-mapping">
                <div className="qa-mapping-head" aria-hidden="true">
                  <span>Answer option</span>
                  <span>Outcome</span>
                </div>
                {primary.options.map((o) => (
                  <Select
                    key={o.id}
                    name={label(o.label)}
                    value={
                      rule.mapping.find((m) => m.option === o.id)?.outcome || ''
                    }
                    items={[
                      ['', 'Choose outcome'],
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
                          ...(outcome ? [{ option: o.id, outcome }] : []),
                        ],
                      })
                    }
                  />
                ))}
              </div>
            ) : (
              <>
                {['full', 'partial'].map((name) => (
                  <ConditionGroup
                    key={name}
                    name={name}
                    group={rule.groups[name]}
                    {...{ inputs, primary }}
                    update={(g) => group(name, g)}
                  />
                ))}
                <small>
                  When both expectations match, Fulfilled takes priority. If
                  known evidence meets neither, the outcome is Not fulfilled.
                </small>
              </>
            )}
            <details className="qa-links">
              <summary>
                Applicability and additional conditions
                {extraCount ? ' · ' + extraCount : ''}
              </summary>
              <div className="fa-stack">
                <small>
                  An applicability condition can give Not applicable. Missing or
                  conflicting evidence that prevents a decision gives Unable to
                  assess.
                </small>
                {['applies', 'conflict', 'gate'].map((name) => (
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
              </div>
            </details>
          </section>
          {error ? (
            <div className="qa-test-pending">
              <h4>Test this question</h4>
              <small role="status">{error}</small>
            </div>
          ) : (
            <Simulator key={rule.primary} {...{ rule, inputs }} />
          )}
          <details className="fa-disclosure">
            <summary>
              Developmental findings
              {rule.findings.length ? ' · ' + rule.findings.length : ''}
            </summary>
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
        </>
      )}
      {rule && primary && !compatible && (
        <div className="fa-note">
          The response type has changed.{' '}
          <Action click={() => selectPrimary(primary.key)}>
            Set up rules for this type
          </Action>
        </div>
      )}
      {saved && (
        <Action
          click={async () => {
            if (
              await ask(
                'Clear fulfilment rules?',
                'Remove this rule and its findings from the draft?',
                'Clear rules',
              )
            )
              update(undefined)
          }}
        >
          Clear fulfilment rules
        </Action>
      )}
    </section>
  )
}
