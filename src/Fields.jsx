import { selectionInstruction } from './data/selection-instruction.js'
import { useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useId } from 'react'
import {
  choiceLayout,
  fields,
  issue,
  label,
  matches,
  materialize,
  options,
  present,
  selected,
  sourceLocked,
  sourceValue,
  startingRecords,
  total,
} from './framework.js'

export function QuestionGuidance({ q, lang = 'en' }) {
  const dictionary = useQuestionDictionary()
  const notes = label(q.help, lang, dictionary)
  const instructions = label(q.instructions, lang, dictionary)
  return (
    <>
      {notes && <p>{notes}</p>}
      {instructions && <p>{instructions}</p>}
    </>
  )
}

export function AnswerText({ q, value, lang = 'en', source }) {
  const dictionary = useQuestionDictionary()
  const L = (v) => label(v, lang, dictionary)
  if (value?.notApplicable) return L('Not applicable')
  if (value?.unknown) return L(q.unknownLabel || 'Unknown')
  if (!present(value)) return '—'
  if (q.type === 'records' || q.type === 'group') {
    const rows = q.type === 'records' || (q.allowAddRecords && Array.isArray(value)) ? value : [value]
    if (!Array.isArray(rows)) return '—'
    if (!rows.length) return L('No records')
    return rows.map((row, i) => (
      <dl className="sdf-values" key={i}>
        {fields(q)
          .filter((f) => matches(f.when, row, source))
          .map((f) => (
            <React.Fragment key={f.id}>
              <dt>{L(f.label)}</dt>
              <dd>
                <AnswerText
                  q={f}
                  value={row[f.id]}
                  lang={lang}
                  source={source}
                />
              </dd>
            </React.Fragment>
          ))}
      </dl>
    ))
  }
  if (['choice', 'multi'].includes(q.type)) {
    const v = selected(value),
      ids = Array.isArray(v) ? v : [v]
    return (
      ids
        .map((id) => L(q.options?.find((o) => o.id === id)?.label) || id)
        .join(', ') + (value?.detail ? ' · ' + value.detail : '')
    )
  }
  return String(value)
}
export function FieldEditor({ q, value, change, source, lang = 'en' }) {
  const groupName = useId()
  const dictionary = useQuestionDictionary()
  const L = (v) => label(v, lang, dictionary),
    name = L(q.label)
  const original = sourceValue(q, source)
  if (q.sourceMode === 'readOnly' && sourceLocked(q, source)) {
    if (original == null || !['group', 'records'].includes(q.type)) {
      const display = (v) =>
        L(q.options?.find((o) => o.id === v)?.label) || String(v)
      return (
        <input
          aria-label={name}
          type="text"
          disabled
          value={
            original == null
              ? L('Unavailable from Sai Connect')
              : Array.isArray(original)
                ? original.map(display).join(', ')
                : display(original)
          }
        />
      )
    }
    return (
      <fieldset disabled className="sdf-read" aria-label={name}>
        <AnswerText q={q} value={original} lang={lang} source={source} />
      </fieldset>
    )
  }
  if (sourceLocked(q, source))
    return (
      <output className="sdf-read">
        <AnswerText
          q={q}
          value={value ?? original}
          lang={lang}
          source={source}
        />
      </output>
    )
  const detail = (q.options || [])
    .filter((o) => o.detail)
    .find((o) => [selected(value)].flat().includes(o.id))
  const setChoice = (next) => {
    const needs = options(q).some(
      (o) => o.detail && [next].flat().includes(o.id),
    )
    change(needs ? { selection: next, detail: value?.detail || '' } : next)
  }
  function rowEditor(row, update, lockedField) {
    const local = materialize(
      { ...q, type: 'group', source: undefined },
      row,
      source,
    )
    return (
      <div className="sdf-group">
        {fields(q)
          .filter((f) => matches(f.when, local, source))
          .map((f) => (
            <div className="sdf-subfield" key={f.id}>
              <span className="input-label">
                {L(f.label)}
                {f.required && ' *'}
              </span>
              <QuestionGuidance q={f} lang={lang} />
              {lockedField === f.id ? (
                <AnswerText q={f} value={local[f.id]} lang={lang} />
              ) : (
                <FieldEditor
                  q={f}
                  value={local[f.id]}
                  source={source}
                  lang={lang}
                  change={(v) => update({ ...local, [f.id]: v })}
                />
              )}
            </div>
          ))}
        {q.totalLabel && <p>{L(q.totalLabel)} · {total(local, fields(q).map((f) => f.id)) ?? '—'}</p>}
      </div>
    )
  }
  const ids =
    q.type === 'multi' && Array.isArray(selected(value)) ? selected(value) : []
  const choices = options(q)
  const atLimit = q.max != null && ids.length >= q.max
  const exclusiveSelected = choices.some(
    (o) => o.exclusive && ids.includes(o.id),
  )
  const repeatingGroup = q.type === 'group' && q.allowAddRecords === true
  const records = Array.isArray(value) ? value : repeatingGroup ? [value || {}]
    : q.type === 'records' ? startingRecords(q, source) : []
  const none = value?.unknown || value?.notApplicable
  return (
    <div className="sdf-input">
      {q.source &&
        ['parallel', 'prefill'].includes(
          q.sourceMode || (q.readOnly ? 'readOnly' : 'prefill'),
        ) && (
          <details className="sdf-provenance">
            <summary>{L('Original demo source value')}</summary>
            {present(original) ? (
              <AnswerText q={q} value={original} lang={lang} source={source} />
            ) : (
              L('Unavailable for this field')
            )}
          </details>
        )}
      {!none && (
        <>
          {q.type === 'group' && !repeatingGroup && rowEditor(value, change)}
          {(q.type === 'records' || repeatingGroup) && (
            <>
              {records.map((row, i) => {
                const locked =
                  q.fixedRowsBy &&
                  q.initialRows?.some(
                    (r) => r[q.fixedRowsBy] === row[q.fixedRowsBy],
                  )
                const headline = fields(q).find((f) => present(row[f.id]))
                return (
                  <details className="sdf-record" key={i} open={repeatingGroup && i === 0 ? true : undefined}>
                    <summary>
                      {L('Record')} {i + 1}
                      {headline && (
                        <>
                          {' '}
                          ·{' '}
                          <AnswerText
                            q={headline}
                            value={row[headline.id]}
                            lang={lang}
                          />
                        </>
                      )}
                    </summary>
                    {rowEditor(
                      row,
                      (next) =>
                        change(records.map((r, j) => (j === i ? next : r))),
                      locked ? q.fixedRowsBy : null,
                    )}
                    {!locked && q.allowAddRecords !== false && (!repeatingGroup || records.length > 1) && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          change(records.filter((_, j) => j !== i))
                        }
                      >
                        {L('Remove record')}
                      </button>
                    )}
                  </details>
                )
              })}
              {q.allowAddRecords !== false && (
                <button
                  type="button"
                  className="secondary"
                  disabled={records.length >= 500}
                  onClick={() => change([...records, {}])}
                >
                  {L('Add record')}
                </button>
              )}
              {!records.length && !q.minRows && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => change([])}
                >
                  {Array.isArray(value)
                    ? L('No records confirmed')
                    : L('Confirm no records')}
                </button>
              )}
              {(q.summaries || []).map((s) => (
                <small key={s.id}>
                  {L(s.label)} ·{' '}
                  {records.filter((r) => s.values.includes(r[s.field])).length}
                </small>
              ))}
            </>
          )}
          {q.type === 'choice' &&
            (choiceLayout(q) === 'dropdown' ? (
              <select
                aria-label={name}
                value={selected(value) ?? ''}
                onChange={(e) => setChoice(e.target.value)}
              >
                <option value="">{L('Choose an option')}</option>
                {options(q).map((o) => (
                  <option key={o.id} value={o.id}>
                    {L(o.label)}
                  </option>
                ))}
              </select>
            ) : (
              <div className="sdf-options" role="radiogroup" aria-label={name}>
                {options(q).map((o) => (
                  <label key={o.id}>
                    <input
                      type="radio"
                      name={groupName}
                      checked={selected(value) === o.id}
                      onChange={() => setChoice(o.id)}
                    />
                    {L(o.label)}
                  </label>
                ))}
              </div>
            ))}
          {q.type === 'multi' && (
            <div
              className="sdf-options"
              role="group"
              aria-label={name}
              aria-describedby={groupName + '-rule'}
            >
              <small id={groupName + '-rule'}>
                {selectionInstruction(q, lang)}
              </small>
              {choices.map((o) => {
                const checked = ids.includes(o.id)
                return (
                  <label key={o.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={
                        !checked &&
                        atLimit &&
                        !o.exclusive &&
                        !exclusiveSelected
                      }
                      onChange={() =>
                        setChoice(
                          checked
                            ? ids.filter((i) => i !== o.id)
                            : o.exclusive
                              ? [o.id]
                              : [
                                  ...ids.filter(
                                    (i) =>
                                      !options(q).find((v) => v.id === i)
                                        ?.exclusive,
                                  ),
                                  o.id,
                                ],
                        )
                      }
                    />
                    {L(o.label)}
                  </label>
                )
              })}
            </div>
          )}
          {detail && (
            <label className="sdf-detail">
              {L(detail.detailLabel || 'Please specify')}
              <input
                value={value?.detail || ''}
                maxLength={4000}
                onChange={(e) =>
                  change({ selection: selected(value), detail: e.target.value })
                }
              />
            </label>
          )}
          {['number', 'decimal', 'date'].includes(q.type) && (
            <input
              aria-label={name}
              type={q.type === 'date' ? 'date' : 'number'}
              min={q.min ?? 0}
              max={q.max}
              step={q.type === 'decimal' ? 'any' : '1'}
              value={value ?? ''}
              onChange={(e) =>
                change(
                  e.target.value === ''
                    ? ''
                    : q.type === 'date'
                      ? e.target.value
                      : Number(e.target.value),
                )
              }
            />
          )}
          {q.type === 'text' && (
            <textarea
              aria-label={name}
              maxLength={6000}
              rows={2}
              value={value || ''}
              onChange={(e) => change(e.target.value)}
            />
          )}
        </>
      )}
      {(q.unknown || q.applicable) && (
        <div className="sdf-markers">
          {q.unknown && (
            <button
              type="button"
              aria-pressed={Boolean(value?.unknown)}
              onClick={() => change(value?.unknown ? null : { unknown: true })}
            >
              {L(q.unknownLabel || 'Unknown')}
            </button>
          )}
          {q.applicable && (
            <button
              type="button"
              aria-pressed={Boolean(value?.notApplicable)}
              onClick={() =>
                change(value?.notApplicable ? null : { notApplicable: true })
              }
            >
              {L('Not applicable')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
