import {
  sectionAbbreviation,
  displayCode,
  indicatorNumber,
  questionId,
  suggestedNumber,
} from './data/definition-codes.js'
import { selectionInstruction } from './data/selection-instruction.js'
import { englishCopy } from './data/translation-text.js'
import { Translations } from './Translations.jsx'
import { grants as roleDefaults, allowedRights } from './data/roles.js'
import { QuestionLanguage, useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useRef, useState } from 'react'
import {
  ArchiveRestore,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  GitBranch,
  History,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Users,
  Languages,
} from 'lucide-react'
import { languages } from './data/catalog.js'
import {
  label as title,
  choiceLayout,
  pathValue,
  sectionTitle,
  visible,
  bindSources,
  materialize,
} from './framework.js'
import { EditorTabs } from './EditorTabs.jsx'
import { AdminDialog } from './AdminDialog.jsx'
import { defaultIndicatorSettings } from './data/cycle-questionnaire.js'
import { CycleAdmin } from './CycleAdmin.jsx'
import { FieldEditor, QuestionGuidance } from './Fields.jsx'
import './admin.css'

const actionNames = {
  saveDefinition: 'Updated an item',
  deleteQuestion: 'Removed an indicator from a draft',
  saveTranslation: 'Saved a translation',
  saveConfig: 'Saved a framework draft',
  publishConfig: 'Published a framework',
  restoreConfig: 'Restored a previous version',
  cloneFramework: 'Copied a framework',
  saveAccount: 'Updated an account',
  reopenForm: 'Reopened a submission',
  saveCycle: 'Updated an assessment cycle',
}
const types = {
  radio: 'Single select',
  dropdown: 'Dropdown',
  multi: 'Multi select',
  number: 'Whole number',
  decimal: 'Decimal number',
  text: 'Text',
  date: 'Date',
  group: 'Related answers together',
  records: 'A list of entries',
}
const roles = {
  convenor: 'Convenor',
  dp: 'District office bearer',
  state: 'State office bearer',
  national: 'National leadership',
  config: 'Configuration administrator',
  approver: 'Approver',
  admin: 'System administrator',
  translator: 'Translator',
}
const grants = {
  configure: 'Edit frameworks',
  publish: 'Publish versions',
  reopen: 'Reopen submitted forms',
  users: 'Manage accounts',
  translate: 'Edit regional translations',
  audit: 'See who changed what',
  dashboard: 'View dashboards',
  responses: 'View responses',
  export: 'Export records',
}
const active = (item) => item.active !== false
const setItem = (list, at, next) =>
  list.map((item, i) => (i === at ? next : item))
