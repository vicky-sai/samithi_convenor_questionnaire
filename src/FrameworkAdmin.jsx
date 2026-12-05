import { QuestionLanguage, useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useEffect, useRef, useState } from 'react'
import {
  Activity,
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
  X,
} from 'lucide-react'
import { languages } from './data/catalog.js'
import {
  label as title,
  sectionTitle,
  visible,
  bindSources,
  materialize,
} from './framework.js'
import { CycleAdmin } from './CycleAdmin.jsx'
import { FieldEditor } from './Fields.jsx'
import './admin.css'

const types = {
  radio: 'Radio buttons (single select)',
  dropdown: 'Dropdown (single select)',
  choice: 'Single select (automatic layout)',
  multi: 'Multi-select (checkboxes)',
  number: 'Whole number',
  decimal: 'Decimal number',
  text: 'Text',
  date: 'Date',
  group: 'Grouped fields',
  records: 'Repeatable records',
}
const roles = {
  convenor: 'Convenor',
  dp: 'District office bearer',
  state: 'State office bearer',
  national: 'National leadership',
  config: 'Configuration administrator',
  approver: 'Approver',
  admin: 'System administrator',
}
const grants = {
  configure: 'Configure frameworks',
  publish: 'Publish versions',
  reopen: 'Reopen submissions',
  users: 'Manage accounts',
  audit: 'View audit history',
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
  question: { type: 'choice', choiceDisplay: 'radio', required: true },
  indicator: { classification: 'C', questions: [] },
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
    <Field label="Editing language">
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
  const dictionary = useQuestionDictionary()
  const generated = Object.hasOwn(dictionary, value.en)
    ? dictionary[value.en]
    : undefined
  const Control = multiline ? 'textarea' : 'input'
  return (
    <Field
      label={label}
      hint={
        locale !== 'en' && value.en
          ? [
              generated && !value[locale] && 'Machine translation',
              'English · ' + value.en,
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
    >
      <Control
        autoFocus={autoFocus}
        value={value[locale] ?? generated ?? ''}
        lang={locale}
        dir="auto"
        required={required}
        placeholder={locale !== 'en' ? value.en || '' : undefined}
        onChange={(e) =>
          change({ ...record, [prop]: { ...value, [locale]: e.target.value } })
        }
      />
    </Field>
  )
}
function Sheet({ title: heading, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className="fa-dialog"
      aria-label={heading}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="fa-dialog-head">
        <h2>{heading}</h2>
        <Action icon={X} aria-label="Close editor" onClick={onClose} />
      </div>
      {children}
    </dialog>
  )
}
function ExtraJson({
  label,
  value,
  change,
  shape = Array.isArray(value) ? 'array' : 'object',
  nullable = value == null,
}) {
  const [raw, setRaw] = useState(() => JSON.stringify(value ?? null, null, 2))
  const [error, setError] = useState('')
  useEffect(() => setRaw(JSON.stringify(value ?? null, null, 2)), [value])
  return (
    <Field
      label={label}
      hint={error || 'Edit valid JSON to update this definition.'}
    >
      <textarea
        rows={5}
        value={raw}
        spellCheck="false"
        onChange={(e) => {
          setRaw(e.target.value)
          try {
            const parsed = JSON.parse(e.target.value)
            const isExpected =
              shape === 'array'
                ? Array.isArray(parsed)
                : parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            if (!(isExpected || (parsed === null && nullable)))
              throw new Error('shape')
            change(parsed)
            setError('')
            e.target.setCustomValidity('')
          } catch {
            const feedback =
              'Enter a valid JSON ' + shape + (nullable ? ' or null' : '') + '.'
            setError(feedback)
            e.target.setCustomValidity(feedback)
          }
        }}
      />
    </Field>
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
            one: 'A previous response matches',
            source: 'A Sai Connect value matches',
            all: 'All conditions match',
            any: 'Any condition matches',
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
                    {q.id} · {title(q.label)}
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
const PointContext = React.createContext([])
function SourceEditor({ item, change }) {
  const points = React.useContext(PointContext)
  const update = (k, v) => change({ ...item, [k]: v })
  return (
    <details className="fa-disclosure">
      <summary>Sai Connect source mapping</summary>
      <div className="fa-stack">
        <Field label="Linked data point">
          <select
            value={item.dataPoint || ''}
            onChange={(e) => update('dataPoint', e.target.value || undefined)}
          >
            <option value="">Custom mapping</option>
            {points.map((p) => (
              <option key={p.id} value={p.id}>
                {title(p.label)} · {p.path}
              </option>
            ))}
          </select>
        </Field>
        {!item.dataPoint && (
          <Field
            label="Source path"
            hint="Use the dotted path in the unit’s approved Sai Connect payload."
          >
            <input
              value={item.source || ''}
              onChange={(e) => update('source', e.target.value || undefined)}
            />
          </Field>
        )}
        <div className="fa-cols">
          <Field label="Input mode">
            <Select
              value={
                item.sourceMode ||
                (item.readOnly && item.source
                  ? 'readOnly'
                  : item.source
                    ? 'prefill'
                    : 'manual')
              }
              options={{
                parallel: 'Parallel source and manual values',
                readOnly: 'Read-only source',
                prefill: 'Prefill and allow correction',
                manual: 'Manual only',
                backend: 'Backend only',
              }}
              onChange={(v) => update('sourceMode', v)}
            />
          </Field>
          <Field label="When the source is missing">
            <Select
              value={
                item.fallback || (item.readOnly ? 'unavailable' : 'manual')
              }
              options={{
                manual: 'Allow manual input',
                unavailable: 'Mark unavailable',
              }}
              onChange={(v) => update('fallback', v)}
            />
          </Field>
        </div>
        <details className="fa-disclosure">
          <summary>Source-to-option ID mapping</summary>
          <ExtraJson
            label="Source value to answer ID"
            value={item.optionMap || null}
            change={(v) => update('optionMap', v || undefined)}
          />
        </details>
      </div>
    </details>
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
        <div key={o._new ? 'new:' + o._new : o.id} className="fa-child fa-stack">
          <div className="fa-choice-row">
            <LocalText
              record={o}
              locale={locale}
              label={'Answer choice ' + (i + 1) + (active(o) ? '' : ' · Inactive')}
              change={(n) => patch(i, n)}
              required={locale === 'en'}
              autoFocus={Boolean(o._new)}
            />
            <Order
              name={title(o.label, locale, dictionary) || o.id}
              index={i}
              count={options.length}
              onMove={(d) => change({ ...item, options: move(options, i, i + d) })}
            />
          </div>
          <details>
            <summary>Choice settings</summary>
            <div className="fa-stack">
              <Field label="Option ID">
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
                  label="Exclusive answer"
                  checked={o.exclusive}
                  onChange={(v) => patch(i, { ...o, exclusive: v })}
                />
                <Tick
                  label="Ask for supporting text"
                  checked={o.detail}
                  onChange={(v) => patch(i, { ...o, detail: v })}
                />
                {o.detail && (
                  <LocalText
                    record={o}
                    prop="detailLabel"
                    label="Supporting text prompt"
                    locale={locale}
                    change={(n) => patch(i, n)}
                  />
                )}
              </div>
            </div>
          </details>
          {o._new && (
            <Action
              onClick={() => change({ ...item, options: options.filter((_, j) => j !== i) })}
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
    <Field label={label} hint="Separate field IDs with commas.">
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
  const numberInput = (label, key) => (
    <Field label={label}>
      <input
        type="number"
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
        <Field label="Response type">
          <Select
            value={
              item.type === 'choice'
                ? item.choiceDisplay || 'choice'
                : item.type
            }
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
      {['multi', 'decimal', 'number'].includes(item.type) && (
        <div className="fa-cols">
          {numberInput(
            item.type === 'multi' ? 'Minimum selections' : 'Minimum value',
            'min',
          )}
          {numberInput(
            item.type === 'multi'
              ? 'Maximum selections (optional)'
              : 'Maximum value (optional)',
            'max',
          )}
        </div>
      )}
      {['group', 'records'].includes(item.type) && (
        <details className="fa-disclosure" open>
          <summary>
            {item.type === 'group' ? 'Grouped fields' : 'Record fields'} (
            {fields.length})
          </summary>
          <div className="fa-stack">
            {fields.map((f, i) => (
              <details key={i} className="fa-child">
                <summary>
                  {title(f.label, locale, dictionary) || f.id}{' '}
                  <small>{f.id}</small>
                </summary>
                <div className="fa-stack">
                  <Field label="Field ID">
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
                    label="Field label"
                    change={(n) => update('fields', setItem(fields, i, n))}
                  />
                  <LocalText
                    record={f}
                    prop="help"
                    locale={locale}
                    label="Field help"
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
              Add field
            </Action>
            {item.type === 'records' && (
              <details className="fa-disclosure">
                <summary>Record validation and defaults</summary>
                <div className="fa-stack">
                  {numberInput('Minimum rows', 'minRows')}
                  {idsInput('Unique combination of field IDs', 'uniqueBy')}
                  <Field label="Fixed row field ID">
                    <input
                      value={item.fixedRowsBy || ''}
                      onChange={(e) =>
                        update('fixedRowsBy', e.target.value || undefined)
                      }
                    />
                  </Field>
                  <ExtraJson
                    label="Initial records"
                    value={item.initialRows || []}
                    change={(v) => update('initialRows', v)}
                  />
                  <ExtraJson
                    label="Summary definitions"
                    value={item.summaries || []}
                    change={(v) => update('summaries', v)}
                  />
                </div>
              </details>
            )}
          </div>
        </details>
      )}
      {['number', 'decimal'].includes(item.type) && (
        <Tick
          label="Allow an explicit unknown value"
          checked={item.unknown}
          onChange={(v) => update('unknown', v)}
        />
      )}
      {nested && (
        <details className="fa-disclosure">
          <summary>Field conditions and validation</summary>
          <div className="fa-stack">
            <Condition
              value={item.when}
              choices={preceding}
              change={(v) => update('when', v)}
            />
            {['choice', 'multi'].includes(item.type) && (
              <Field label="Source path for dynamic options">
                <input
                  value={item.optionsSource || ''}
                  onChange={(e) =>
                    update('optionsSource', e.target.value || undefined)
                  }
                />
              </Field>
            )}
            <Field label="Maximum from sibling field">
              <input
                value={item.maxField || ''}
                onChange={(e) =>
                  update('maxField', e.target.value || undefined)
                }
              />
            </Field>
            {idsInput('Maximum from multiple sibling fields', 'maxFields')}
            {idsInput('Calculate total from field IDs', 'totalOf')}
          </div>
        </details>
      )}
      <SourceEditor item={item} change={change} />
    </>
  )
}
const primaryProperties = new Set([
  'id',
  'label',
  'description',
  'help',
  'translationStatus',
  'active',
  'categoryEnabled',
  'choiceDisplay',
  'requiredFrequency',
  'pillarIncluded',
  'overallIncluded',
  'findingsIncluded',
  'evaluationEnabled',
  'inclusionEnabled',
  'pillarNumber',
  'kind',
  'type',
  'section',
  'required',
  'readOnly',
  'source',
  'sourceMode',
  'fallback',
  'optionMap',
  'options',
  'min',
  'max',
  'unknown',
  'when',
  'fields',
  'initialRows',
  'minRows',
  'fixedRowsBy',
  'uniqueBy',
  'summaries',
  'classification',
  'questions',
  'critical',
  'applicable',
  '_new',
])
function DefinitionEditor({
  editor,
  setEditor,
  locale,
  setLocale,
  frameworks,
}) {
  const { kind, item, catalog, isNew } = editor
  const change = (next) => setEditor({ ...editor, item: next })
  const update = (k, v) => change({ ...item, [k]: v })
  const ordered = catalog.sections.flatMap((s) =>
    catalog.questions.filter((q) => q.section === s.id),
  )
  const position = ordered.findIndex((q) => q.id === item.id)
  const preceding = position < 0 ? ordered : ordered.slice(0, position)
  return (
    <div className="fa-stack">
      {kind === 'indicator' && (
        <p className="fa-note">
          Framework ·{' '}
          <strong>
            {title(frameworks.find((f) => f.id === editor.id)?.label)}
          </strong>
        </p>
      )}
      <div className="fa-cols">
        <Field label="Stable ID">
          <input
            readOnly={!isNew}
            required
            pattern="[A-Za-z0-9_.\-]+"
            value={item.id}
            onChange={(e) => update('id', e.target.value)}
          />
        </Field>
        <LocaleSelector locale={locale} setLocale={setLocale} />
      </div>
      <LocalText
        record={item}
        locale={locale}
        label={kind === 'question' ? 'Question text' : 'Name'}
        multiline={kind === 'question'}
        change={change}
        required={locale === 'en'}
      />
      {locale !== 'en' && (
        <Field label="Translation status">
          <Select
            value={item.translationStatus?.[locale] || 'draft'}
            options={{ draft: 'Draft', reviewed: 'Reviewed' }}
            onChange={(v) =>
              update('translationStatus', {
                ...item.translationStatus,
                [locale]: v,
              })
            }
          />
        </Field>
      )}
      <LocalText
        record={item}
        prop={kind === 'question' ? 'help' : 'description'}
        locale={locale}
        label={kind === 'question' ? 'Help text' : 'Description'}
        multiline
        change={change}
      />
      {kind !== 'indicator' && (
        <Tick
          label="Active in this framework"
          checked={active(item)}
          onChange={(v) => update('active', v)}
        />
      )}
      {['question', 'section'].includes(kind) && (
        <fieldset className="fa-checks">
          <legend>Applicable categories</legend>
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
      {kind === 'section' ? (
        <Field label="Section kind">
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
            ['path', 'Response path'],
            ['dataType', 'Value type'],
            ['schemaVersion', 'Contract version'],
            ['unit', 'Measurement unit'],
            ['referencePeriod', 'Reference period'],
            ['endpoint', 'Endpoint reference'],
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
      ) : (
        <Field label={kind === 'indicator' ? 'Associated pillar' : 'Section'}>
          <select
            required
            value={item.section || ''}
            onChange={(e) => update('section', e.target.value)}
          >
            <option value="">
              {kind === 'indicator' ? 'Choose a pillar' : 'Choose section'}
            </option>
            {catalog.sections
              .filter(
                (s) =>
                  kind !== 'indicator' ||
                  s.kind === 'pillar' ||
                  s.id === item.section,
              )
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {sectionTitle(s) || s.id}
                </option>
              ))}
          </select>
        </Field>
      )}
      {kind === 'question' && (
        <>
          <Tick
            label="Allow a not applicable response"
            checked={item.applicable}
            onChange={(v) => update('applicable', v)}
          />
          <PointContext.Provider value={catalog.dataPoints || []}>
            <ValueEditor item={item} change={change} locale={locale} />
          </PointContext.Provider>
          <details className="fa-disclosure">
            <summary>Conditional display</summary>
            <Condition
              value={item.when}
              choices={preceding}
              change={(v) => update('when', v)}
            />
          </details>
        </>
      )}
      {kind === 'indicator' && (
        <>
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
              catalog.indicatorClasses?.find(
                (c) => c.code === item.classification,
              )?.description
            }
          </small>
          <Field label="Required frequency (illustrative)">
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
          <label className="fa-tick fa-toggle">
            <input
              type="checkbox"
              role="switch"
              checked={active(item)}
              onChange={(e) => update('active', e.target.checked)}
            />
            Indicator active
          </label>
          <Tick
            label="Undertake indicator assessment"
            checked={item.evaluationEnabled}
            onChange={(v) => update('evaluationEnabled', v)}
          />
          <Tick
            label="Include in pillar gradation"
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
            label="Include directly in overall gradation"
            checked={item.overallIncluded ?? item.pillarIncluded}
            onChange={(v) => update('overallIncluded', v)}
          />
          <Tick
            label="Include in developmental findings"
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
              catalog.indicatorClasses?.find(
                (c) => c.code === item.classification,
              )?.name,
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
            ['applicability', 'Applicable conditions'],
            ['formula', 'Formula'],
            ['outcomeRules', 'Outcome rules'],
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
          <fieldset className="fa-checks fa-scroll">
            <legend>Linked questionnaire items</legend>
            {catalog.questions.map((q) => (
              <Tick
                key={q.id}
                label={q.id + ' · ' + title(q.label)}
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
          {(item.questions || []).map((id) => {
            const rule = item.inputLinks?.[id] || {}
            const editLink = (next) =>
              update('inputLinks', {
                ...item.inputLinks,
                [id]: { ...rule, ...next },
              })
            const q = catalog.questions.find((v) => v.id === id)
            return (
              <details key={id} className="fa-disclosure">
                <summary>{id} · Input mapping</summary>
                <Tick
                  label="Input active"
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
          <Field label="Additional source data points">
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
        </>
      )}
      <details className="fa-disclosure">
        <summary>Additional definition properties</summary>
        <ExtraJson
          label="Additional properties"
          value={Object.fromEntries(
            Object.entries(item).filter(([key]) => !primaryProperties.has(key)),
          )}
          change={(more) => {
            if (Object.keys(more).some((key) => primaryProperties.has(key)))
              throw new Error('Use the matching field in this editor.')
            change({
              ...Object.fromEntries(
                Object.entries(item).filter(([key]) =>
                  primaryProperties.has(key),
                ),
              ),
              ...more,
            })
          }}
        />
      </details>
    </div>
  )
}
function Preview({ catalog }) {
  const [locale, setLocale] = useState('en')
  return (
    <div className="fa-stack">
      <LocaleSelector locale={locale} setLocale={setLocale} />
      <QuestionLanguage locale={locale}>
        <PreviewQuestions catalog={catalog} locale={locale} />
      </QuestionLanguage>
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
        <summary>Sample source payload</summary>
        <ExtraJson
          label="Sample unit data for preview"
          value={source.data}
          change={(v) => setSource({ data: v })}
        />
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
          {q.help && <p>{title(q.help, locale, dictionary)}</p>}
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
  question: 'Questions',
  indicator: 'Indicators',
  point: 'Sai Connect data points',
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
  const all = catalog[collection[kind]] || []
  let group = all
  if (!['section', 'point'].includes(kind) && section)
    group = all.filter((x) => x.section === section)
  const visible = group.filter(
    (x) =>
      (filter === 'all' || (filter === 'active') === active(x)) &&
      (x.id + ' ' + title(x.label))
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  return (
    <div className="fa-stack">
      <div className="fa-heading-line">
        <div>
          <h3>{headings[kind]}</h3>
          <small>
            {visible.length} of {all.length} definitions
          </small>
        </div>
        {editable && (
          <div className="fa-line">
            <Action icon={Copy} onClick={copyFrom}>
              Use existing
            </Action>
            <Action icon={Plus} onClick={create}>
              Add {kind}
            </Action>
          </div>
        )}
      </div>
      {visible.length === 0 && (
        <p className="fa-note">No definitions match these filters.</p>
      )}
      {visible.length > 0 && (
        <table className="fa-inventory" data-kind={kind}>
          <caption className="fa-sr">{headings[kind]}</caption>
          <colgroup>
            <col />
            <col className="fa-col-status" />
            <col className="fa-col-details" />
            {editable && <col className="fa-col-actions" />}
          </colgroup>
          <thead>
            <tr>
              <th>Definition</th>
              <th>Status</th>
              <th>
                {['question', 'section'].includes(kind)
                  ? 'Applicable categories'
                  : 'Details'}
              </th>
              {editable && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const sameGroup =
                kind === 'question'
                  ? all.filter((q) => q.section === item.section)
                  : all
              const i = sameGroup.findIndex((v) => v.id === item.id)
              const parent = catalog.sections.find((s) => s.id === item.section)
              return (
                <tr key={item.id}>
                  <td data-label="Definition">
                    <small>{item.id}</small>
                    <b>
                      {kind === 'section'
                        ? sectionTitle(item)
                        : title(item.label)}
                    </b>
                    {parent && <small>{sectionTitle(parent)}</small>}
                  </td>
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
                        ? 'Applicable categories'
                        : 'Details'
                    }
                  >
                    {['question', 'section'].includes(kind) ? (
                      frameworks
                        .filter((f) =>
                          (f.draft || f.live)?.[collection[kind]]?.some(
                            (d) =>
                              d.id === item.id && d.categoryEnabled !== false,
                          ),
                        )
                        .map((f) => title(f.label))
                        .join(', ') || 'None'
                    ) : kind === 'indicator' ? (
                      <details>
                        <summary>
                          {item.classification}
                          {item.critical ? ' · Critical' : ''}
                        </summary>
                        <dl>
                          {[
                            ['Description', title(item.description)],
                            ['Required frequency', item.requiredFrequency],
                            [
                              'Pillar gradation',
                              item.pillarIncluded ? 'Included' : 'Excluded',
                            ],
                            [
                              'Direct overall gradation',
                              item.overallIncluded ? 'Included' : 'Excluded',
                            ],
                            [
                              'Developmental findings',
                              item.findingsIncluded ? 'Included' : 'Excluded',
                            ],
                            ['Applicability', item.applicability],
                            ['Formula', item.formula],
                            ['Outcome rules', item.outcomeRules],
                            [
                              'Evaluation',
                              item.evaluationEnabled ? 'Enabled' : 'Disabled',
                            ],
                            [
                              'Inclusion',
                              item.inclusionEnabled ? 'Enabled' : 'Disabled',
                            ],
                            ['Findings', item.findings],
                            ['Responsibility', item.responsibility],
                            ['Data points', (item.dataPoints || []).join(', ')],
                            [
                              'Question inputs',
                              (item.questions || [])
                                .map(
                                  (id) =>
                                    id +
                                    ' · ' +
                                    (item.inputLinks?.[id]?.source ||
                                      'confirmed') +
                                    ' · ' +
                                    (item.inputLinks?.[id]?.active === false
                                      ? 'inactive'
                                      : 'active'),
                                )
                                .join(', '),
                            ],
                          ].map(([name, v]) => (
                            <React.Fragment key={name}>
                              <dt>{name}</dt>
                              <dd>{v || '—'}</dd>
                            </React.Fragment>
                          ))}
                        </dl>
                      </details>
                    ) : (
                      item.path
                    )}
                  </td>
                  {editable && (
                    <td data-label="Actions">
                      <div className="fa-line">
                        {kind !== 'indicator' && (
                          <Order
                            name={item.id}
                            index={i}
                            count={sameGroup.length}
                            onMove={(d) =>
                              changeOrder(kind, item.id, sameGroup[i + d].id)
                            }
                          />
                        )}
                        <Action
                          icon={Pencil}
                          aria-label={'Edit ' + item.id}
                          onClick={() => edit(item)}
                        >
                          Edit
                        </Action>
                        {kind === 'question' && (
                          <Action
                            aria-label={'Delete ' + item.id}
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
          onChange={(v) => update('role', v)}
        />
      </Field>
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
        <legend>Granted permissions</legend>
        {Object.entries(grants).map(([k, v]) => (
          <Tick
            key={k}
            label={v}
            checked={(item.rights || []).includes(k)}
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
export function FrameworkAdmin({ state, api, refresh }) {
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
    { id: 'accounts', label: 'Accounts', icon: Users, show: can('users') },
    { id: 'audit', label: 'Audit history', icon: History, show: can('audit') },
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
  const [locale, setLocale] = useState('en')
  const [editor, setEditor] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const lock = useRef(false)
  const open = (next) => {
    setError('')
    setMessage('')
    if (
      next.mode === 'definition' &&
      ['section', 'question'].includes(next.kind)
    ) {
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
      await api(action, data)
      setEditor(null)
      setMessage(success)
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
  const edit = (item) =>
    open({ mode: 'definition', kind, item: structuredClone(item), ...base() })
  function create() {
    const records = catalog[collection[kind]] || []
    const item = {
      ...blank[kind],
      id: newCode(records, kind + '-'),
      label: { en: '' },
      active: true,
    }
    if (!['section', 'point'].includes(kind))
      item.section = section || catalog.sections[0]?.id || ''
    if (kind === 'indicator')
      item.section =
        catalog.sections.find((s) => s.kind === 'pillar' && s.id === section)
          ?.id ||
        catalog.sections.find((s) => s.kind === 'pillar')?.id ||
        ''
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
      case 'definition': {
        const key = collection[editor.kind]
        const items = editor.catalog[key] || []
        const next = withoutEditorKeys(editor.item)
        if (!title(next.label).trim()) {
          setError('Enter an English label for this definition.')
          return
        }
        if (editor.isNew && items.some((x) => x.id === next.id)) {
          setError('That ID is already used in this framework.')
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
          },
          'Definition saved to the draft.',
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
          'Reference period saved to draft.',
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
        const collectionKey = collection[editor.kind]
        const selected = (source?.draft || source?.live)?.[collectionKey]?.find(
          (i) => i.id === editor.definition,
        )
        if (!selected) {
          setError('Choose an existing definition.')
          return
        }
        const item = structuredClone(selected)
        if (
          !['section', 'point'].includes(editor.kind) &&
          !editor.catalog.sections.some((s) => s.id === item.section)
        )
          item.section = section || editor.catalog.sections[0]?.id || ''
        if (
          editor.kind === 'indicator' &&
          !editor.catalog.sections.some(
            (s) => s.id === item.section && s.kind === 'pillar',
          )
        )
          item.section =
            editor.catalog.sections.find((s) => s.kind === 'pillar')?.id || ''
        if (editor.kind === 'indicator')
          item.questions = (item.questions || []).filter((id) =>
            editor.catalog.questions.some((q) => q.id === id),
          )
        open({ ...editor, mode: 'definition', isNew: true, item })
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
    deleteQuestion: 'Delete question',
    period: 'Reporting period',
    definition: (editor?.isNew ? 'Add ' : 'Edit ') + (editor?.kind || ''),
    preview: 'Questionnaire preview',
    publish: 'Publish framework version',
    clone: 'Clone framework',
    restore: 'Restore a published version',
    import: 'Use an existing definition',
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
                    ? 'Draft revision ' + frame.draftRevision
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
                  Reference period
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
                  Clone framework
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
                [ListChecks, 'question'],
                [BookOpen, 'section'],
                [Activity, 'indicator'],
                [GitBranch, 'point'],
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
                  <small>{catalog[collection[k]]?.length || 0}</small>
                </button>
              ))}
            </aside>
            <div className="fa-panel fa-config-panel">
              <div className="fa-filters">
                <Field label="Search definitions">
                  <span className="fa-search">
                    <Search size={16} />
                    <input
                      type="search"
                      placeholder="Name or stable ID"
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
          </div>
        </>
      )}
      {tab === 'framework' && !catalog && (
        <p className="fa-note">No frameworks are available to this account.</p>
      )}
      {tab === 'cycles' && (
        <CycleAdmin
          cycles={state.cycles}
          frameworks={frameworks}
          api={api}
          refresh={refresh}
        />
      )}
      {tab && tab !== 'framework' && tab !== 'cycles' && (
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
                  <b>{log.action}</b>
                  <small>{log.actor}</small>
                  {log.detail && (
                    <details>
                      <summary>Event detail</summary>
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
        <Sheet title={modalTitles[editor.mode]} onClose={close}>
          {editor.mode === 'preview' ? (
            <div className="fa-dialog-body">
              <Preview catalog={editor.catalog} />
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className="fa-dialog-body fa-stack">
                {editor.mode === 'definition' && (
                  <QuestionLanguage locale={locale}>
                    <DefinitionEditor
                      frameworks={frameworks}
                      editor={editor}
                      setEditor={setEditor}
                      locale={locale}
                      setLocale={setLocale}
                    />
                  </QuestionLanguage>
                )}
                {editor.mode === 'deleteQuestion' && (
                  <p>
                    Remove {editor.item.id} from the {title(frame.label)} draft?
                    Existing published forms keep their copy.
                  </p>
                )}
                {editor.mode === 'clone' && (
                  <>
                    <p>
                      Copy the framework into an independent category
                      configuration.
                    </p>
                    <Field label="New framework ID">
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
                    immutable version?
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
                    <Field label="Source framework">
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
                    <Field label="Existing definition">
                      <select
                        required
                        value={editor.definition}
                        onChange={(e) =>
                          updateEditor('definition', e.target.value)
                        }
                      >
                        <option value="">Choose a definition</option>
                        {(
                          (source?.draft || source?.live)?.[
                            collection[editor.kind]
                          ] || []
                        ).map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.id} · {title(d.label)}
                          </option>
                        ))}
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
                        deleteQuestion: 'Delete from draft',
                        definition: 'Save draft',
                        restore: 'Restore to draft',
                        period: 'Save reference period',
                        clone: 'Clone framework',
                        publish: 'Publish version',
                        account: 'Save account',
                        reopen: 'Reopen submission',
                        import: 'Review definition',
                      }[editor.mode]}
                </button>
              </div>
            </form>
          )}
        </Sheet>
      )}
    </section>
  )
}
export default FrameworkAdmin
