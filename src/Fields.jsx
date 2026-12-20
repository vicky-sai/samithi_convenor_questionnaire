import { copy } from './copy.js'
import { selectionInstruction } from './data/selection-instruction.js'
import { limitName } from './data/answer-limits.js'
import { answerMatrix } from './data/answer-matrix.js'
import { EnglishOriginal, useEnglishOriginal, useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useEffect, useId, useState } from 'react'
import {
  choiceLayout,
  fieldPage,
  fields,
  issue,
  label,
  limitValue,
  matches,
  materialize,
  options,
  present,
  selected,
  recordIssue,
  sourceLocked,
  sourceValue,
  startingRecords,
  suppliedFields,
  total,
} from './framework.js'

export function QuestionGuidance({ q, lang = 'en' }) {
  const dictionary = useQuestionDictionary()
  const notes = label(q.help, lang, dictionary)
  const instructions = label(q.instructions, lang, dictionary)
  return (
    <>
      {notes && <p className="sdf-question-note">{notes}<EnglishOriginal value={q.help} lang={lang} /></p>}
      {instructions && <p className="sdf-question-note">{instructions}<EnglishOriginal value={q.instructions} lang={lang} /></p>}
    </>
  )
}

// An option's wording, with its English original under it while that is shown.
function OptionText({ value, lang, L }) {
  const english = useEnglishOriginal(lang)(value)
  if (!english) return L(value)
  return <span className="sdf-option-text">{L(value)}<span className="sdf-english" lang="en">{english}</span></span>
}
// `review` lays grouped answers out for reading on the review screens: see ReviewFields.
export function AnswerText({ q, value, lang = 'en', source, review = false }) {
  const dictionary = useQuestionDictionary()
  const L = (v) => label(v, lang, dictionary)
  if (value?.notApplicable) return L('Not applicable')
  if (value?.unknown) return L(q.unknownLabel || 'I don’t know')
  if (!present(value)) return '—'
  if (q.type === 'records' || q.type === 'group') {
    const listed = q.type === 'records' || (q.allowAddRecords && Array.isArray(value))
    const rows = listed ? value : [value]
    if (!Array.isArray(rows)) return '—'
    if (!rows.length) return L('No records')
    if (review && !listed) return <ReviewFields {...{ q, row: rows[0], lang, source, L }} />
    if (review) return (
      <div className="sdf-answer-records">
        {rows.map((row, i) => (
          <section key={i}>
            <p className="sdf-answer-record-title">{L('Record')} {i + 1}</p>
            <ReviewFields {...{ q, row, lang, source, L }} />
          </section>
        ))}
      </div>
    )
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
// One record of grouped answers: a table when the fields are named "Row · Column"
// (see answerMatrix), otherwise one line per field with its answer.
function ReviewFields({ q, row, lang, source, L }) {
  const shown = fields(q).filter((f) => matches(f.when, row || {}, source))
  const answer = (f) => present(row?.[f.id])
    ? <AnswerText q={f} value={row[f.id]} lang={lang} source={source} review />
    : <span className="sdf-answer-empty" aria-label={L('No response')}>—</span>
  const matrix = answerMatrix(shown, (f) => L(f.label))
  if (matrix) return (
    <div className="sdf-answer-matrix" style={{ '--columns': matrix.columns.length }}>
      <table>
        <thead>
          <tr>
            <td />
            {matrix.columns.map((column) => <th scope="col" key={column}>{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((name) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {matrix.columns.map((column) => {
                const f = matrix.cell(name, column)
                return <td key={column}>{f && answer(f)}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  return (
    <dl className="sdf-answer-fields">
      {shown.map((f) => (
        <div key={f.id}>
          <dt>{L(f.label)}</dt>
          <dd>{answer(f)}</dd>
        </div>
      ))}
    </dl>
  )
}
// A list can show one record at a time: the convenor form moves between records
// with its own Previous and Next (recordPage, onRecordPage); a preview passes
// pageRecords and gets Previous and Next buttons under the record.
// `context` holds the whole form ({answers, questions}) so limits can read earlier
// questions. At the top level it defaults to `siblings` and `definitions`; nested
// fields receive the same context.
export function FieldEditor({ q, value, change, source, lang = 'en', siblings = {}, definitions = [],
  validate = false, complete = false, pageField, recordPage, onRecordPage, pageRecords = false, context, outer = [] }) {
  const scope = context || { answers: siblings, questions: definitions }
  const groupName = useId()
  const dictionary = useQuestionDictionary()
  const english = useEnglishOriginal(lang)
  const L = (v) => label(v, lang, dictionary),
    name = L(q.label)
  const [rowPage, setRowPage] = useState(0)
  const [partId, setPartId] = useState(null)
  const [ownRecord, setOwnRecord] = useState(0)
  const original = sourceValue(q, source)
  const repeating = q.type === 'group' && q.allowAddRecords === true
  const pages = repeating && Array.isArray(value) ? value : [value || {}]
  const rowIndex = Math.max(0,Math.min(rowPage,pages.length-1))
  const orderedFields = repeating ? fields(q) : []
  const parts = orderedFields.filter(f => matches(f.when,pages[rowIndex],source))
  const partIndex = fieldPage(orderedFields, parts, partId)
  useEffect(() => {
    if (!complete || !repeating) return
    for (const [i,row] of pages.entries()) {
      const bad = fields(q).find(f => matches(f.when,row,source) && issue(f,row?.[f.id],source,row,true,scope))
      if (bad) {setRowPage(i); setPartId(bad.id); return}
    }
  }, [complete, value, q.id])
  const displayed = pageField && q.type === 'group' ? {...q, fields:fields(q).filter(f => f.id === pageField)} : q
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
        <AnswerText q={displayed} value={original} lang={lang} source={source} />
      </fieldset>
    )
  }
  if (sourceLocked(q, source))
    return (
      <output className="sdf-read">
        <AnswerText
          q={displayed}
          value={value ?? original}
          lang={lang}
          source={source}
        />
      </output>
    )
  const unknown = value?.unknown, notApplicable = value?.notApplicable
  const marker = unknown || notApplicable
  const problem = validate && issue(q, value, source, siblings, complete, scope)
  const limits = [...new Set([q.maxField, ...(q.maxFields || [])].filter(Boolean))].map(id => ({
    id, name: limitName(id, definitions, scope.questions, L), value: limitValue(id, siblings, scope),
  }))
  const formatting = cap => cap.name + (present(cap.value) && typeof cap.value !== 'object' ? ' (' + cap.value + ')' : '')
  const capError = ['This count exceeds its corresponding total.', 'This date exceeds its corresponding limit.'].includes(problem)
  if (marker) value = undefined
  const detail = (q.options || [])
    .filter((o) => o.detail)
    .find((o) => [selected(value)].flat().includes(o.id))
  const setChoice = (next) => {
    const needs = options(q).some(
      (o) => o.detail && [next].flat().includes(o.id),
    )
    change(needs ? { selection: next, detail: value?.detail || '' } : next)
  }
  // A row of a Sai Connect list is edited like any other row; its supplied values are shown read-only.
  const rowQuestion = { ...q, type: 'group', source: undefined,
    ...(q.sourceRows && { sourceRows: undefined, sourceMode: 'manual' }) }
  // `outer` lists the rows around a group inside another, the nearest first, so a total in
  // it can add fields of the groups beside it, as the saved answer does.
  const enclosing = q.type === 'group' && !repeating ? outer : []
  function rowEditor(row, update, lockedFields, visibleField = pageField) {
    const local = materialize(rowQuestion, row, source, enclosing[0], enclosing.slice(1))
    return (
      <div className="sdf-group">
        {fields(q)
          .filter((f) => matches(f.when, local, source) && (!visibleField || visibleField === f.id))
          .map((f) => (
            <div className="sdf-subfield" key={f.id}>
              <span className="input-label">
                {L(f.label)}
                {f.required && ' *'}
                <EnglishOriginal value={f.label} lang={lang} />
              </span>
              <QuestionGuidance q={f} lang={lang} />
              {lockedFields?.has(f.id) ? (
                <AnswerText q={f} value={local[f.id]} lang={lang} />
              ) : (
                <FieldEditor
                  q={f} validate={validate && !marker} complete={complete} siblings={local} definitions={q.fields}
                  context={scope} outer={[local, ...enclosing]}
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
  const pagedRecords = q.type === 'records' && Boolean(onRecordPage || pageRecords)
  const recordIndex = Math.max(0, Math.min(onRecordPage ? recordPage ?? 0 : ownRecord, records.length - 1))
  const showRecord = onRecordPage || setOwnRecord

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
      <>
          {q.type === 'group' && !repeatingGroup && rowEditor(value, change)}
          {(q.type === 'records' || repeatingGroup) && (
            <>
              {records.map((row, i) => {
                if (repeating && i !== rowIndex) return null
                if (pagedRecords && i !== recordIndex) return null
                const locked =
                  q.fixedRowsBy &&
                  q.initialRows?.some(
                    (r) => r[q.fixedRowsBy] === row[q.fixedRowsBy],
                  )
                const supplied = suppliedFields(q, source, i)
                const lockedFields = new Set([locked && q.fixedRowsBy, ...supplied].filter(Boolean))
                const headline = fields(q).find((f) => present(row[f.id]))
                const title = (
                  <>
                    {L('Record')} {i + 1}
                    {pagedRecords && ' / ' + records.length}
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
                  </>
                )
                const body = <>
                    {repeating && parts.length > 0 && <p className="sdf-field-count">{L('Field {current} of {total}').replace('{current}',partIndex+1).replace('{total}',parts.length)}</p>}
                    {rowEditor(
                      row,
                      (next) =>
                        change(records.map((r, j) => (j === i ? next : r))),
                      lockedFields,
                      repeating ? parts[partIndex]?.id : undefined,
                    )}
                    {repeating && <div className="sdf-actions">
                      <button type="button" disabled={!partIndex && !rowIndex} onClick={() => {
                        if (partIndex) setPartId(parts[partIndex-1].id)
                        else {
                          setRowPage(rowIndex-1)
                          setPartId(orderedFields.filter(f => matches(f.when,pages[rowIndex-1],source)).at(-1)?.id)
                        }
                      }}>{copy(lang,'previous')}</button>
                      <button type="button" disabled={partIndex === parts.length-1 && rowIndex === pages.length-1} onClick={() => {
                        if (partIndex < parts.length-1) setPartId(parts[partIndex+1].id)
                        else {setRowPage(rowIndex+1); setPartId(null)}
                      }}>{copy(lang,'next')}</button>
                    </div>}
                    {!locked && q.allowAddRecords !== false && (!repeatingGroup || records.length > 1) && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          change(records.filter((_, j) => j !== i))
                          if (pagedRecords) showRecord(Math.max(0, Math.min(i, records.length - 2)))
                        }}
                      >
                        {L('Remove record')}
                      </button>
                    )}
                </>
                // One record per screen, always open.
                if (pagedRecords) return (
                  <section className="sdf-record sdf-record-page" key={i}>
                    <h3 className="sdf-record-title">{title}</h3>
                    {body}
                  </section>
                )
                return (
                  <details className="sdf-record" key={i} open={repeatingGroup || undefined}
                    ref={node => {
                      if (node && complete && recordIssue(q, row, i, source, true, scope)) node.open = true
                    }}>
                    <summary>{title}</summary>
                    {body}
                  </details>
                )
              })}
              {pagedRecords && !onRecordPage && records.length > 1 && (
                <div className="sdf-actions sdf-record-nav">
                  <button type="button" className="secondary" disabled={!recordIndex}
                    onClick={() => setOwnRecord(recordIndex - 1)}>{copy(lang, 'previous')}</button>
                  <button type="button" className="secondary" disabled={recordIndex === records.length - 1}
                    onClick={() => setOwnRecord(recordIndex + 1)}>{copy(lang, 'next')}</button>
                </div>
              )}
              {q.allowAddRecords !== false && (
                <button
                  type="button"
                  className="secondary"
                  disabled={records.length >= 500}
                  onClick={() => {
                    change([...records, {}])
                    if (repeating) {setRowPage(records.length); setPartId(null)}
                    if (pagedRecords) showRecord(records.length)
                  }}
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
                    {L(o.label) + (english(o.label) ? ' · ' + english(o.label) : '')}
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
                    <OptionText value={o.label} lang={lang} L={L} />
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
                    <OptionText value={o.label} lang={lang} L={L} />
                  </label>
                )
              })}
            </div>
          )}
          {detail && (
            <label className="sdf-detail">
              {L(detail.detailLabel || 'Please specify')}
              {detail.detailLabel && <EnglishOriginal value={detail.detailLabel} lang={lang} />}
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
              min={q.type === 'date' ? q.minDate : q.min ?? 0}
              max={q.type === 'date' ? q.maxDate : q.max}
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
      {limits.length > 0 && <small className="sdf-limit">{L('Maximum set by')} {limits.map(formatting).join(', ')}</small>}
      {(q.minDate || q.maxDate || (['number','decimal'].includes(q.type) && (q.min != null || q.max != null))) &&
        <small className="sdf-limit">{[q.minDate ?? q.min, q.maxDate ?? q.max].map((v,i) =>
          v == null ? '' : L(i ? 'Maximum' : 'Minimum') + ' ' + v).filter(Boolean).join(' · ')}</small>}
      {problem && (!(q.fields?.length) || !String(problem).includes(' — ')) &&
        <small className="sdf-field-error" role="alert">{q.type === 'multi' && problem === selectionInstruction(q) ? selectionInstruction(q,lang) : L(problem)} {capError && limits.filter(cap =>
          q.type === 'date' ? typeof cap.value === 'string' && value > cap.value : present(cap.value) && Number(value) > Number(cap.value)
        ).map(formatting).join(', ')}</small>}
      {(q.unknown || q.applicable) && (
        <div className="sdf-options sdf-marker-options">
          {q.unknown && <label><input type="radio" name={groupName} checked={Boolean(unknown)}
            onChange={() => change({ unknown: true })} />{L(q.unknownLabel || 'I don’t know')}</label>}
          {q.applicable && <label><input type="radio" name={groupName} checked={Boolean(notApplicable)}
            onChange={() => change({ notApplicable: true })} />{L('Not applicable')}</label>}
        </div>
      )}
    </div>
  )
}