function move(list, from, to) {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}
function newCode(list, stem, key = 'id') {
  let n = list.length + 1
  while (list.some((item) => item[key] === stem + n)) n++
  return stem + n
}
const blank = {
  section: { kind: 'pillar' },
  question: {
    type: 'choice',
    choiceDisplay: 'radio',
    required: true,
    indicator: {
      ...defaultIndicatorSettings,
      questions: [],
    },
  },
}
function Field({ label, children, hint }) {
  return (
    <label className="fa-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
function Tick({ label, checked, onChange, disabled }) {
  return (
    <label className="fa-tick">
      <input
        type="checkbox"
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}
function Action({ icon: Icon, children, tone, ...props }) {
  return (
    <button type="button" className={'fa-action ' + (tone || '')} {...props}>
      {Icon && <Icon size={16} aria-hidden="true" />}
      {children}
    </button>
  )
}
function Order({ name, index, count, onMove }) {
  return (
    <div className="fa-order">
      <Action
        icon={ChevronUp}
        aria-label={'Move ' + name + ' earlier'}
        title="Move earlier"
        disabled={index === 0}
        onClick={() => onMove(-1)}
      />
      <Action
        icon={ChevronDown}
        aria-label={'Move ' + name + ' later'}
        title="Move later"
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      />
    </div>
  )
}
function Select({ value, options, onChange, ...props }) {
  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      {...props}
    >
      {Object.entries(options).map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  )
}
function LocaleSelector({ locale, setLocale }) {
  return (
    <Field label="Preview language">
      <select value={locale} onChange={(e) => setLocale(e.target.value)}>
        {languages.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name} · {l.english}
          </option>
        ))}
      </select>
    </Field>
  )
}
function LocalText({
  record,
  prop = 'label',
  locale,
  label,
  change,
  multiline,
  required,
  autoFocus,
}) {
  const value =
    typeof record[prop] === 'string' ? { en: record[prop] } : record[prop] || {}
  const Control = multiline ? 'textarea' : 'input'
  return (
    <Field label={label}>
      <Control
        autoFocus={autoFocus}
        value={value[locale] ?? ''}
        lang={locale}
        dir="auto"
        required={required}
        onChange={(e) =>
          change({ ...record, [prop]: { ...value, [locale]: e.target.value } })
        }
      />
    </Field>
  )
}
// Sample values and starting rows use the same answer controls as the convenor form.
function editableExample(item) {
  return {
    ...item,
    source: undefined,
    sourceMode: 'manual',
    readOnly: false,
    unknown: false,
    applicable: false,
    fixedRowsBy: undefined,
    totalOf: undefined,
    initialRows: undefined,
    summaries: undefined,
    fields: item.fields?.map(editableExample),
  }
}
function RecordSettings({ item, change }) {
  const summaries = item.summaries || []
  const choices = (item.fields || []).filter((f) => f.type === 'choice')
  const setSummaries = (next) => change({ ...item, summaries: next })
  return (
    <>
      <fieldset className="fa-stack">
        <legend>Starting entries</legend>
        <FieldEditor
          q={editableExample(item)}
          value={item.initialRows || []}
          change={(rows) => change({ ...item, initialRows: rows })}
        />
      </fieldset>
      <fieldset className="fa-stack">
        <legend>Summaries to show</legend>
        {summaries.map((summary, index) => {
          const update = (value) =>
            setSummaries(setItem(summaries, index, value))
          const field = choices.find((f) => f.id === summary.field)
          return (
            <div key={summary.id} className="fa-child fa-stack">
              <LocalText
                record={summary}
                locale="en"
                label="Summary name"
                required
                change={update}
              />
              <Field label="Answer to count">
                <select
                  required
                  value={summary.field || ''}
                  onChange={(e) =>
                    update({ ...summary, field: e.target.value, values: [] })
                  }
                >
                  <option value="">Choose an answer</option>
                  {choices.map((f) => (
                    <option key={f.id} value={f.id}>
                      {title(f.label)}
                    </option>
                  ))}
                </select>
              </Field>
              <fieldset>
                <legend>Count entries with these choices</legend>
                {(field?.options || []).map((o) => (
                  <Tick
                    key={o.id}
                    label={title(o.label)}
                    checked={summary.values.includes(o.id)}
                    onChange={(yes) =>
                      update({
                        ...summary,
                        values: yes
                          ? [...summary.values, o.id]
                          : summary.values.filter((v) => v !== o.id),
                      })
                    }
                  />
                ))}
              </fieldset>
              <Action
                onClick={() =>
                  setSummaries(summaries.filter((s) => s.id !== summary.id))
                }
              >
                Remove summary
              </Action>
            </div>
          )
        })}
        <Action
          disabled={!choices.length}
          onClick={() =>
            setSummaries([
              ...summaries,
              {
                id: newCode(summaries, 'summary-'),
                label: { en: '' },
                field: choices[0].id,
                values: [],
              },
            ])
          }
        >
          Add summary
        </Action>
      </fieldset>
    </>
  )
}
function Condition({ value, choices, change }) {
  const form = value?.all
    ? 'all'
    : value?.any
      ? 'any'
      : value?.id?.startsWith('source.')
        ? 'source'
        : value
          ? 'one'
          : 'always'
  const target = choices.find((q) => q.id === value?.id)
  return (
    <div className="fa-condition">
      <Field label="Display when">
        <Select
          value={form}
          options={{
            always: 'Always visible',
            one: 'An earlier answer matches',
            source: 'A Sai Connect value matches',
            all: 'All of these are true',
            any: 'At least one is true',
          }}
          onChange={(v) =>
            change(
              v === 'always'
                ? undefined
                : v === 'source'
                  ? { id: 'source.', values: [] }
                  : v === 'one'
                    ? { id: choices[0]?.id || '', values: [] }
                    : { [v]: [{ id: choices[0]?.id || '', values: [] }] },
            )
          }
        />
      </Field>
      {(form === 'one' || form === 'source') && (
        <>
          {form === 'source' ? (
            <Field label="Sai Connect data path">
              <input
                required
                value={value.id.slice(7)}
                onChange={(e) =>
                  change({ ...value, id: 'source.' + e.target.value })
                }
              />
            </Field>
          ) : (
            <Field label="Previous question">
              <select
                required
                value={value.id || ''}
                onChange={(e) => change({ id: e.target.value, values: [] })}
              >
                <option value="">Choose a question</option>
                {choices.map((q) => (
                  <option key={q.id} value={q.id}>
                    {displayCode(q)} · {title(q.label)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {target?.options?.length ? (
            <fieldset className="fa-checks">
              <legend>Matching answers</legend>
              {target.options.map((o) => (
                <Tick
                  key={o.id}
                  label={title(o.label) || o.id}
                  checked={value.values?.includes(o.id)}
                  onChange={(yes) =>
                    change({
                      ...value,
                      values: yes
                        ? [...(value.values || []), o.id]
                        : (value.values || []).filter((x) => x !== o.id),
                    })
                  }
                />
              ))}
            </fieldset>
          ) : (
            <Field label="Matching values" hint="Separate values with commas.">
              <input
                value={(value.values || []).join(',')}
                onChange={(e) =>
                  change({
                    ...value,
                    values: e.target.value.split(',').map((v) => v.trim()),
                  })
                }
              />
            </Field>
          )}
        </>
      )}
      {(form === 'all' || form === 'any') && (
        <>
          {value[form].map((v, i) => (
            <div className="fa-child" key={i}>
              <Condition
                value={v}
                choices={choices}
                change={(n) =>
                  change({
                    [form]: n
                      ? setItem(value[form], i, n)
                      : value[form].filter((_, j) => j !== i),
                  })
                }
              />
              <Action
                onClick={() =>
                  change({ [form]: value[form].filter((_, j) => j !== i) })
                }
              >
                Remove condition
              </Action>
            </div>
          ))}
          <Action
            icon={Plus}
            onClick={() =>
              change({
                [form]: [
                  ...value[form],
                  { id: choices[0]?.id || '', values: [] },
                ],
              })
            }
          >
            Add condition
          </Action>
        </>
      )}
    </div>
  )
}
function OptionsEditor({ item, change, locale }) {
  const dictionary = useQuestionDictionary()
  const options = item.options || []
  const patch = (i, option) =>
    change({ ...item, options: setItem(options, i, option) })
  return (
    <div className="fa-stack">
      {options.map((o, i) => (
        <div
          key={o._new ? 'new:' + o._new : o.id}
          className="fa-child fa-stack"
        >
          <div className="fa-choice-row">
            <LocalText
              record={o}
              locale={locale}
              label={
                'Answer choice ' + (i + 1) + (active(o) ? '' : ' · Inactive')
              }
              change={(n) => patch(i, n)}
              required={locale === 'en'}
              autoFocus={Boolean(o._new)}
            />
            <Order
              name={title(o.label, locale, dictionary) || o.id}
              index={i}
              count={options.length}
              onMove={(d) =>
                change({ ...item, options: move(options, i, i + d) })
              }
            />
          </div>
          <details>
            <summary>Choice settings</summary>
            <div className="fa-stack">
              <Field label="Choice code">
                <input
                  required
                  value={o.id}
                  readOnly={!o._new}
                  onChange={(e) => patch(i, { ...o, id: e.target.value })}
                />
              </Field>
              <div className="fa-line">
                <Tick
                  label="Active"
                  checked={active(o)}
                  onChange={(v) => patch(i, { ...o, active: v })}
                />
                <Tick
                  label="Must be chosen on its own"
                  checked={o.exclusive}
                  onChange={(v) => patch(i, { ...o, exclusive: v })}
                />
                <Tick
                  label="Ask for more details"
                  checked={o.detail}
                  onChange={(v) => patch(i, { ...o, detail: v })}
                />
                {o.detail && (
                  <LocalText
                    record={o}
                    prop="detailLabel"
                    label="What details should people give?"
                    locale={locale}
                    change={(n) => patch(i, n)}
                  />
                )}
              </div>
            </div>
          </details>
          {o._new && (
            <Action
              onClick={() =>
                change({ ...item, options: options.filter((_, j) => j !== i) })
              }
            >
              Remove choice
            </Action>
          )}
        </div>
      ))}
      <Action
        icon={Plus}
        onClick={() =>
          change({
            ...item,
            options: [
              ...options,
              {
                id: newCode(options, 'option-'),
                label: { en: '' },
                _new: newCode(options, 'draft-', '_new'),
              },
            ],
          })
        }
      >
        Add answer choice
      </Action>
    </div>
  )
}
function ValueEditor({ item, change, locale, nested = false, preceding = [] }) {
  const dictionary = useQuestionDictionary()
  const update = (k, v) => change({ ...item, [k]: v })
  const fields = item.fields || []
  const idsInput = (label, key) => (
    <Field label={label} hint="Enter the answer codes, separated by commas.">
      <input
        value={(item[key] || []).join(',')}
        onChange={(e) =>
          update(
            key,
            e.target.value
              ? e.target.value.split(',').map((v) => v.trim())
              : undefined,
          )
        }
      />
    </Field>
  )
  const numberInput = (label, key, bounds) => (
    <Field label={label}>
      <input
        type="number"
        {...bounds}
        step={item.type === 'decimal' ? 'any' : '1'}
        value={item[key] ?? ''}
        onChange={(e) =>
          update(
            key,
            e.target.value === '' ? undefined : Number(e.target.value),
          )
        }
      />
    </Field>
  )
  return (
    <>
      <div className="fa-cols">
        <Field label="How should people answer?">
          <Select
            value={item.type === 'choice' ? choiceLayout(item) : item.type}
            options={types}
            onChange={(v) => {
              const explicit = ['radio', 'dropdown'].includes(v)
              const type = explicit ? 'choice' : v
              const next = {
                ...item,
                type,
                choiceDisplay: explicit ? v : undefined,
              }
              if (type !== item.type) {
                delete next.min
                delete next.max
              }
              change(next)
            }}
          />
        </Field>
        <div className="fa-line">
          <Tick
            label="Required"
            checked={item.required}
            onChange={(v) => update('required', v)}
          />
          <Tick
            label="Read only"
            checked={item.readOnly}
            onChange={(v) => update('readOnly', v)}
          />
        </div>
      </div>
      {['choice', 'multi'].includes(item.type) && (
        <details className="fa-disclosure" open>
          <summary>Answer choices ({item.options?.length || 0})</summary>
          <OptionsEditor item={item} change={change} locale={locale} />
        </details>
      )}
      {item.type === 'multi' && (
        <fieldset className="fa-stack">
          <legend>How many options can people select?</legend>
          <div className="fa-cols">
            {numberInput('Minimum selections', 'min', {
              min: 0,
              max: item.max,
            })}
            {numberInput('Maximum selections', 'max', {
              min: Math.max(1, item.min || 0),
            })}
          </div>
          <small>
            Leave both limits blank for all applicable options. Use the same
            number in both fields for an exact count.
          </small>
          <span aria-live="polite">{selectionInstruction(item)}</span>
        </fieldset>
      )}
      {['decimal', 'number'].includes(item.type) && (
        <div className="fa-cols">
          {numberInput('Minimum value', 'min')}
          {numberInput('Maximum value (optional)', 'max')}
        </div>
      )}
      {['group', 'records'].includes(item.type) && (
        <details className="fa-disclosure" open>
          <summary>
            {item.type === 'group'
              ? 'Related answers together'
              : 'Details for each entry'}{' '}
            ({fields.length})
          </summary>
          <div className="fa-stack">
            {fields.map((f, i) => (
              <details key={i} className="fa-child">
                <summary>
                  {title(f.label, locale, dictionary) || f.id}{' '}
                  <small>{f.id}</small>
                </summary>
                <div className="fa-stack">
                  <Field label="Answer code">
                    <input
                      required
                      readOnly={!f._new}
                      value={f.id}
                      onChange={(e) =>
                        update(
                          'fields',
                          setItem(fields, i, { ...f, id: e.target.value }),
                        )
                      }
                    />
                  </Field>
                  <LocalText
                    record={f}
                    locale={locale}
                    label="Name of this answer"
                    change={(n) => update('fields', setItem(fields, i, n))}
                  />
                  <LocalText
                    record={f}
                    prop="help"
                    locale={locale}
                    label="Help for this answer"
                    change={(n) => update('fields', setItem(fields, i, n))}
                  />
                  <LocalText
                    record={f}
                    prop="instructions"
                    locale={locale}
                    label="Answer instructions"
                    multiline
                    change={(n) => update('fields', setItem(fields, i, n))}
                  />
                  <ValueEditor
                    item={f}
                    locale={locale}
                    nested
                    preceding={fields.slice(0, i)}
                    change={(n) => update('fields', setItem(fields, i, n))}
                  />
                  <Order
                    name={f.id}
                    index={i}
                    count={fields.length}
                    onMove={(d) => update('fields', move(fields, i, i + d))}
                  />
                </div>
              </details>
            ))}
            <Action
              icon={Plus}
              onClick={() =>
                update('fields', [
                  ...fields,
                  {
                    id: newCode(fields, 'field-'),
                    label: { en: '' },
                    type: 'text',
                    _new: true,
                  },
                ])
              }
            >
              Add another answer
            </Action>
            {item.type === 'records' && (
              <details className="fa-disclosure">
                <summary>Starting entries and rules</summary>
                <div className="fa-stack">
                  {numberInput('Minimum rows', 'minRows')}
                  {idsInput(
                    'Answer codes that identify a unique entry',
                    'uniqueBy',
                  )}
                  <Field label="Code that identifies fixed entries">
                    <input
                      value={item.fixedRowsBy || ''}
                      onChange={(e) =>
                        update('fixedRowsBy', e.target.value || undefined)
                      }
                    />
                  </Field>
                  <RecordSettings item={item} change={change} />
                </div>
              </details>
            )}
          </div>
        </details>
      )}
      {['number', 'decimal'].includes(item.type) && (
        <Tick
          label="Allow “I don’t know”"
          checked={item.unknown}
          onChange={(v) => update('unknown', v)}
        />
      )}
      {nested && (
        <details className="fa-disclosure">
          <summary>When to show this answer and what to accept</summary>
          <div className="fa-stack">
            <Condition
              value={item.when}
              choices={preceding}
              change={(v) => update('when', v)}
            />
            {['choice', 'multi'].includes(item.type) && (
              <Field label="Where Sai Connect lists the choices">
                <input
                  value={item.optionsSource || ''}
                  onChange={(e) =>
                    update('optionsSource', e.target.value || undefined)
                  }
                />
              </Field>
            )}
            <Field label="Answer code that sets the maximum">
              <input
                value={item.maxField || ''}
                onChange={(e) =>
                  update('maxField', e.target.value || undefined)
                }
              />
            </Field>
            {idsInput('Other answer codes that limit the maximum', 'maxFields')}
            {idsInput('Answer codes to add together', 'totalOf')}
          </div>
        </details>
      )}
    </>
  )
}
function IndicatorSettings({
  item,
  change,
  catalog,
  owner,
  includeEvidence = true,
}) {
  const update = (key, value) => change({ ...item, [key]: value })
  return (
    <div className="fa-stack">
      <Field label="Classification">
        <Select
          value={item.classification}
          options={Object.fromEntries(
            (catalog.indicatorClasses || []).map((c) => [
              c.code,
              c.code + ' · ' + c.name,
            ]),
          )}
          onChange={(v) => update('classification', v)}
        />
      </Field>
      <small>
        {
          catalog.indicatorClasses?.find((c) => c.code === item.classification)
            ?.description
        }
      </small>
      <Field label="Expected frequency">
        <input
          list="sdf-frequency-options"
          maxLength={100}
          value={item.requiredFrequency || ''}
          onChange={(e) => update('requiredFrequency', e.target.value)}
        />
      </Field>
      <datalist id="sdf-frequency-options">
        {[
          'Daily',
          'Weekly',
          'Monthly',
          'Quarterly',
          'Half-yearly',
          'Annually',
          'As required',
        ].map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <Tick
        label="Assess this indicator"
        checked={item.evaluationEnabled}
        onChange={(v) => update('evaluationEnabled', v)}
      />
      <Tick
        label="Use in the pillar grade"
        checked={item.pillarIncluded}
        onChange={(v) =>
          change({
            ...item,
            pillarIncluded: v,
            ...(v ? { overallIncluded: true } : {}),
          })
        }
      />
      <Tick
        label="Use directly in the overall grade"
        checked={item.overallIncluded ?? item.pillarIncluded}
        onChange={(v) => update('overallIncluded', v)}
      />
      <Tick
        label="Use when identifying support needs"
        checked={item.findingsIncluded}
        onChange={(v) => update('findingsIncluded', v)}
      />
      <Tick
        label="Include indicator in results"
        checked={item.inclusionEnabled}
        onChange={(v) => update('inclusionEnabled', v)}
      />
      <Tick
        label="Critical indicator"
        checked={item.critical}
        onChange={(v) => update('critical', v)}
      />
      <p className="fa-note" aria-live="polite">
        {[
          catalog.indicatorClasses?.find((c) => c.code === item.classification)
            ?.name,
          item.requiredFrequency,
          item.evaluationEnabled ? 'Assessment on' : 'Assessment off',
          item.pillarIncluded ? 'Pillar included' : 'Pillar excluded',
          (item.overallIncluded ?? item.pillarIncluded)
            ? 'Direct overall included'
            : 'Direct overall excluded',
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {[
        ['applicability', 'When this applies'],
        ['formula', 'Formula'],
        ['outcomeRules', 'How to interpret the answer'],
        ['findings', 'Findings'],
        ['responsibility', 'Responsibility'],
      ].map(([key, label]) => (
        <Field key={key} label={label}>
          <textarea
            value={item[key] || ''}
            onChange={(e) => update(key, e.target.value)}
          />
        </Field>
      ))}
      {includeEvidence && (
        <IndicatorEvidence {...{ item, change, catalog, owner }} />
      )}
    </div>
  )
}
function IndicatorEvidence({ item, change, catalog, owner }) {
  const update = (key, value) => change({ ...item, [key]: value })
  return (
    <div className="fa-stack">
      <fieldset className="fa-checks fa-scroll">
        <legend>Linked responses</legend>
        {catalog.questions
          .filter((q) => q.id !== owner?.id)
          .map((q) => (
            <Tick
              key={q.id}
              label={displayCode(q) + ' · ' + title(q.label)}
              checked={(item.questions || []).includes(q.id)}
              onChange={(v) =>
                update(
                  'questions',
                  v
                    ? [...(item.questions || []), q.id]
                    : (item.questions || []).filter((id) => id !== q.id),
                )
              }
            />
          ))}
      </fieldset>
      {(owner ? [owner.id, ...item.questions] : item.questions).map((id) => {
        const own = owner && id === owner.id
        const rule = (own ? item.responseInput : item.inputLinks?.[id]) || {}
        const editLink = (next) =>
          own
            ? update('responseInput', { ...rule, ...next })
            : update('inputLinks', {
                ...item.inputLinks,
                [id]: { ...rule, ...next },
              })
        const q = own ? owner : catalog.questions.find((v) => v.id === id)
        return (
          <details key={id} className="fa-disclosure">
            <summary>
              {own ? 'This response' : q ? displayCode(q) : id} · Evidence
              settings
            </summary>
            <Tick
              label="Use this evidence"
              checked={rule.active !== false}
              onChange={(active) => editLink({ active })}
            />
            <Field label="Source value">
              <Select
                value={rule.source || 'confirmed'}
                options={{
                  original: 'Original source',
                  manual: 'Manual response',
                  confirmed: 'Confirmed response',
                  derived: 'Calculated field',
                }}
                onChange={(source) => editLink({ source })}
              />
            </Field>
            {q?.fields?.length > 0 && (
              <Field label="Linked field">
                <select
                  value={rule.field || ''}
                  onChange={(e) => editLink({ field: e.target.value })}
                >
                  <option value="">Entire response</option>
                  {q.fields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {title(f.label)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </details>
        )
      })}
      <Field label="Other information from Sai Connect">
        <select
          multiple
          value={item.dataPoints || []}
          onChange={(e) =>
            update(
              'dataPoints',
              Array.from(e.target.selectedOptions, (o) => o.value),
            )
          }
        >
          {(catalog.dataPoints || []).map((p) => (
            <option key={p.id} value={p.id}>
              {title(p.label)}
            </option>
          ))}
        </select>
      </Field>
    </div>
  )
}
function DefinitionEditor({ editor, setEditor, frameworks }) {
  const locale = 'en'
  const { kind, item, catalog } = editor
  const numbered = kind === 'question' || kind === 'indicator'
  const parent = numbered && catalog.sections.find((s) => s.id === item.section)
  const savedNumber = numbered && (indicatorNumber(item) || item.id)
  const change = (next) => setEditor({ ...editor, item: next })
  const update = (k, v) => change({ ...item, [k]: v })
  const ordered = catalog.sections.flatMap((s) =>
    catalog.questions.filter((q) => q.section === s.id),
  )
  const position = ordered.findIndex((q) => q.id === item.id)
  const preceding = position < 0 ? ordered : ordered.slice(0, position)
  const details = (
    <div className="fa-stack">
      {kind === 'indicator' && (
        <p className="fa-note">
          Framework ·{' '}
          <strong>
            {title(frameworks.find((f) => f.id === editor.id)?.label)}
          </strong>
        </p>
      )}
      {numbered ? (
        <div className="fa-stack">
          <div className="fa-field">
            <span>Section / pillar</span>
            <strong>{sectionTitle(parent)}</strong>
          </div>
          <Field label="Indicator number">
            <span className="fa-number-input">
              <span aria-hidden="true">
                {sectionAbbreviation(item.section)}-
              </span>
              <input
                aria-label="Indicator number"
                required
                value={editor.number ?? savedNumber}
                maxLength={Math.max(
                  1,
                  119 - sectionAbbreviation(item.section).length,
                )}
                pattern={
                  !editor.isNew && editor.number === undefined
                    ? undefined
                    : '0*[1-9][0-9]*[A-Za-z]?'
                }
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    number:
                      !editor.isNew && e.target.value === savedNumber
                        ? undefined
                        : e.target.value,
                  })
                }
              />
            </span>
          </Field>
        </div>
      ) : (
        <Field
          label={
            kind === 'section' ? 'Section abbreviation' : 'Data point code'
          }
        >
          <input
            required
            readOnly={!editor.isNew}
            value={kind === 'section' ? sectionAbbreviation(item.id) : item.id}
            maxLength={kind === 'section' ? 116 : 250}
            pattern={kind === 'section' ? '[A-Z][A-Z0-9]*' : undefined}
            onChange={(e) =>
              update(
                'id',
                kind === 'section'
                  ? e.target.value.toUpperCase()
                  : e.target.value,
              )
            }
          />
        </Field>
      )}
      <LocalText
        record={item}
        locale={locale}
        label={kind === 'question' ? 'Question in English' : 'Name in English'}
        multiline={kind === 'question'}
        change={change}
        required={locale === 'en'}
      />
      <LocalText
        record={item}
        prop={kind === 'question' ? 'help' : 'description'}
        locale={locale}
        label={kind === 'question' ? 'Explanatory notes' : 'Description'}
        multiline
        change={change}
      />
      {kind === 'question' && (
        <LocalText
          record={item}
          prop="instructions"
          locale={locale}
          label="Answer instructions"
          multiline
          change={change}
        />
      )}
      <label className="fa-active-switch">
        <input
          type="checkbox"
          role="switch"
          checked={active(item)}
          onChange={(e) => update('active', e.target.checked)}
        />
        <span className="fa-switch-track" aria-hidden="true" />
        Active in this framework
      </label>
      {['question', 'section'].includes(kind) && (
        <fieldset className="fa-checks">
          <legend>Which units use this?</legend>
          {frameworks.map((f) => (
            <Tick
              key={f.id}
              label={title(f.label)}
              checked={editor.categories.includes(f.id)}
              onChange={(yes) =>
                setEditor({
                  ...editor,
                  categories: yes
                    ? [...editor.categories, f.id]
                    : editor.categories.filter((id) => id !== f.id),
                })
              }
            />
          ))}
          <small>
            Publish each changed category draft to apply its settings to new
            forms.
          </small>
        </fieldset>
      )}
      {kind === 'question' && (
        <Field
          label="Where should these edits apply?"
          hint="Shared edits update the English question and answer setup in each selected category. Each category keeps its own source, scoring and activation settings. Categories with their own version keep it."
        >
          <Select
            value={editor.scope}
            options={{
              shared: 'Share across selected categories',
              category: 'Keep a version for this category only',
            }}
            onChange={(scope) => setEditor({ ...editor, scope })}
          />
        </Field>
      )}
      {kind === 'section' ? (
        <Field label="Type of section">
          <Select
            value={item.kind}
            options={{
              profile: 'Unit profile',
              pillar: 'Developmental pillar',
              reflections: 'Reflections',
            }}
            onChange={(v) => update('kind', v)}
          />
        </Field>
      ) : kind === 'point' ? (
        <div className="fa-stack">
          {[
            ['path', 'Location in Sai Connect'],
            ['dataType', 'Value type'],
            ['schemaVersion', 'Sai Connect data version'],
            ['unit', 'Measurement unit'],
            ['referencePeriod', 'Reporting period'],
            ['endpoint', 'Sai Connect service'],
          ].map(([key, text]) => (
            <Field key={key} label={text}>
              <input
                required={key === 'path'}
                value={item[key] || ''}
                onChange={(e) => update(key, e.target.value)}
              />
            </Field>
          ))}
        </div>
      ) : null}
    </div>
  )
  if (!numbered) return details
  if (kind === 'indicator') {
    return (
      <EditorTabs
        label="Indicator settings"
        tabs={[
          { label: 'Details', content: details },
          {
            label: 'Assessment',
            content: (
              <IndicatorSettings
                item={item}
                change={change}
                catalog={catalog}
                includeEvidence={false}
              />
            ),
          },
          {
            label: 'Evidence',
            content: (
              <IndicatorEvidence
                item={item}
                change={change}
                catalog={catalog}
              />
            ),
          },
        ]}
      />
    )
  }
  const answers = (
    <div className="fa-stack">
      <Tick
        label="Allow “Not applicable”"
        checked={item.applicable}
        onChange={(v) => update('applicable', v)}
      />
      <ValueEditor item={item} change={change} locale={locale} />
      <details className="fa-disclosure">
        <summary>When to show this question</summary>
        <Condition
          value={item.when}
          choices={preceding}
          change={(v) => update('when', v)}
        />
      </details>
    </div>
  )
  const assessment = (
    <div className="fa-stack">
      {item.indicator ? (
        <IndicatorSettings
          catalog={catalog}
          owner={item}
          item={item.indicator}
          change={(v) => update('indicator', v)}
        />
      ) : (
        <Action
          onClick={() => update('indicator', { ...blank.question.indicator })}
        >
          Configure indicator settings
        </Action>
      )}
      <details className="fa-disclosure">
        <summary>More wording options</summary>
        <div className="fa-stack">
          <LocalText
            record={item}
            prop="subsection"
            label="Subheading"
            locale="en"
            change={change}
          />
          {item.unknown && (
            <LocalText
              record={item}
              prop="unknownLabel"
              label="Unknown answer label"
              locale="en"
              change={change}
            />
          )}
          {item.type === 'group' && (
            <LocalText
              record={item}
              prop="totalLabel"
              label="Total label"
              locale="en"
              change={change}
            />
          )}
        </div>
      </details>
    </div>
  )
  return (
    <EditorTabs
      label="Indicator settings"
      tabs={[
        { label: 'Details', content: details },
        { label: 'Answers', content: answers },
        { label: 'Assessment', content: assessment },
      ]}
    />
  )
}
function Preview({ catalog }) {
  const [locale, setLocale] = useState('en')
  return (
    <div className="fa-stack">
      <LocaleSelector locale={locale} setLocale={setLocale} />
      <QuestionLanguage locale={locale} release={catalog.translationReleaseId}>
        <PreviewQuestions catalog={catalog} locale={locale} />
      </QuestionLanguage>
    </div>
  )
}
function SampleData({ catalog, source, change }) {
  const points = catalog.dataPoints || []
  const [id, setId] = useState('')
  const point = points.find((p) => p.id === id)
  function findField(items) {
    for (const item of items || []) {
      if (point && (item.dataPoint === point.id || item.source === point.path))
        return item
      const child = findField(item.fields)
      if (child) return child
    }
  }
  const field =
    point &&
    (findField(catalog.questions) || {
      type: Object.hasOwn(types, point.dataType) ? point.dataType : 'text',
      label: point.label,
    })
  function setValue(value) {
    const data = structuredClone(source.data)
    let parent = data
    const path = point.path.split('.')
    for (const key of path.slice(0, -1)) {
      if (
        !Object.hasOwn(parent, key) ||
        !parent[key] ||
        typeof parent[key] !== 'object'
      )
        parent[key] = {}
      parent = parent[key]
    }
    if (value === undefined) delete parent[path.at(-1)]
    else parent[path.at(-1)] = value
    change({ data })
  }
  return (
    <div className="fa-stack">
      <Field label="Sample data point">
        <select value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Choose a data point</option>
          {points.map((p) => (
            <option key={p.id} value={p.id}>
              {title(p.label)}
            </option>
          ))}
        </select>
      </Field>
      {field && (
        <>
          <FieldEditor
            key={id}
            q={editableExample(field)}
            value={pathValue(source.data, point.path)}
            change={setValue}
          />
          <Action onClick={() => setValue(undefined)}>
            Clear sample value
          </Action>
        </>
      )}
    </div>
  )
}
function PreviewQuestions({ catalog, locale }) {
  const dictionary = useQuestionDictionary()
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [source, setSource] = useState({ data: {} })
  const list = visible(bindSources(catalog, source), answers, source)
  const position = Math.max(0, Math.min(index, list.length - 1))
  const q = list[position]
  return (
    <div className="fa-stack">
      <p className="fa-note">Preview responses stay in this window.</p>
      <details className="fa-disclosure">
        <summary>Try sample Sai Connect information</summary>
        <SampleData catalog={catalog} source={source} change={setSource} />
      </details>
      {q ? (
        <>
          <span className="fa-kicker">
            {sectionTitle(
              catalog.sections.find((s) => s.id === q.section),
              locale,
              dictionary,
            )}{' '}
            · {position + 1} of {list.length}
          </span>
          <h3>{title(q.label, locale, dictionary)}</h3>
          <QuestionGuidance q={q} lang={locale} />
          <FieldEditor
            key={q.id}
            q={q}
            lang={locale}
            value={materialize(q, answers[q.id], source)}
            change={(v) => setAnswers({ ...answers, [q.id]: v })}
            source={source}
          />
          <div className="fa-line">
            <Action disabled={!position} onClick={() => setIndex(position - 1)}>
              Previous
            </Action>
            <Action
              disabled={position === list.length - 1}
              onClick={() => setIndex(position + 1)}
            >
              Next
            </Action>
          </div>
        </>
      ) : (
        <p>No active questions are visible.</p>
      )}
    </div>
  )
}
const collection = {
  section: 'sections',
  question: 'questions',
  indicator: 'indicators',
  point: 'dataPoints',
}
const headings = {
  section: 'Sections and pillars',
  question: 'Questions / Indicators',
  point: 'Sai Connect Data Points',
  translations: 'Translations',
}
function definitionList(catalog, kind) {
  if (!catalog) return []
  return kind === 'question'
    ? [...catalog.questions, ...catalog.indicators]
    : catalog[collection[kind]] || []
}
function definitionKind(catalog, kind, item) {
  return kind === 'question' && catalog.indicators.includes(item)
    ? 'indicator'
    : kind
}
function Definitions({
  kind,
  catalog,
  editable,
  edit,
  changeOrder,
  filter,
  search,
  section,
  create,
  copyFrom,
  remove,
  frameworks,
}) {
  const [expanded, setExpanded] = useState({})
  const filtering = Boolean(section || search.trim() || filter !== 'all')
  const all = definitionList(catalog, kind)
  let group = all
  if (!['section', 'point'].includes(kind) && section)
    group = all.filter((x) => x.section === section)
  const visible = group.filter(
    (x) =>
      (filter === 'all' || (filter === 'active') === active(x)) &&
      (
        (kind === 'section' ? sectionAbbreviation(x.id) + ' ' : '') +
        displayCode(x) +
        ' ' +
        title(x.label)
      )
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const groups =
    kind === 'question'
      ? catalog.sections
          .map((parent) => ({
            parent,
            items: visible.filter((item) => item.section === parent.id),
          }))
          .filter(({ items }) => items.length)
      : [{ items: visible }]
  return (
    <div className="fa-stack">
      <div className="fa-heading-line">
        <div>
          <h3>{headings[kind]}</h3>
          <small>
            {visible.length} of {all.length} items
          </small>
        </div>
        {editable && (
          <div className="fa-line">
            <Action icon={Copy} onClick={copyFrom}>
              Use existing
            </Action>
            <Action icon={Plus} onClick={() => create()}>
              Add{' '}
              {kind === 'question'
                ? 'indicator'
                : kind === 'point'
                  ? 'information item'
                  : kind}
            </Action>
          </div>
        )}
      </div>
      {visible.length === 0 && (
        <p className="fa-note">No items match your search.</p>
      )}
      {visible.length > 0 && (
        <table className="fa-inventory" data-kind={kind}>
          <caption className="fa-sr">{headings[kind]}</caption>
          <colgroup>
            <col />
            {kind === 'section' && <col className="fa-col-count" />}
            <col className="fa-col-status" />
            <col className="fa-col-details" />
            {editable && <col className="fa-col-actions" />}
          </colgroup>
          <thead>
            <tr>
              <th>Item</th>
              {kind === 'section' && <th>Questions</th>}
              <th>Status</th>
              <th>
                {['question', 'section'].includes(kind)
                  ? 'Which units use this?'
                  : 'Details'}
              </th>
              {editable && <th>Actions</th>}
            </tr>
          </thead>
          {groups.map(({ parent, items }) => {
            const open = !parent || (expanded[parent.id] ?? filtering)
            const rowsId = parent && 'question-rows-' + parent.id
            return (
              <React.Fragment key={parent?.id || kind}>
                {parent && (
                  <tbody>
                    <tr className="fa-group-heading">
                      <th colSpan={editable ? 4 : 3}>
                        <button
                          type="button"
                          className="fa-group-toggle"
                          aria-expanded={open}
                          aria-controls={rowsId}
                          onClick={() =>
                            setExpanded((state) => ({
                              ...state,
                              [parent.id]: !open,
                            }))
                          }
                        >
                          <ChevronDown size={17} aria-hidden="true" />
                          {sectionTitle(parent) || parent.id}
                          <span>{items.length}</span>
                        </button>
                      </th>
                    </tr>
                  </tbody>
                )}
                <tbody id={rowsId || undefined}>
                  {open &&
                    items.map((item) => {
                      const rowKind = definitionKind(catalog, kind, item)
                      const sameGroup =
                        rowKind === 'question'
                          ? catalog.questions.filter(
                              (q) => q.section === item.section,
                            )
                          : all
                      const i = sameGroup.findIndex((v) => v.id === item.id)
                      return (
                        <tr key={rowKind + ':' + item.id}>
                          <td
                            data-label="Item"
                            className={parent ? 'fa-question-item' : undefined}
                          >
                            <small>
                              {rowKind === 'section'
                                ? sectionAbbreviation(item.id)
                                : displayCode(item)}
                            </small>
                            <b>
                              {kind === 'section'
                                ? sectionTitle(item)
                                : title(item.label)}
                            </b>
                            {!editable &&
                              (item.indicator || rowKind === 'indicator') && (
                                <Action
                                  icon={Eye}
                                  onClick={() => edit(item, rowKind)}
                                >
                                  View indicator settings
                                </Action>
                              )}
                            {rowKind === 'indicator' && (
                              <small>Evidence only</small>
                            )}
                          </td>
                          {kind === 'section' && (
                            <td data-label="Questions">
                              {
                                catalog.questions.filter(
                                  (q) => q.section === item.id,
                                ).length
                              }
                            </td>
                          )}
                          <td data-label="Status">
                            <span
                              className={
                                'fa-status ' + (active(item) ? 'is-active' : '')
                              }
                            >
                              {active(item) ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td
                            data-label={
                              ['question', 'section'].includes(kind)
                                ? 'Which units use this?'
                                : 'Details'
                            }
                          >
                            {['question', 'section'].includes(kind)
                              ? frameworks
                                  .filter((f) =>
                                    (f.draft || f.live)?.[
                                      collection[rowKind]
                                    ]?.some(
                                      (d) =>
                                        d.id === item.id &&
                                        d.categoryEnabled !== false,
                                    ),
                                  )
                                  .map((f) => title(f.label))
                                  .join(', ') || 'None'
                              : item.path}
                          </td>
                          {editable && (
                            <td data-label="Actions">
                              <div className="fa-line">
                                {rowKind !== 'indicator' && (
                                  <Order
                                    name={displayCode(item)}
                                    index={i}
                                    count={sameGroup.length}
                                    onMove={(d) =>
                                      changeOrder(
                                        kind,
                                        item.id,
                                        sameGroup[i + d].id,
                                      )
                                    }
                                  />
                                )}
                                <Action
                                  icon={Pencil}
                                  aria-label={'Edit ' + displayCode(item)}
                                  onClick={() => edit(item, rowKind)}
                                >
                                  Edit
                                </Action>
                                {rowKind === 'question' && (
                                  <Action
                                    aria-label={'Delete ' + displayCode(item)}
                                    onClick={() => remove(item)}
                                  >
                                    Delete
                                  </Action>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                </tbody>
              </React.Fragment>
            )
          })}
        </table>
      )}
    </div>
  )
}
function AccountEditor({ item, change, isNew, frameworks }) {
  const update = (key, value) => change({ ...item, [key]: value })
  return (
    <div className="fa-stack">
      <div className="fa-cols">
        <Field label="Mobile number">
          <input
            required
            pattern="[0-9]{10}"
            maxLength={10}
            inputMode="numeric"
            readOnly={!isNew}
            value={item.phone}
            onChange={(e) => update('phone', e.target.value)}
          />
        </Field>
        <Field label="Name">
          <input
            required
            value={item.name}
            onChange={(e) => update('name', e.target.value)}
          />
        </Field>
      </div>
      <Field label="Role">
        <Select
          value={item.role}
          options={roles}
          onChange={(v) =>
            change({ ...item, role: v, rights: [...roleDefaults[v]] })
          }
        />
      </Field>
      {item.role !== 'translator' && (
        <div className="fa-cols">
          {['state', 'district', 'samithi'].map((k) => (
            <Field
              key={k}
              label={k === 'samithi' ? 'Unit' : k[0].toUpperCase() + k.slice(1)}
            >
              <input
                value={item[k] || ''}
                onChange={(e) => update(k, e.target.value)}
              />
            </Field>
          ))}
          <Field label="Category">
            <input
              list="fa-categories"
              value={item.category || ''}
              onChange={(e) => update('category', e.target.value)}
            />
            <datalist id="fa-categories">
              {frameworks.map((f) => (
                <option key={f.id} value={f.id} />
              ))}
            </datalist>
          </Field>
        </div>
      )}
      {item.role === 'convenor' && (
        <Field
          label="Additional authorised unit numbers"
          hint="Enter registered convenor numbers separated by spaces."
        >
          <input
            defaultValue={(item.unitIds || []).join(' ')}
            onChange={(e) =>
              update(
                'unitIds',
                e.target.value.trim().split(/[ ,]+/).filter(Boolean),
              )
            }
          />
        </Field>
      )}
      <fieldset className="fa-checks">
        <legend>What this person can do</legend>
        {Object.entries(grants)
          .filter(([key]) => allowedRights(item.role).includes(key))
          .map(([k, v]) => (
            <Tick
              key={k}
              label={v}
              checked={(item.rights || []).includes(k)}
              disabled={item.role === 'translator'}
              onChange={(yes) =>
                update(
                  'rights',
                  yes
                    ? [...(item.rights || []), k]
                    : (item.rights || []).filter((x) => x !== k),
                )
              }
            />
          ))}
      </fieldset>
      <Tick
        label="Account active"
        checked={active(item)}
        onChange={(v) => update('active', v)}
      />
    </div>
  )
}
function withoutEditorKeys(value) {
  if (Array.isArray(value)) return value.map(withoutEditorKeys)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== '_new')
        .map(([key, v]) => [key, withoutEditorKeys(v)]),
    )
  return value
}
export function FrameworkAdmin({ state, api, refresh, onCycleSaved }) {
  const rights = state.rights || []
  const can = (right) => rights.includes(right)
  const frameworks = state.frameworks || []
  const tabs = [
    {
      id: 'framework',
      label: 'Frameworks',
      icon: Layers,
      show: can('configure') || can('publish'),
    },
    {
      id: 'cycles',
      label: 'Assessment cycles',
      icon: History,
      show: can('configure'),
    },
    {
      id: 'submissions',
      label: 'Submissions',
      icon: ArchiveRestore,
      show: can('reopen'),
    },
    {
      id: 'translations',
      label: 'Translations',
      icon: BookOpen,
      show: can('translate') && !can('configure') && !can('publish'),
    },
    { id: 'accounts', label: 'Accounts', icon: Users, show: can('users') },
    { id: 'audit', label: 'Change history', icon: History, show: can('audit') },
  ].filter((t) => t.show)
  const [tabId, setTab] = useState('')
  const tab = tabs.find((t) => t.id === tabId)?.id || tabs[0]?.id
  const [frameworkId, setFramework] = useState('samithi')
  const frame = frameworks.find((f) => f.id === frameworkId) || frameworks[0]
  const catalog = frame?.draft || frame?.live
  const [kind, setKind] = useState('question')
  const [term, setTerm] = useState('')
  const [filter, setFilter] = useState('all')
  const [section, setSection] = useState('')
  const [editor, setEditor] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const lock = useRef(false)
  const usedCodes = state.indicatorCodes || []
  const open = (next) => {
    setError('')
    setMessage('')
    if (next.mode === 'definition' && next.isNew) {
      if (next.kind === 'question' || next.kind === 'indicator') {
        next.number = suggestedNumber(next.item.section, usedCodes)
        next.item.id = questionId(next.item.section, next.number)
      } else
        next.item.id =
          next.kind === 'section' ? '' : 'point-' + crypto.randomUUID()
    }
    if (
      next.mode === 'definition' &&
      ['section', 'question'].includes(next.kind)
    ) {
      if (next.kind === 'question')
        next.scope = next.item.categoryOverride ? 'category' : 'shared'
      const key = collection[next.kind]
      next.categories = frameworks
        .filter(
          (f) =>
            (next.isNew && f.id === frame.id) ||
            (f.draft || f.live)?.[key]?.some(
              (d) => d.id === next.item.id && d.categoryEnabled !== false,
            ),
        )
        .map((f) => f.id)
    }
    next.revisions = Object.fromEntries(
      frameworks.map((f) => [f.id, f.draftRevision]),
    )
    setEditor(next)
  }
  const close = () => {
    if (!lock.current) {
      setEditor(null)
      setError('')
    }
  }
  async function run(action, data, success, after) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await api(action, data)
      setEditor(null)
      setMessage(
        result.keptVariants?.length
          ? success +
              ' Kept category-specific versions for ' +
              result.keptVariants.map((label) => title(label)).join(', ') +
              '.'
          : success,
      )
      after?.()
      await refresh()
    } catch (e) {
      setError(e?.message || 'The request could not be completed.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const base = () => ({ catalog, revision: frame.draftRevision, id: frame.id })
  const changeTab = (id) => {
    setTab(id)
    setTerm('')
    setFilter('all')
    setSection('')
    setMessage('')
    setError('')
  }
  const edit = (item, rowKind) =>
    open({
      mode: can('configure') ? 'definition' : 'inspect',
      kind: rowKind,
      item: structuredClone(item),
      ...base(),
    })
  function create(targetSection = section) {
    if (kind === 'question' && !targetSection) {
      open({ mode: 'chooseSection', section: '' })
      return
    }
    const item = {
      ...blank[kind],
      label: { en: '' },
      active: true,
    }
    if (!['section', 'point'].includes(kind))
      item.section = targetSection || catalog.sections[0]?.id || ''
    if (kind === 'question')
      item.options = [
        { id: 'yes', label: { en: 'Yes' } },
        { id: 'no', label: { en: 'No' } },
      ]
    open({ mode: 'definition', kind, item, isNew: true, ...base() })
  }
  function reorder(k, current, target) {
    const key = collection[k],
      items = catalog[key]
    const next = move(
      items,
      items.findIndex((x) => x.id === current),
      items.findIndex((x) => x.id === target),
    )
    run(
      'saveConfig',
      {
        id: frame.id,
        revision: frame.draftRevision,
        catalog: { ...catalog, [key]: next },
      },
      'Draft order saved.',
    )
  }
  function submit(e) {
    e.preventDefault()
    switch (editor.mode) {
      case 'chooseSection':
        create(editor.section)
        break
      case 'definition': {
        const key = collection[editor.kind]
        const items = editor.catalog[key] || []
        const next = withoutEditorKeys(editor.item)
        if (
          ['question', 'indicator'].includes(editor.kind) &&
          editor.number !== undefined
        ) {
          const code = questionId(next.section, editor.number)
          if (!code) {
            setError('Enter a number such as 04 or 01a.')
            return
          }
          if (editor.isNew) next.id = code
          if (next.id === code) delete next.indicatorNumber
          else
            next.indicatorNumber = code.slice(
              sectionAbbreviation(next.section).length + 1,
            )
        }
        if (!title(next.label).trim()) {
          setError('Enter a name or question in English.')
          return
        }
        if (['section', 'question'].includes(editor.kind)) {
          run(
            'saveDefinition',
            {
              id: editor.id,
              kind: editor.kind,
              item: next,
              isNew: Boolean(editor.isNew),
              categories: editor.categories,
              scope: editor.scope,
              revisions: editor.revisions,
            },
            'Category drafts saved.',
          )
          break
        }
        const newList = editor.isNew
          ? [...items, next]
          : items.map((x) => (x.id === next.id ? next : x))
        run(
          'saveConfig',
          {
            id: editor.id,
            revision: editor.revision,
            catalog: { ...editor.catalog, [key]: newList },
            newIndicator:
              editor.kind === 'indicator' && editor.isNew ? next.id : undefined,
          },
          'Item saved to the draft.',
        )
        break
      }
      case 'deleteQuestion':
        run(
          'deleteQuestion',
          {
            id: frame.id,
            kind: 'question',
            item: { id: editor.item.id },
            revisions: editor.revisions,
          },
          'Question removed from the category draft.',
        )
        break
      case 'period':
        run(
          'saveConfig',
          {
            id: editor.id,
            revision: editor.revision,
            catalog: { ...editor.catalog, period: editor.period },
          },
          'Reporting period saved to draft.',
        )
        break
      case 'restore':
        run(
          'restoreConfig',
          {
            id: editor.id,
            version: Number(editor.version),
            revision: editor.revision,
          },
          'The selected version has been restored to a new draft.',
        )
        break
      case 'clone':
        run(
          'cloneFramework',
          {
            id: editor.id,
            newId: editor.newId.trim(),
            label: editor.label.trim(),
          },
          'Framework cloned.',
          () => {
            setFramework(editor.newId.trim())
            setSection('')
            setTerm('')
          },
        )
        break
      case 'publish':
        run(
          'publishConfig',
          { id: editor.id, revision: editor.revision },
          'A new framework version has been published.',
        )
        break
      case 'account':
        run('saveAccount', { account: editor.item }, 'Account settings saved.')
        break
      case 'reopen':
        run(
          'reopenForm',
          {
            phone: editor.item.phone,
            revision: editor.item.revision,
            reason: editor.reason.trim(),
          },
          'Submission reopened for the convenor.',
        )
        break
      case 'import': {
        const source = frameworks.find((f) => f.id === editor.source)
        const sourceCatalog = source?.draft || source?.live
        const selected = definitionList(sourceCatalog, editor.kind).find(
          (item) =>
            definitionKind(sourceCatalog, editor.kind, item) + ':' + item.id ===
            editor.definition,
        )
        if (!selected) {
          setError('Choose an item to copy.')
          return
        }
        const kind = definitionKind(sourceCatalog, editor.kind, selected)
        const item = englishCopy(selected)
        delete item.indicatorNumber
        if (section && ['question', 'indicator'].includes(kind))
          item.section = section
        if (
          !['section', 'point'].includes(kind) &&
          !editor.catalog.sections.some((s) => s.id === item.section)
        )
          item.section = section || editor.catalog.sections[0]?.id || ''
        if (
          kind === 'indicator' &&
          !editor.catalog.sections.some(
            (s) => s.id === item.section && s.kind === 'pillar',
          )
        )
          item.section =
            editor.catalog.sections.find((s) => s.kind === 'pillar')?.id || ''
        if (kind === 'indicator')
          item.questions = (item.questions || []).filter((id) =>
            editor.catalog.questions.some((q) => q.id === id),
          )
        open({ ...editor, kind, mode: 'definition', isNew: true, item })
        break
      }
    }
  }
  const updateEditor = (k, v) => setEditor({ ...editor, [k]: v })
  const source = frameworks.find((f) => f.id === editor?.source)
  const searchRows = (rows) =>
    rows.filter((row) =>
      Object.values(row).some(
        (v) =>
          typeof v === 'string' &&
          v.toLowerCase().includes(term.trim().toLowerCase()),
      ),
    )
  const modalTitles = {
    chooseSection: 'Choose a section or pillar',
    deleteQuestion: 'Delete indicator',
    period: 'Reporting period',
    definition:
      (editor?.isNew ? 'Add ' : 'Edit ') +
      (editor?.kind === 'question' ? 'indicator' : editor?.kind || ''),
    preview: 'Questionnaire preview',
    inspect: 'Indicator settings',
    publish: 'Publish framework version',
    clone: 'Copy framework',
    restore: 'Restore a published version',
    import: 'Copy an existing item',
    reopen: 'Reopen submission',
    account: editor?.isNew ? 'Add account' : 'Edit account',
  }
  return (
    <section className="fa-workspace" aria-label="Framework administration">
      <nav className="fa-tabs" aria-label="Administration areas">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => changeTab(id)}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
      </nav>
      {message && (
        <div role="status" className="fa-success">
          <CheckCircle2 size={18} />
          {message}
        </div>
      )}
      {error && !editor && (
        <div role="alert" className="fa-error">
          {error}
        </div>
      )}
      {tab === 'framework' && frame && catalog && (
        <>
          <div className="fa-frame">
            <div className="fa-frame-name">
              <Field label="Select framework">
                <select
                  value={frame.id}
                  onChange={(e) => {
                    setFramework(e.target.value)
                    setSection('')
                    setTerm('')
                    setMessage('')
                    setError('')
                  }}
                >
                  {frameworks.map((f) => (
                    <option key={f.id} value={f.id}>
                      {title(f.label) || f.id}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="fa-line">
                <span className="fa-pill">Published v{frame.published}</span>
                <span className="fa-pill warm">
                  {frame.draft
                    ? 'Draft ' + frame.draftRevision
                    : 'Live version'}
                </span>
              </div>
            </div>
            <div className="fa-actions">
              {can('configure') && (
                <Action
                  icon={History}
                  onClick={() =>
                    open({
                      mode: 'period',
                      ...base(),
                      period: { ...catalog.period },
                    })
                  }
                >
                  Reporting period
                </Action>
              )}
              {can('configure') && (frame.versions || []).length > 0 && (
                <Action
                  icon={History}
                  onClick={() =>
                    open({ mode: 'restore', version: '', ...base() })
                  }
                >
                  Version history
                </Action>
              )}
              {can('configure') && (
                <Action
                  icon={Copy}
                  onClick={() =>
                    open({ mode: 'clone', id: frame.id, newId: '', label: '' })
                  }
                >
                  Copy framework
                </Action>
              )}
              <Action
                icon={Eye}
                onClick={() => open({ mode: 'preview', catalog })}
              >
                Preview
              </Action>
              {can('publish') && (
                <Action
                  icon={ShieldCheck}
                  tone="accent"
                  disabled={!frame.draft || busy}
                  onClick={() => open({ mode: 'publish', ...base() })}
                >
                  Publish draft
                </Action>
              )}
            </div>
          </div>
          <div className="fa-layout">
            <aside className="fa-index">
              <h2>Configuration</h2>
              {[
                [BookOpen, 'section'],
                [ListChecks, 'question'],
                [GitBranch, 'point'],
                [Languages, 'translations'],
              ].map(([Icon, k]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={k === kind}
                  onClick={() => {
                    setKind(k)
                    setTerm('')
                    setFilter('all')
                    setSection('')
                  }}
                >
                  <Icon size={17} />
                  <span>{headings[k]}</span>
                  {k !== 'translations' && (
                    <small>{definitionList(catalog, k).length}</small>
                  )}
                </button>
              ))}
            </aside>
            {kind === 'translations' ? (
              <Translations
                key={frame.id}
                frame={frame.id}
                canApprove={can('publish')}
                onSaved={refresh}
              />
            ) : (
              <div className="fa-panel fa-config-panel">
                <div className="fa-filters">
                  <Field label="Find an item">
                    <span className="fa-search">
                      <Search size={16} />
                      <input
                        type="search"
                        placeholder={
                          kind === 'section'
                            ? 'Name or section abbreviation'
                            : kind === 'question'
                              ? 'Name, indicator number or question ID'
                              : 'Name or data point code'
                        }
                        value={term}
                        onChange={(e) => setTerm(e.target.value)}
                      />
                    </span>
                  </Field>
                  {!['section', 'point'].includes(kind) && (
                    <Field label="Section">
                      <select
                        value={section}
                        onChange={(e) => setSection(e.target.value)}
                      >
                        <option value="">All sections</option>
                        {catalog.sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {sectionTitle(s) || s.id}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <Field label="Status">
                    <Select
                      value={filter}
                      options={{
                        all: 'All statuses',
                        active: 'Active',
                        inactive: 'Inactive',
                      }}
                      onChange={setFilter}
                    />
                  </Field>
                </div>
                <fieldset className="fa-unset" disabled={busy}>
                  <Definitions
                    key={JSON.stringify([
                      frame.id,
                      kind,
                      term.trim(),
                      section,
                      filter,
                    ])}
                    kind={kind}
                    catalog={catalog}
                    editable={can('configure')}
                    edit={edit}
                    changeOrder={reorder}
                    filter={filter}
                    search={term}
                    section={section}
                    create={create}
                    frameworks={frameworks}
                    remove={(item) => open({ mode: 'deleteQuestion', item })}
                    copyFrom={() =>
                      open({
                        mode: 'import',
                        kind,
                        ...base(),
                        source:
                          frameworks.find((f) => f.id !== frame.id)?.id ||
                          frame.id,
                        definition: '',
                      })
                    }
                  />
                </fieldset>
              </div>
            )}
          </div>
        </>
      )}
      {tab === 'framework' && !catalog && (
        <p className="fa-note">No frameworks are available to this account.</p>
      )}
      {tab === 'cycles' && (
        <CycleAdmin
          renderSettings={(props) => (
            <IndicatorSettings {...props} includeEvidence={false} />
          )}
          onSaved={onCycleSaved}
          cycles={state.cycles}
          frameworks={frameworks}
          api={api}
          refresh={refresh}
        />
      )}
      {tab === 'translations' && (
        <Translations
          frameworks={frameworks}
          frame={frame?.id}
          onFrameworkChange={setFramework}
          editable
        />
      )}
      {['accounts', 'audit', 'submissions'].includes(tab) && (
        <div className="fa-panel fa-stack">
          <div className="fa-heading-line">
            <h2>{tabs.find((t) => t.id === tab)?.label}</h2>
            {tab === 'accounts' && (
              <Action
                icon={Plus}
                onClick={() =>
                  open({
                    mode: 'account',
                    isNew: true,
                    item: {
                      phone: '',
                      name: '',
                      role: 'convenor',
                      active: true,
                      rights: [],
                    },
                  })
                }
              >
                Add account
              </Action>
            )}
          </div>
          <Field
            label={
              tab === 'audit'
                ? 'Search audit events'
                : 'Search by name, number or unit'
            }
          >
            <span className="fa-search">
              <Search size={16} />
              <input
                type="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </span>
          </Field>
          {tab === 'accounts' &&
            searchRows(state.accounts || []).map((a) => (
              <article key={a.phone} className="fa-record">
                <div className="fa-record-info">
                  <div className="fa-id">
                    {roles[a.role] || a.role}{' '}
                    <span>{active(a) ? 'Active' : 'Inactive'}</span>
                  </div>
                  <b>{a.name}</b>
                  <small>
                    {[a.phone, a.samithi, a.district, a.state]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <Action
                  icon={Pencil}
                  onClick={() =>
                    open({ mode: 'account', item: structuredClone(a) })
                  }
                >
                  Edit
                </Action>
              </article>
            ))}
          {tab === 'submissions' &&
            searchRows(state.submissions || []).map((a) => (
              <article key={a.phone} className="fa-record">
                <div className="fa-record-info">
                  <div className="fa-id">
                    {a.has_submitted ? 'Submitted' : 'In progress'} · Revision{' '}
                    {a.revision}
                  </div>
                  <b>{a.samithi || a.name}</b>
                  <small>
                    {[a.name, a.phone, a.version ? 'Version ' + a.version : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                {a.has_submitted && state.cycle.writable && (
                  <Action
                    icon={ArchiveRestore}
                    onClick={() =>
                      open({ mode: 'reopen', item: a, reason: '' })
                    }
                  >
                    Reopen
                  </Action>
                )}
              </article>
            ))}
          {tab === 'audit' &&
            searchRows(state.audit || []).map((log, i) => (
              <article className="fa-record" key={log.id || i}>
                <div className="fa-record-info">
                  <div className="fa-id">
                    {new Date(log.created_at).toLocaleString('en-IN')}
                  </div>
                  <b>{actionNames[log.action] || log.action}</b>
                  <small>{log.actor}</small>
                  {log.detail && (
                    <details>
                      <summary>What changed</summary>
                      <pre>
                        {typeof log.detail === 'string'
                          ? log.detail
                          : JSON.stringify(log.detail, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              </article>
            ))}
          {!searchRows(state[tab === 'audit' ? 'audit' : tab] || []).length && (
            <p className="fa-note">No matching records.</p>
          )}
        </div>
      )}
      {editor && (
        <AdminDialog
          title={modalTitles[editor.mode]}
          onClose={close}
          drawer={['definition', 'account', 'inspect', 'period'].includes(
            editor.mode,
          )}
        >
          {editor.mode === 'preview' ? (
            <div className="fa-dialog-body">
              <Preview catalog={editor.catalog} />
            </div>
          ) : editor.mode === 'inspect' ? (
            <div className="fa-dialog-body">
              <h3>{title(editor.item.label)}</h3>
              <fieldset className="fa-unset" disabled>
                <IndicatorSettings
                  item={editor.item.indicator || editor.item}
                  catalog={editor.catalog}
                  owner={editor.kind === 'question' ? editor.item : undefined}
                />
              </fieldset>
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className="fa-dialog-body fa-stack">
                {editor.mode === 'chooseSection' && (
                  <Field label="Section / pillar">
                    <select
                      required
                      value={editor.section}
                      onChange={(e) => updateEditor('section', e.target.value)}
                    >
                      <option value="">Choose a section or pillar</option>
                      {catalog.sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {sectionTitle(s)}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {editor.mode === 'definition' && (
                  <DefinitionEditor
                    frameworks={frameworks}
                    editor={editor}
                    setEditor={setEditor}
                  />
                )}
                {editor.mode === 'deleteQuestion' && (
                  <p>
                    Remove {displayCode(editor.item)} from the{' '}
                    {title(frame.label)} draft? Existing published forms keep
                    their copy.
                  </p>
                )}
                {editor.mode === 'clone' && (
                  <>
                    <p>
                      Copy the framework into an independent category
                      configuration.
                    </p>
                    <Field label="Code for the new framework">
                      <input
                        required
                        pattern="[A-Za-z0-9_.\-]+"
                        value={editor.newId}
                        onChange={(e) => updateEditor('newId', e.target.value)}
                      />
                    </Field>
                    <Field label="Framework name">
                      <input
                        required
                        value={editor.label}
                        onChange={(e) => updateEditor('label', e.target.value)}
                      />
                    </Field>
                  </>
                )}
                {editor.mode === 'period' && (
                  <div className="fa-stack">
                    {['from', 'to'].map((k) => (
                      <Field
                        key={k}
                        label={k === 'from' ? 'Start date' : 'End date'}
                      >
                        <input
                          type="date"
                          required
                          value={editor.period[k] || ''}
                          onChange={(e) =>
                            updateEditor('period', {
                              ...editor.period,
                              [k]: e.target.value,
                            })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                )}
                {editor.mode === 'restore' && (
                  <>
                    <p>
                      Restore a published snapshot into the working draft. This
                      replaces any existing draft. The changes take effect when
                      an approver publishes the draft.
                    </p>
                    <Field label="Published version">
                      <select
                        required
                        value={editor.version}
                        onChange={(e) =>
                          updateEditor('version', e.target.value)
                        }
                      >
                        <option value="">Choose a version</option>
                        {[...(frame.versions || [])]
                          .sort((a, b) => b - a)
                          .map((v) => (
                            <option key={v} value={v}>
                              Version {v}
                              {v === frame.published ? ' · Current' : ''}
                            </option>
                          ))}
                      </select>
                    </Field>
                  </>
                )}
                {editor.mode === 'publish' && (
                  <p>
                    Publish draft revision {editor.revision} of{' '}
                    <b>{title(frame.label) || frame.id}</b> as the next
                    published version?
                  </p>
                )}
                {editor.mode === 'account' && (
                  <AccountEditor
                    item={editor.item}
                    isNew={editor.isNew}
                    frameworks={frameworks}
                    change={(v) => updateEditor('item', v)}
                  />
                )}
                {editor.mode === 'reopen' && (
                  <>
                    <p>
                      Allow <b>{editor.item.name}</b> to revise the submission
                      for {editor.item.samithi}. The reason will be recorded in
                      the audit history.
                    </p>
                    <Field label="Reason for reopening">
                      <textarea
                        required
                        minLength={4}
                        value={editor.reason}
                        onChange={(e) => updateEditor('reason', e.target.value)}
                      />
                    </Field>
                  </>
                )}
                {editor.mode === 'import' && (
                  <>
                    <Field label="Copy from framework">
                      <select
                        value={editor.source}
                        onChange={(e) =>
                          setEditor({
                            ...editor,
                            source: e.target.value,
                            definition: '',
                          })
                        }
                      >
                        {frameworks.map((f) => (
                          <option key={f.id} value={f.id}>
                            {title(f.label) || f.id}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Item to copy">
                      <select
                        required
                        value={editor.definition}
                        onChange={(e) =>
                          updateEditor('definition', e.target.value)
                        }
                      >
                        <option value="">Choose a definition</option>
                        {definitionList(
                          source?.draft || source?.live,
                          editor.kind,
                        ).map((d) => {
                          const key =
                            definitionKind(
                              source.draft || source.live,
                              editor.kind,
                              d,
                            ) +
                            ':' +
                            d.id
                          return (
                            <option key={key} value={key}>
                              {displayCode(d)} · {title(d.label)}
                            </option>
                          )
                        })}
                      </select>
                    </Field>
                  </>
                )}
                {error && (
                  <p role="alert" className="fa-error">
                    {error}
                  </p>
                )}
              </div>
              <div className="fa-dialog-foot">
                <Action onClick={close} disabled={busy}>
                  Cancel
                </Action>
                <button
                  className="fa-action accent"
                  type="submit"
                  disabled={busy}
                >
                  {busy
                    ? 'Saving…'
                    : {
                        chooseSection: 'Continue',
                        deleteQuestion: 'Delete from draft',
                        definition: 'Save draft',
                        restore: 'Restore to draft',
                        period: 'Save reference period',
                        clone: 'Copy framework',
                        publish: 'Publish version',
                        account: 'Save account',
                        reopen: 'Reopen submission',
                        import: 'Review item',
                      }[editor.mode]}
                </button>
              </div>
            </form>
          )}
        </AdminDialog>
      )}
    </section>
  )
}
export default FrameworkAdmin
