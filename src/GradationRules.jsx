// Rule builder for pillar and overall gradation: pillar settings, a rule per grade in
// execution priority order, findings, and a simulator. Used for master defaults and cycles.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  conditionProblem,
  conditionText,
  connectors,
  configIssues,
  defaultRulePillars,
  emptyGroups,
  evaluateSet,
  fallbacks,
  gradeNames,
  gradeOrder,
  gradeOrders,
  grades,
  indicatorScopes,
  operatorSymbols,
  operatorsFor,
  outcomeNames,
  overallContext,
  parameters,
  parametersFor,
  pillarContext,
  resultCodes,
  ruleGroups,
  setErrors,
  statuses,
} from './data/gradation.js'

function Field({ name, children }) {
  return (
    <label className="fa-field">
      <span>{name}</span>
      {children}
    </label>
  )
}
function Select({ name, value, items, onChange, disabled }) {
  return (
    <Field name={name}>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {items.map(([key, title]) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </select>
    </Field>
  )
}
function Action({ children, click, disabled }) {
  return (
    <button type="button" className="fa-action" disabled={disabled} onClick={click}>
      {children}
    </button>
  )
}

const memberNames = (parameter) =>
  parameters[parameter].population === 'pillars' ? gradeNames : outcomeNames
const newKey = () => 'c-' + crypto.randomUUID()

// A condition with the usual starting values of its parameter.
function newCondition(parameter, level, scope, setPillar, key = newKey()) {
  const p = parameters[parameter]
  const indicators = p.population === 'indicators' || p.subject === 'indicator'
  const firstIndicator = () => {
    const pool = level === 'PILLAR'
      ? scope.pillars.find((x) => x.id === setPillar)?.indicators || []
      : scope.indicators.filter((i) => i.direct).map((i) => i.id)
    return pool[0] ?? null
  }
  const starts = {
    allMeet: { members: ['F'], operator: 'eq', value: true },
    countMeet: { members: ['F'], operator: 'ge', value: 1 },
    percentMeet: { members: ['F'], operator: 'ge', value: 80 },
    completeness: { operator: 'ge', value: 100 },
    indicatorOutcome: { subject: firstIndicator(), operator: 'eq', value: 'F' },
    pillarGrade: {
      subject: scope.pillars.find((x) => x.graded && x.includeInOverall)?.id ?? null,
      operator: 'eq',
      value: 'A',
    },
    pillarsAll: { members: ['A', 'B'], operator: 'eq', value: true },
    pillarsCount: { members: ['A'], operator: 'ge', value: 1 },
    pillarsPercent: { members: ['A'], operator: 'ge', value: 50 },
  }
  return {
    key,
    parameter,
    scope: indicators ? (level === 'PILLAR' ? 'pillar' : 'direct') : null,
    classification: null,
    critical: false,
    subject: null,
    members: [],
    empty: 'unknown',
    ...starts[parameter],
  }
}
const newRule = (grade, priority, level, scope, setPillar) => ({
  grade,
  priority,
  join: 'all',
  min: null,
  conditions: [newCondition(level === 'PILLAR' ? 'percentMeet' : 'pillarsCount', level, scope, setPillar)],
})
const newSet = (level, pillar = null) => ({ level, pillar, fallback: 'NONE', rules: [], guidance: [] })

function ConditionRow({ condition: c, level, scope, setPillar, change, editable }) {
  const p = parameters[c.parameter]
  const names = memberNames(c.parameter)
  const indicatorPool =
    level === 'PILLAR'
      ? scope.indicators.filter((i) => scope.pillars.find((x) => x.id === setPillar)?.indicators.includes(i.id))
      : scope.indicators.filter((i) => (c.scope === 'all' ? i.inPillar || i.direct : i.direct))
  const update = (patch) => change({ ...c, ...patch })
  return (
    <div className="fa-stack">
      <div className="qa-pair">
        <Select
          name="Evaluation parameter"
          value={c.parameter}
          disabled={!editable}
          items={parametersFor(level)
            .filter((k) => k === c.parameter || !(level === 'PILLAR' && setPillar == null && k === 'indicatorOutcome'))
            .map((k) => [k, parameters[k].name])}
          onChange={(parameter) => change(newCondition(parameter, level, scope, setPillar, c.key))}
        />
        {level === 'OVERALL' && (p.population === 'indicators' || p.subject === 'indicator') && (
          <Select
            name="Indicators counted"
            value={c.scope}
            disabled={!editable}
            items={['direct', 'all'].map((k) => [k, indicatorScopes[k]])}
            onChange={(scope) => update({ scope })}
          />
        )}
        {p.population === 'indicators' && (
          <Select
            name="Classification"
            value={c.classification ?? ''}
            disabled={!editable}
            items={[['', 'All classifications'], ...scope.classes.map((x) => [x.code, x.name])]}
            onChange={(v) => update({ classification: v || null })}
          />
        )}
        {p.subject === 'indicator' && (
          <Select
            name="Indicator"
            value={c.subject ?? ''}
            disabled={!editable}
            items={[
              ['', 'Choose an indicator'],
              ...indicatorPool.map((i) => [i.id, i.id + ' · ' + i.name]),
              ...(c.subject && !indicatorPool.some((i) => i.id === c.subject) ? [[c.subject, c.subject + ' · not available']] : []),
            ]}
            onChange={(v) => update({ subject: v || null })}
          />
        )}
        {p.subject === 'pillar' && (
          <Select
            name="Pillar"
            value={c.subject ?? ''}
            disabled={!editable}
            items={[
              ['', 'Choose a pillar'],
              ...scope.pillars.filter((x) => x.graded && x.includeInOverall).map((x) => [x.id, x.name]),
              ...(c.subject && !scope.pillars.some((x) => x.id === c.subject && x.graded && x.includeInOverall)
                ? [[c.subject, c.subject + ' · not graded']] : []),
            ]}
            onChange={(v) => update({ subject: v || null })}
          />
        )}
      </div>
      {p.population === 'indicators' && (
        <label className="fa-tick">
          <input type="checkbox" disabled={!editable} checked={c.critical} onChange={(e) => update({ critical: e.target.checked })} />
          Critical indicators only
        </label>
      )}
      {p.members && (
        <fieldset className="fa-checks">
          <legend>{p.population === 'pillars' ? 'Qualifying grades' : 'Qualifying outcomes'}</legend>
          {p.members.map((m) => (
            <label key={m} className="fa-tick">
              <input
                type="checkbox"
                disabled={!editable}
                checked={c.members.includes(m)}
                onChange={(e) =>
                  update({
                    members: e.target.checked
                      ? p.members.filter((x) => x === m || c.members.includes(x))
                      : c.members.filter((x) => x !== m),
                  })
                }
              />
              {names[m]}
            </label>
          ))}
        </fieldset>
      )}
      <div className="qa-pair">
        <Select
          name="Operator"
          value={c.operator}
          disabled={!editable}
          items={operatorsFor(c.parameter).map((k) => [k, operatorSymbols[k]])}
          onChange={(operator) => update({ operator })}
        />
        {p.type === 'flag' && (
          <Select
            name="Qualifying value"
            value={c.value ? 'yes' : 'no'}
            disabled={!editable}
            items={[['yes', 'Yes'], ['no', 'No']]}
            onChange={(v) => update({ value: v === 'yes' })}
          />
        )}
        {(p.type === 'outcome' || p.type === 'grade') && (
          <Select
            name="Qualifying value"
            value={c.value}
            disabled={!editable}
            items={Object.entries(p.type === 'outcome' ? outcomeNames : gradeNames)}
            onChange={(value) => update({ value })}
          />
        )}
        {(p.type === 'count' || p.type === 'percent') && (
          <Field name={p.type === 'percent' ? 'Qualifying value (%)' : 'Qualifying value'}>
            <input
              type="number"
              min="0"
              max={p.type === 'percent' ? 100 : undefined}
              step={p.type === 'percent' ? '0.01' : '1'}
              disabled={!editable}
              value={Number.isFinite(c.value) ? c.value : ''}
              onChange={(e) => update({ value: e.target.value === '' ? null : Number(e.target.value) })}
            />
          </Field>
        )}
        {p.population && (
          <Select
            name="When none apply"
            value={String(c.empty)}
            disabled={!editable}
            items={Object.entries(emptyGroups)}
            onChange={(empty) => update({ empty })}
          />
        )}
      </div>
    </div>
  )
}

// How a rule's conditions combine, as the line above the list says it.
function ruleLead(rule, grade) {
  const n = rule.conditions.length
  if (n === 1) return `Grade ${grade} is given when this condition is met:`
  if (rule.join === 'any') return `Grade ${grade} is given when any of these ${n} conditions is met:`
  if (rule.join === 'minimum') return `Grade ${grade} is given when at least ${rule.min ?? '?'} of these ${n} conditions are met:`
  if (rule.join === 'mixed')
    return `Grade ${grade} is given when any of these ${ruleGroups(rule).length} groups is met. A group is met when all its conditions are met:`
  return `Grade ${grade} is given when all of these ${n} conditions are met:`
}
// The join before each condition (null before the first), however the rule stores it.
const linksOf = (rule) =>
  rule.conditions.map((c, i) => (!i ? null : rule.join === 'any' ? 'or' : rule.join === 'mixed' ? c.connector ?? 'and' : 'and'))
// The rule with these conditions and joins: All or Any when the joins are all the same,
// otherwise AND and OR combined with a join before each condition after the first.
function withLinks(rule, conditions, links) {
  const used = links.slice(1, conditions.length)
  const join = used.every((l) => l === 'and') ? 'all' : used.every((l) => l === 'or') ? 'any' : 'mixed'
  return {
    ...rule,
    join,
    min: null,
    conditions: conditions.map(({ connector, ...c }, i) => (join === 'mixed' ? { ...c, connector: i ? links[i] : null } : c)),
  }
}

// A rule's conditions read as a numbered list of sentences; one at a time opens below,
// to view its settings or to edit them.
function GradeRule({ set, grade, order, level, scope, change, editable }) {
  const [open, setOpen] = useState(null) // { key, edit }
  const panel = useRef(null)
  useEffect(() => {
    if (open) panel.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [open])
  const isOpen = (c, edit) => open?.key === c.key && (edit === undefined || open.edit === edit)
  const toggle = (c, edit) => setOpen(isOpen(c, edit) ? null : { key: c.key, edit })
  const rule = set.rules.find((r) => r.grade === grade)
  const setRule = (next) =>
    change({ ...set, rules: next ? set.rules.map((r) => (r.grade === grade ? next : r)) : set.rules.filter((r) => r.grade !== grade) })
  if (!rule)
    return (
      <div className="fa-stack">
        <p className="fa-note">No Grade {grade} rule. {grade === 'C' && set.fallback === 'C' ? 'Grade C is given only as the fallback.' : 'This grade is not given.'}</p>
        {editable && (
          <Action click={() => change({ ...set, rules: [...set.rules, newRule(grade, order.indexOf(grade) + 1, level, scope, set.pillar)] })}>
            Add a Grade {grade} rule
          </Action>
        )}
      </div>
    )
  // Conditions keep their joins by position: All and Any are AND or OR throughout, and
  // AND and OR combined carries one before each condition after the first.
  const setConditions = (conditions, links = linksOf(rule)) =>
    setRule(
      rule.join === 'minimum'
        ? { ...rule, conditions: conditions.map(({ connector, ...c }) => c), min: Math.min(rule.min ?? 1, conditions.length) || 1 }
        : withLinks(rule, conditions, links),
    )
  const links = linksOf(rule)
  const link = (i) =>
    editable ? (
      <select
        className="gr-join"
        aria-label={`Join between conditions ${i} and ${i + 1}`}
        value={links[i]}
        onChange={(e) => setConditions(rule.conditions, links.map((l, j) => (j === i ? e.target.value : l)))}
      >
        {Object.entries(connectors).map(([k, name]) => (
          <option key={k} value={k}>
            {name}
          </option>
        ))}
      </select>
    ) : (
      <span className="gr-join">{connectors[links[i]]}</span>
    )
  // One condition as a sentence, with its actions.
  const card = (c, i) => {
    const problem = conditionProblem(c, scope, level, set.pillar)
    const none = parameters[c.parameter]?.population && c.empty !== 'unknown' && emptyGroups[c.empty]
    return (
      <div className={'gr-condition' + (isOpen(c) ? ' is-open' : '') + (problem ? ' has-problem' : '')}>
        <span className="gr-number" aria-hidden="true">{i + 1}</span>
        <span className="gr-sentence">
          <span>{conditionText(c, scope, level)}</span>
          {none && (
            <small>
              When no {parameters[c.parameter].population === 'pillars' ? 'pillars' : 'indicators'} apply: {none.toLowerCase()}
            </small>
          )}
          {problem && <small className="gr-problem">Needs attention: {problem}</small>}
        </span>
        <span className="gr-condition-actions">
          <button
            type="button"
            className="st-link"
            aria-pressed={isOpen(c, false)}
            aria-label={(isOpen(c, false) ? 'Close' : 'View') + ' condition ' + (i + 1)}
            onClick={() => toggle(c, false)}
          >
            {isOpen(c, false) ? 'Close' : 'View'}
          </button>
          {editable && (
            <button
              type="button"
              className="st-link"
              aria-pressed={isOpen(c, true)}
              aria-label={(isOpen(c, true) ? 'Close' : 'Edit') + ' condition ' + (i + 1)}
              onClick={() => toggle(c, true)}
            >
              {isOpen(c, true) ? 'Close' : 'Edit'}
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="st-link"
              aria-label={'Remove condition ' + (i + 1)}
              onClick={() => {
                if (isOpen(c)) setOpen(null)
                if (rule.conditions.length === 1) setRule(null)
                else setConditions(rule.conditions.filter((_, j) => j !== i), links.filter((_, j) => j !== i))
              }}
            >
              Remove
            </button>
          )}
        </span>
      </div>
    )
  }
  const item = (c, i, first) => (
    <li key={c.key}>
      {!first && rule.join !== 'minimum' && link(i)}
      {card(c, i)}
    </li>
  )
  return (
    <div className="fa-stack">
      <div className="qa-pair">
        <Select
          name="Join conditions"
          value={rule.join === 'minimum' ? 'minimum' : 'links'}
          disabled={!editable}
          items={[
            ['links', 'AND / OR between conditions'],
            ['minimum', 'At least N of these conditions'],
          ]}
          onChange={(v) =>
            setRule(
              v === 'minimum'
                ? { ...rule, join: 'minimum', min: Math.min(2, rule.conditions.length), conditions: rule.conditions.map(({ connector, ...c }) => c) }
                : withLinks(rule, rule.conditions, rule.conditions.map(() => 'and')),
            )
          }
        />
        {rule.join === 'minimum' && (
          <Field name="Conditions that must be met">
            <input
              type="number"
              min="1"
              max={rule.conditions.length}
              disabled={!editable}
              value={rule.min ?? ''}
              onChange={(e) => setRule({ ...rule, min: e.target.value === '' ? null : Number(e.target.value) })}
            />
          </Field>
        )}
      </div>
      {editable && rule.join !== 'minimum' && rule.conditions.length > 1 && (
        <small>
          Choose AND or OR between conditions. AND is read first: conditions joined by AND form a group, and the grade is given
          when any group is met.
        </small>
      )}
      <p className="gr-lead">{ruleLead(rule, grade)}</p>
      {rule.join === 'mixed' ? (
        <div className="gr-groups">
          {ruleGroups(rule).map((g, gi) => (
            <React.Fragment key={rule.conditions[g[0]].key}>
              {gi > 0 && link(g[0])}
              <section className="gr-group" aria-label={'Group ' + (gi + 1)}>
                <span className="gr-group-name">Group {gi + 1}</span>
                <ol className="gr-conditions">{g.map((i, k) => item(rule.conditions[i], i, k === 0))}</ol>
              </section>
            </React.Fragment>
          ))}
        </div>
      ) : (
        <ol className="gr-conditions">{rule.conditions.map((c, i) => item(c, i, i === 0))}</ol>
      )}
      {editable && (
        <div className="qa-group-actions">
          <Action
            click={() => {
              const added = newCondition(rule.conditions.at(-1)?.parameter || 'countMeet', level, scope, set.pillar)
              setConditions([...rule.conditions, added], [...links, rule.join === 'any' ? 'or' : 'and'])
              setOpen({ key: added.key, edit: true })
            }}
          >
            Add condition
          </Action>
          <Action click={() => setRule(null)}>Remove the Grade {grade} rule</Action>
        </div>
      )}
      {rule.conditions.map((c, i) => {
        if (!isOpen(c)) return null
        const editing = editable && open.edit
        return (
          <section
            key={c.key}
            ref={panel}
            className={'gr-editor fa-stack' + (editing ? '' : ' is-viewing')}
            aria-label={(editing ? 'Editing' : 'Viewing') + ' condition ' + (i + 1)}
          >
            <h4>
              {editing ? 'Editing' : 'Viewing'} condition {i + 1} · Grade {grade}
            </h4>
            <ConditionRow
              condition={c}
              level={level}
              scope={scope}
              setPillar={set.pillar}
              editable={editing}
              change={(next) => setConditions(rule.conditions.map((x, j) => (j === i ? next : x)))}
            />
            <div className="qa-group-actions">
              {editable && !editing && <Action click={() => setOpen({ key: c.key, edit: true })}>Edit this condition</Action>}
              <Action click={() => setOpen(null)}>{editing ? 'Done' : 'Close'}</Action>
            </div>
          </section>
        )
      })}
    </div>
  )
}

function Findings({ set, scope, change, editable }) {
  // Conditions are named by their number in the list, with their sentence to recognise them.
  const brief = (text) => (text.length > 70 ? text.slice(0, 69) + '…' : text)
  const conditions = set.rules.flatMap((r) =>
    r.conditions.map((c, i) => ({
      key: c.key,
      name: `Grade ${r.grade} condition ${i + 1} (${brief(conditionText(c, scope, set.level))})`,
    })),
  )
  const choices = [
    ...Object.entries(resultCodes).map(([k, v]) => ['result:' + k, 'Result · ' + v]),
    ...conditions.flatMap((c) => [
      ['met:' + c.key, c.name + ' is met'],
      ['unmet:' + c.key, c.name + ' is not met'],
    ]),
  ]
  const follows = (g) => (g.result != null ? 'result:' + g.result : (g.expected ? 'met:' : 'unmet:') + g.condition)
  const setGuidance = (guidance) => change({ ...set, guidance })
  return (
    <fieldset className="qa-group fa-stack">
      <legend>Findings and developmental recommendations</legend>
      <small>A finding is reported when its result occurs, or when its condition is met or not met, whatever the grade.</small>
      {set.guidance.map((g, i) => {
        const update = (patch) => setGuidance(set.guidance.map((x, j) => (j === i ? { ...x, ...patch } : x)))
        return (
          <div className="fa-stack qa-condition" key={i}>
            <Select
              name="Reported when"
              value={follows(g)}
              disabled={!editable}
              items={choices.some(([k]) => k === follows(g)) ? choices : [[follows(g), 'A removed condition'], ...choices]}
              onChange={(v) => {
                const [kind, rest] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)]
                update(kind === 'result'
                  ? { result: rest, condition: null, expected: null }
                  : { result: null, condition: rest, expected: kind === 'met' })
              }}
            />
            <Field name="Finding">
              <textarea rows="2" maxLength="2000" disabled={!editable} value={g.finding} onChange={(e) => update({ finding: e.target.value })} />
            </Field>
            <Field name="Recommended action">
              <textarea rows="2" maxLength="2000" disabled={!editable} value={g.recommendation} onChange={(e) => update({ recommendation: e.target.value })} />
            </Field>
            <Field name="Responsibility">
              <input maxLength="160" disabled={!editable} value={g.responsibility} onChange={(e) => update({ responsibility: e.target.value })} />
            </Field>
            {editable && <Action click={() => setGuidance(set.guidance.filter((_, j) => j !== i))}>Remove finding</Action>}
          </div>
        )
      })}
      {editable && (
        <Action
          click={() =>
            setGuidance([...set.guidance, { result: 'C', condition: null, expected: null, finding: '', recommendation: '', responsibility: '' }])
          }
        >
          Add a finding
        </Action>
      )}
    </fieldset>
  )
}

const outcomeChoices = [['', 'No result'], ...Object.entries(outcomeNames)]
const gradeChoices = [['', 'No grade'], ...Object.entries(gradeNames)]

function Simulator({ set, level, scope, pillars }) {
  const [pillar, setPillar] = useState('')
  const [outcomes, setOutcomes] = useState({})
  const [pillarGrades, setPillarGrades] = useState({})
  const chosen = level === 'PILLAR' ? (set.pillar ?? (pillars.includes(pillar) ? pillar : pillars[0])) : null
  const errors = setErrors(set, scope)
  const items =
    level === 'PILLAR'
      ? scope.indicators.filter((i) => scope.pillars.find((x) => x.id === chosen)?.indicators.includes(i.id))
      : scope.indicators.filter((i) => i.inPillar || i.direct)
  const outcomeOf = (id) => (Object.hasOwn(outcomes, id) ? outcomes[id] : 'F')
  // A pillar without assessed indicators is not applicable unless the sample says otherwise.
  const gradeOf = (id) =>
    Object.hasOwn(pillarGrades, id) ? pillarGrades[id] : scope.pillars.find((p) => p.id === id)?.indicators.length ? 'A' : 'NA'
  const outcomeMap = new Map(items.map((i) => [i.id, outcomeOf(i.id) || null]))
  const overallPillars = scope.pillars.filter((p) => p.graded && p.includeInOverall)
  const ctx =
    level === 'PILLAR'
      ? chosen && pillarContext(scope, chosen, outcomeMap)
      : overallContext(scope, new Map(overallPillars.map((p) => [p.id, gradeOf(p.id) || null])), outcomeMap)
  const result = !errors.length && ctx ? evaluateSet(set, ctx, scope) : null
  return (
    <details className="fa-disclosure">
      <summary>Test these rules</summary>
      <div className="fa-stack">
        <small>
          Change the sample {level === 'PILLAR' ? 'indicator outcomes' : 'pillar grades and indicator outcomes'} to see which grade
          the rules give. Nothing is saved.
        </small>
        {level === 'PILLAR' && set.pillar == null && (
          <Select
            name="Test with the indicators of"
            value={chosen ?? ''}
            items={pillars.length ? pillars.map((id) => [id, scope.pillars.find((p) => p.id === id)?.name || id]) : [['', 'No pillar uses these rules']]}
            onChange={setPillar}
          />
        )}
        {level === 'OVERALL' && (
          <div className="gr-sample">
            {overallPillars.map((p) => (
              <Select
                key={p.id}
                name={p.name}
                value={gradeOf(p.id)}
                items={gradeChoices}
                onChange={(v) => setPillarGrades({ ...pillarGrades, [p.id]: v })}
              />
            ))}
          </div>
        )}
        <div className="gr-sample">
          {items.map((i) => (
            <Select
              key={i.id}
              name={`${i.id} · ${i.classification || '—'}${i.critical ? ' · critical' : ''}${level === 'OVERALL' && i.direct ? ' · direct' : ''}`}
              value={outcomeOf(i.id)}
              items={outcomeChoices}
              onChange={(v) => setOutcomes({ ...outcomes, [i.id]: v })}
            />
          ))}
        </div>
        <div aria-live="polite" className="fa-note">
          {errors.length ? (
            <p>Fix the errors in these rules to test them.</p>
          ) : !result ? (
            <p>No pillar uses these rules.</p>
          ) : (
            <>
              <strong>{result.status === 'GRADED' ? gradeNames[result.grade] : statuses[result.status]}</strong>
              <p>{result.reason}</p>
              {result.traces.map((t) => (
                <div key={t.grade} className="gr-trace">
                  <b>
                    {t.priority}. Grade {t.grade} · {t.truth === null ? 'Unknown' : t.truth ? 'Satisfied' : 'Not satisfied'}
                  </b>
                  {t.conditions.map((c) => (
                    <small key={c.key}>
                      {c.summary} · observed {c.observed} · {c.truth === null ? 'unknown' : c.truth ? 'met' : 'not met'}
                    </small>
                  ))}
                </div>
              ))}
              {result.findings.map((f, i) => (
                <p key={i}>{[f.finding, f.recommendation, f.responsibility].filter(Boolean).join(' · ')}</p>
              ))}
            </>
          )}
        </div>
      </div>
    </details>
  )
}

export function GradationRules({ catalog, config, onChange, editable }) {
  const [level, setLevel] = useState('PILLAR')
  const [pillarChoice, setPillarChoice] = useState('')
  const [grade, setGrade] = useState('A')
  // The execution priority chosen for each rule set, kept for grades that have no rule yet.
  const [chosenOrders, setChosenOrders] = useState({})
  const issues = useMemo(() => configIssues(config, catalog, true), [config, catalog])
  const { scope } = issues
  const usingDefault = defaultRulePillars(config, scope)
  const setFor = (lvl, pillar) =>
    config.sets.find((s) => s.level === lvl && (lvl === 'OVERALL' || (s.pillar ?? '') === pillar))
  const target = level === 'OVERALL' ? null : pillarChoice || null
  const set = setFor(level, pillarChoice)
  const replaceSet = (next) =>
    onChange({
      ...config,
      sets: set ? (next ? config.sets.map((s) => (s === set ? next : s)) : config.sets.filter((s) => s !== set)) : [...config.sets, next],
    })
  const setPillar = (id, patch) => {
    const current = scope.pillars.find((p) => p.id === id)
    onChange({
      ...config,
      pillars: { ...config.pillars, [id]: { graded: current.graded, includeInOverall: current.includeInOverall, ...patch } },
    })
  }
  const orderKey = level + ':' + (target ?? '')
  const order = set ? gradeOrder(set, chosenOrders[orderKey]) : grades
  const defaultSet = setFor('PILLAR', '')
  return (
    <div className="fa-stack gr-rules">
      <fieldset className="qa-group fa-stack">
        <legend>Pillars</legend>
        <small>
          Choose which pillars are graded, and which pillar grades count in the overall grade. A unit profile section is
          graded as a pillar once switched on here; its questions need <strong>Assess this indicator</strong> and
          <strong> Use in the pillar grade</strong>.
        </small>
        {scope.pillars.length ? (
          <table className="gr-pillars">
            <thead>
              <tr>
                <th scope="col">Pillar</th>
                <th scope="col">Indicators</th>
                <th scope="col">Graded</th>
                <th scope="col">Counts in overall grade</th>
                <th scope="col">Rules</th>
              </tr>
            </thead>
            <tbody>
              {scope.pillars.map((p) => (
                <tr key={p.id}>
                  <th scope="row">{p.name}</th>
                  <td>{p.indicators.length}</td>
                  <td>
                    <input type="checkbox" aria-label={'Grade ' + p.name} disabled={!editable} checked={p.graded}
                      onChange={(e) => setPillar(p.id, { graded: e.target.checked })} />
                  </td>
                  <td>
                    <input type="checkbox" aria-label={'Count ' + p.name + ' in the overall grade'} disabled={!editable || !p.graded}
                      checked={p.graded && p.includeInOverall} onChange={(e) => setPillar(p.id, { includeInOverall: e.target.checked })} />
                  </td>
                  <td>{!p.graded ? '—' : setFor('PILLAR', p.id) ? 'Own rules' : defaultSet ? 'Default rules' : 'None'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="fa-note">This framework has no pillars with assessed indicators.</p>
        )}
      </fieldset>

      <div className="gr-tabs" role="group" aria-label="Gradation level">
        {[['PILLAR', 'Pillar gradation'], ['OVERALL', 'Overall gradation']].map(([k, name]) => (
          <button key={k} type="button" aria-pressed={level === k} onClick={() => setLevel(k)}>
            {name}
          </button>
        ))}
      </div>

      {level === 'PILLAR' && (
        <div className="qa-pair">
          <Select
            name="Rules for"
            value={pillarChoice}
            items={[
              ['', `Default pillar rules · used by ${usingDefault.length} pillar${usingDefault.length === 1 ? '' : 's'}`],
              ...scope.pillars.filter((p) => p.graded || setFor('PILLAR', p.id)).map((p) => [p.id, p.name + (setFor('PILLAR', p.id) ? ' · own rules' : ' · uses the default')]),
              ...config.sets
                .filter((s) => s.level === 'PILLAR' && s.pillar != null && !scope.pillars.some((p) => p.id === s.pillar))
                .map((s) => [s.pillar, 'Pillar ' + s.pillar + ' · not in this framework']),
            ]}
            onChange={setPillarChoice}
          />
        </div>
      )}

      {!set ? (
        <div className="fa-stack">
          <p className="fa-note">
            {level === 'OVERALL'
              ? 'No overall rules yet, so no overall grade is given.'
              : target
                ? 'This pillar uses the default pillar rules.'
                : 'No default pillar rules yet. Pillars without their own rules are not graded.'}
          </p>
          {editable && (
            <div className="qa-group-actions">
              <Action click={() => replaceSet(newSet(level, target))}>
                {target ? 'Give this pillar its own rules' : level === 'OVERALL' ? 'Add overall rules' : 'Add default pillar rules'}
              </Action>
              {target && defaultSet && (
                <Action
                  click={() => {
                    const copy = structuredClone(defaultSet)
                    const keys = new Map()
                    for (const r of copy.rules)
                      for (const c of r.conditions) {
                        keys.set(c.key, newKey())
                        c.key = keys.get(c.key)
                      }
                    for (const g of copy.guidance) if (g.condition != null) g.condition = keys.get(g.condition) ?? g.condition
                    replaceSet({ ...copy, pillar: target })
                  }}
                >
                  Start from the default rules
                </Action>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="qa-pair">
            <Select
              name="Execution priority"
              value={order.join('')}
              disabled={!editable}
              items={gradeOrders.map((o) => [o, o.split('').join(' → ')])}
              onChange={(o) => {
                setChosenOrders({ ...chosenOrders, [orderKey]: o })
                replaceSet({ ...set, rules: set.rules.map((r) => ({ ...r, priority: o.indexOf(r.grade) + 1 })) })
              }}
            />
            <Select
              name="When every rule is definitively not satisfied"
              value={set.fallback}
              disabled={!editable}
              items={Object.entries(fallbacks)}
              onChange={(fallback) => replaceSet({ ...set, fallback })}
            />
          </div>
          <small>
            The first satisfied rule in this order gives the grade, unless an earlier rule cannot be decided with the available
            outcomes. Unknown conditions are never treated as not met.
          </small>
          <div className="gr-tabs" role="group" aria-label="Grade rule to edit">
            {order.map((g) => (
              <button key={g} type="button" aria-pressed={grade === g} onClick={() => setGrade(g)}>
                Grade {g}
                {!set.rules.some((r) => r.grade === g) && ' · none'}
              </button>
            ))}
          </div>
          <GradeRule set={set} grade={grade} order={order} level={level} scope={scope} change={replaceSet} editable={editable} />
          <Findings set={set} scope={scope} change={replaceSet} editable={editable} />
          <Simulator
            key={level + (set.pillar ?? '')}
            set={set}
            level={level}
            scope={scope}
            pillars={set.pillar == null ? usingDefault : [set.pillar]}
          />
          {editable && (
            <Action click={() => replaceSet(null)}>
              {level === 'OVERALL' ? 'Remove the overall rules' : target ? 'Remove this pillar’s own rules' : 'Remove the default pillar rules'}
            </Action>
          )}
        </>
      )}

      {issues.errors.length > 0 && (
        <div className="fa-error" role="alert">
          <strong>Fix before saving</strong>
          <ul>
            {issues.errors.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {issues.warnings.length > 0 && (
        <div className="fa-note">
          <strong>Worth reviewing</strong>
          <ul>
            {issues.warnings.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
