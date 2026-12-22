import { evidenceFields, responseSources, responseSourceError, sourceNames } from './data/evidence-source.js'
import {AssessmentDataPoint} from './AssessmentDataPoint.jsx'
import { SaiAccessAdmin } from './SaiAccessAdmin.jsx'
import { useConfirmation } from './Confirmation.jsx'
import { masterFrameworkId } from './data/cycle-questionnaire.js'
import { itemUses } from './data/dependencies.js'
import { isLevelMaster, levelLabel } from './data/admin-levels.js'
import {
  sectionAbbreviation,
  displayCode,
  indicatorNumber,
  questionId,
  suggestedNumber,
} from './data/definition-codes.js'
import { selectionInstruction } from './data/selection-instruction.js'
import { earlierLimits } from './data/answer-limits.js'
import { englishCopy } from './data/translation-text.js'
import { Translations } from './Translations.jsx'
import { GradationAdmin } from './GradationAdmin.jsx'
import { PermissionList } from './PermissionList.jsx'
import { grants as roleDefaults, allowedRights, canEditTranslations } from './data/roles.js'
import { useQuestionDictionary } from './QuestionLanguage.jsx'
import React, { useEffect, useRef, useState } from 'react'
import {
  ArchiveRestore,
  Award,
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
  Trash2,
  Plus,
  Search,
  ShieldCheck,
  Users,
  Languages,
  Settings,
  Smartphone,
  FileDown,
} from 'lucide-react'
import { ConvenorPreview } from './ConvenorPreview.jsx'
import { TranslationLanguages } from './TranslationLanguages.jsx'
import {
  label as title,
  matches,
  choiceLayout,
  pathValue,
  sourcePathKeys,
  sectionTitle,
  visible,
  totalAvailable,
  singleGroup,
} from './framework.js'
import { EditorTabs } from './EditorTabs.jsx'
import { SidePanel } from './SidePanel.jsx'
import { defaultIndicatorSettings } from './data/cycle-questionnaire.js'
import { IntegrationSettings } from './IntegrationSettings.jsx'
import { ChoiceListPicker, ChoiceListProvider } from './ChoiceListPicker.jsx'
import { PortalSettings } from './PortalSettings.jsx'
import { OrganisationSnapshots } from './OrganisationSnapshot.jsx'
import { SubmissionHistory } from './SubmissionHistory.jsx'
import { CycleAdmin } from './CycleAdmin.jsx'
import { FieldEditor } from './Fields.jsx'
import './admin.css'

const actionNames = {
  saveDefinition: 'Updated an item',
  deleteQuestion: 'Removed an indicator from a draft',
  deleteMasterDataPoint: 'Removed a Sai Connect data point',
  saveTranslation: 'Saved a translation',
  approveTranslations: 'Approved translations',
  reviewTranslations: 'Marked translations reviewed',
  saveConfig: 'Saved a framework draft',
  publishConfig: 'Published a framework',
  restoreConfig: 'Restored a previous version',
  createMasterDraft: 'Created a working draft',
  blankMasterDraft: 'Created a blank working draft',
  replaceMasterDraft: 'Replaced a working draft',
  renameMasterDraft: 'Renamed a working draft',
  discardMasterDraft: 'Discarded a working draft',
  amendPublishedVersion: 'Added to a published version',
  cloneFramework: 'Copied a framework',
  saveAccount: 'Updated an account',
  reopenForm: 'Reopened a submission',
  saveCycle: 'Updated an assessment cycle',
  saveGradation: 'Saved gradation rules',
  savePublishedAssessment: 'Changed assessment settings in a published version',
  applyTranslationFixes: 'Applied translation fixes to a published version',
  addCycleOption: 'Added an answer option to a published version',
  reorderCycleOptions: 'Reordered answer options in a published version',
  changeCycleLimits: 'Changed answer limits in a published version',
}
const IndicatorPreview = React.lazy(() => import('./IndicatorPreview.jsx'))
const QuestionAssessment = React.lazy(() => import('./QuestionAssessment.jsx').then(module => ({ default: module.QuestionAssessment })))
const QuestionnaireDownload = React.lazy(() => import('./QuestionnaireDownload.jsx'))

const types = {
  radio: 'Single select',
  dropdown: 'Dropdown',
  multi: 'Multi select',
  number: 'Whole number',
  decimal: 'Decimal number',
  text: 'Text',
  date: 'Date',
  group: 'Grouped fields',
  records: 'Repeatable records',
}
function pointAnswerType(point) {
  if (point.path.includes('[]')) {
    return ['group', 'records'].includes(point.dataType) ? 'records' : 'text'
  }
  if (['boolean', 'datetime'].includes(point.dataType)) return 'text'
  return point.dataType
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
function suggestedFieldCode(name, siblings, field) {
  const stem = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 240) || 'field'
  const used = new Set(siblings.filter((s) => s !== field).map((s) => s.id))
  let code = stem
  for (let n = 2; used.has(code) || code === 'prototype' || Object.hasOwn(Object.prototype, code); n++)
    code = stem + '-' + n
  return code
}
function fieldCodeInUse(parent, id) {
  if (!id) return false
  const references = (condition) => condition?.id === id ||
    (condition?.all || condition?.any || []).some(references)
  // A total inside a group beside it adds it with ../ codes, one ../ for each level.
  const upward = (list, prefix) => (list || []).some((field) =>
    field.totalOf?.some((code) => code === prefix + id || code?.startsWith?.(prefix + id + '/')) ||
    upward(field.fields, '../' + prefix))
  return parent.fixedRowsBy === id || parent.uniqueBy?.includes(id) ||
    parent.summaries?.some((summary) => summary.field === id) ||
    parent.initialRows?.some((row) => Object.hasOwn(row, id)) ||
    parent.fields?.some((field) => field.maxField === id || field.maxFields?.includes(id) ||
      field.totalOf?.some((code) => code === id || code?.startsWith?.(id + '/')) || references(field.when) ||
      upward(field.fields, '../'))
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
        aria-label={label}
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
        <small>Prepare the rows a convenor sees first. For an office bearer list, add one row for President and one for Secretary, then leave the names for the convenor to fill.</small>
        <FieldEditor
          q={{ ...editableExample(item), allowAddRecords: true }}
          value={item.initialRows || []}
          change={(rows) => change({ ...item, initialRows: rows })}
        />
      </fieldset>
      <fieldset className="fa-stack">
        <legend>Summaries to show</legend>
        <small>Count rows with selected answers. For example, “Vacant posts” counts rows where Status is Vacant.</small>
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
// What the editor knows about the item it edits: whether it is unsaved, where the
// question, its fields and its choices are used, and how to open those places.
const EditingContext = React.createContext({ fresh: false, usesOf: () => [], openUse: null })
const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1)
function UsedBy({ uses, what, then }) {
  const { openUse } = React.useContext(EditingContext)
  if (!uses.length) return null
  return (
    <div className="fa-note fa-used-by">
      <small>{what} is used in:</small>
      <ul>
        {uses.map((u) => (
          <li key={u.where}>
            {openUse ? (
              <button type="button" onClick={() => openUse(u.open)}>{capitalised(u.where)}</button>
            ) : capitalised(u.where)}
          </li>
        ))}
      </ul>
      {then && <small>{then}</small>}
    </div>
  )
}
// `published` is the item as the published version has it. Its choices can only be
// deactivated; the server also checks the framework's older versions. Choices of an
// unsaved question, or added since the last save, can change code. `path` lists the
// field codes from the question to the item, to find where its choices are used.
function OptionsEditor({ item, change, locale, sourceOptions = false, published, path = [] }) {
  const dictionary = useQuestionDictionary()
  const { fresh, usesOf } = React.useContext(EditingContext)
  const options = item.options || []
  const publishedIds = new Set((published?.options || []).map((o) => o.id))
  const patch = (i, option) =>
    change({ ...item, options: setItem(options, i, option) })
  return (
    <div className="fa-stack fa-answer-choices">
      {options.map((o, i) => {
        const unsaved = Boolean(o._new) || fresh
        const uses = sourceOptions ? [] : usesOf(path, o.id)
        return (
        <div
          key={o._new ? 'new:' + o._new : o._key ? 'key:' + o._key : o.id}
          className="fa-child fa-stack"
        >
          <div className="fa-choice-row">
            <LocalText
              record={o}
              locale={locale}
              label={
                (sourceOptions ? 'Source option ' : 'Answer choice ') + (i + 1) + (active(o) ? '' : ' · Inactive')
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
            <div className="fa-stack fa-choice-settings">
              <div className="fa-choice-behavior">
                <Tick label="Active" checked={active(o)} onChange={(v) => patch(i, { ...o, active: v })} />
                {(sourceOptions ? item.dataType : item.type) === 'multi' && (
                  <div>
                    <Tick label="Must be chosen on its own" checked={o.exclusive}
                      onChange={(v) => patch(i, { ...o, exclusive: v })} />
                    <small>Use for “None of the above”. Selecting it clears other choices and satisfies the minimum on its own.</small>
                  </div>
                )}
                {!sourceOptions && <div>
                  <Tick label="Ask for more details" checked={o.detail}
                    onChange={(v) => patch(i, { ...o, detail: v })} />
                  <small>Selecting this choice requires a written response. For “Other”, try “Which activity?” {item.type === 'multi' && 'Selected choices share one response box.'}</small>
                  {o.detail && (
                    <LocalText record={o} prop="detailLabel" label="Prompt for the written response"
                      locale={locale} change={(n) => patch(i, n)} />
                  )}
                </div>}
              </div>
              <Field label="Choice code">
                <input
                  required
                  value={o.id}
                  readOnly={!unsaved}
                  onChange={(e) => patch(i, { ...o, id: e.target.value })}
                />
              </Field>
              {!unsaved && !sourceOptions && publishedIds.has(o.id) && (
                <small>This choice is in a published version, so answers may use it. Untick Active to hide it; it cannot be removed.</small>
              )}
            </div>
          </details>
          <UsedBy uses={uses} what="This choice" then="Change these first to remove it." />
          {(unsaved || (!sourceOptions && !publishedIds.has(o.id))) && (
            <Action
              disabled={uses.length > 0}
              onClick={() =>
                change({ ...item, options: options.filter((_, j) => j !== i) })
              }
            >
              Remove choice
            </Action>
          )}
        </div>
        )
      })}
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
        {sourceOptions ? 'Add source option' : 'Add answer choice'}
      </Action>
    </div>
  )
}
// Group by the API path so renamed labels and stable legacy IDs stay selectable.
function groupedDataPoints(points, selectedId) {
  const groups = new Map()
  for (const point of points) {
    if (!active(point) && point.id !== selectedId) continue
    const parts = point.path.replaceAll('[]', '').split('.')
    const group = parts.length > 1 || ['records', 'group'].includes(point.dataType)
      ? parts[0].replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())
      : 'Other data points'
    const name = title(point.label) || point.path
    const prefix = group + ' · '
    const label = name.toLowerCase().startsWith(prefix.toLowerCase()) ? name.slice(prefix.length) : name
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push({ point, label })
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'en'))
}
function DataPointPicker({ points, value, onPick }) {
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const groups = groupedDataPoints(points, value).map(([group, entries]) => [
    group, entries.filter(({ point, label }) => {
      const text = [group, label, point.path, point.id].join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    }),
  ]).filter(([, entries]) => entries.length)
  const selected = points.find((point) => point.id === value)
  const showSelected = value && !groups.some(([, entries]) => entries.some(({ point }) => point.id === value))
  const matchCount = groups.reduce((count, [, entries]) => count + entries.length, 0)
  return (
    <div className="fa-point-picker fa-stack">
      <Field label="Find a Sai Connect data point">
        <input type="search" value={query} placeholder="Search by name, group or API path"
          onChange={(event) => setQuery(event.target.value)} />
      </Field>
      <Field label="Sai Connect data point">
        <select aria-label="Sai Connect data point" required value={value || ''}
          size={words.length ? Math.min(9, 1 + matchCount + groups.length + (showSelected ? 2 : 0)) : undefined}
          onChange={(event) => { onPick(points.find((point) => point.id === event.target.value)); setQuery('') }}>
          <option value="" disabled>Choose a data point</option>
          {showSelected && <optgroup label="Current selection"><option value={value} disabled>
            {title(selected?.label) || value}
          </option></optgroup>}
          {groups.map(([group, entries]) => (
            <optgroup key={group} label={group}>
              {entries.map(({ point, label }) => (
                <option key={point.id} value={point.id} disabled={!active(point)}>
                  {label}{!active(point) && ' · Inactive'}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      {words.length > 0 && <small role="status">{groups.length
        ? matchCount + (matchCount === 1 ? ' matching data point' : ' matching data points')
        : 'No matching data points. Try another name or path.'}</small>}
    </div>
  )
}
function ValueEditor({
  item,
  change,
  locale,
  points,
  nested = false,
  preceding = [],
  siblings = [],
  published,
  earlier = [],
  path = [],
  outer = [],
}) {
  // `earlier` lists the questions before the one being edited. Its fields keep
  // the same list, so a field's limit can read an earlier question. `path` lists the
  // field codes from the question to this item.
  const dictionary = useQuestionDictionary()
  const { fresh, usesOf } = React.useContext(EditingContext)
  const update = (k, v) => change({ ...item, [k]: v })
  const fields = item.fields || []
  const legacySource = item.sourceMode !== 'manual' && item.dataPoint == null && item.source
  const selectedPoint = item.dataPoint ?? (legacySource && points.find((p) => p.path === item.source)?.id)
  const linked = item.sourceMode !== 'manual' && (item.dataPoint != null || Boolean(legacySource))
  // A record list linked to a Sai Connect list takes its rows from Sai Connect.
  // Convenors answer the fields that are not linked to its columns.
  const sourceList = linked && item.type === 'records' && item.dataPoint != null
  function setSource(point, useConnect) {
    const next = {
      ...item,
      dataPoint: useConnect ? point?.id ?? '' : undefined,
      source: point?.path,
      sourceMode: useConnect ? 'readOnly' : 'manual',
      readOnly: useConnect,
      fallback: useConnect ? 'unavailable' : undefined,
      totalOf: undefined,
    }
    const type = point && pointAnswerType(point)
    if (type && (Object.hasOwn(types, type) || type === 'choice') &&
        !['radio', 'dropdown'].includes(type) && type !== item.type) {
      next.type = type
      delete next.allowAddRecords
      delete next.choiceDisplay
      delete next.max
      delete next.min
      delete next.minDate
      delete next.maxDate
      delete next.maxField
      delete next.maxFields
    }
    change(next)
  }
  function ruleFields(label, key, choices, hint, multiple = false) {
    const selected = multiple ? item[key] || [] : [item[key]].filter(Boolean)
    const entries = new Map(choices.filter((field) => field.id).map((field) => [
      field.id, field.name || (title(field.label) || 'Unnamed field') + ' · ' + field.id,
    ]))
    for (const id of selected) if (!entries.has(id)) entries.set(id, id)
    if (!multiple) return (
      <Field label={label} hint={hint}>
        <select value={item[key] || ''} onChange={(e) => update(key, e.target.value || undefined)}>
          <option value="">None</option>
          {[...entries].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Field>
    )
    return (
      <fieldset className="fa-rule-fields">
        <legend>{label}</legend>
        <small>{hint}</small>
        {[...entries].map(([id, name]) => (
          <Tick key={id} label={name} checked={selected.includes(id)} onChange={(yes) => {
            const next = yes ? [...selected, id] : selected.filter((code) => code !== id)
            update(key, next.length ? next : undefined)
          }} />
        ))}
        {!entries.size && <small>No eligible fields yet.</small>}
      </fieldset>
    )
  }
  const numeric = (field) => ['number', 'decimal'].includes(field.type)
  // Limits: answers in the same scope as before, plus fields and totals of earlier
  // single-record groups, also inside their inner groups, and, inside a group, earlier
  // questions' whole answers.
  const limitChoices = [
    ...siblings.filter((f) => item.type === 'date' ? f.type === 'date' : numeric(f)),
    ...earlierLimits(item.type, earlier, nested)
      .filter((choice) => nested || choice.field || choice.total)
      .map(({ id, question, field, total, groups = [], group }) => ({
        id,
        name: [displayCode(question), ...groups.map((g) => title(g.label) || g.id),
          field ? title(field.label) || field.id
            : total ? title((group || question).totalLabel) || 'Total' : title(question.label) || question.id,
        ].join(' · '),
      })),
  ]
  // Fields a total can add: number fields before it and, by path, number fields of the
  // single-record groups before it, such as the four counts of a membership group.
  const innerNumbers = (list, prefix = '', names = []) => list.filter(singleGroup).flatMap((g) => {
    const path = prefix + g.id + '/', trail = [...names, title(g.label) || g.id]
    const own = (g.fields || []).filter((f) => f.active !== false && f.sourceMode !== 'backend')
    return [
      ...own.filter(numeric).map((f) => ({ id: path + f.id, name: [...trail, title(f.label) || f.id].join(' · ') })),
      ...innerNumbers(own, path, trail),
    ]
  })
  // A field of a group inside another can also add the number fields before that group,
  // and those of the groups before it, with one ../ for each level up. `outer` lists the
  // fields before each group around this one, the nearest first.
  const totalChoices = [preceding, ...outer].flatMap((list, up) => {
    const prefix = '../'.repeat(up)
    return [
      ...list.filter(numeric).map((f) => up ? { id: prefix + f.id, name: (title(f.label) || 'Unnamed field') + ' · ' + f.id } : f),
      ...innerNumbers(list, prefix),
    ]
  })
  const numberInput = (label, key, bounds, hint) => (
    <Field label={label} hint={hint}>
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
      <div className="fa-answer-setup fa-stack">
        {item.totalOf?.length && !linked ? <Field label="Answer source">
          <input readOnly value="Calculated from other fields" />
        </Field> : <Field label="Answer source">
          <select aria-label="Answer source" value={linked ? 'connect' : 'manual'}
            onChange={(e) => setSource(null, e.target.value === 'connect')}>
            <option value="manual">Entered by the respondent</option>
            <option value="connect">Sai Connect data point</option>
          </select>
        </Field>}
        {linked && <DataPointPicker points={points} value={selectedPoint || item.source}
          onPick={(point) => setSource(point, true)} />}
        <Field label="How should people answer?">
          <Select
            value={item.type === 'choice' ? choiceLayout(item) : item.type}
            options={types}
            disabled={linked && !legacySource}
            onChange={(v) => {
              const explicit = ['radio', 'dropdown'].includes(v)
              const type = explicit ? 'choice' : v
              const next = {
                ...item,
                type,
                choiceDisplay: explicit ? v : undefined,
              }
              if (type !== item.type) {
                if (!['number', 'decimal'].includes(type)) delete next.totalOf
                delete next.allowAddRecords
                delete next.min
                delete next.minDate
                delete next.maxDate
                delete next.maxField
                delete next.maxFields
                delete next.max
              }
              change(next)
            }}
          />
        </Field>
        <div className="fa-line fa-answer-flags">
          <Tick
            label="Required"
            checked={item.required}
            onChange={(v) => update('required', v)}
          />
          {linked && <small>{sourceList ? 'Rows supplied by Sai Connect · Convenors answer the fields not linked to it'
            : item.sourceMode === 'readOnly' || item.readOnly ? 'Supplied by Sai Connect · Read only' : 'Linked to Sai Connect'}</small>}
          {!nested && (
            <Tick label="Allow “Not applicable”" checked={item.applicable} onChange={(v) => update('applicable', v)} />
          )}
          <Tick label="Allow “I don’t know”" checked={item.unknown} onChange={(v) => update('unknown', v)} />
        </div>
      </div>
      {item.type === 'multi' && (
        <fieldset className="fa-stack fa-selection-limits">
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
      {['choice', 'multi'].includes(item.type) && (
        <details className="fa-disclosure" open>
          <summary>Answer choices ({item.options?.length || 0})</summary>
          <OptionsEditor item={item} change={change} locale={locale} published={published} path={path} />
          {nested && (
            <ChoiceListPicker value={item.optionsSource}
              onChange={(v) => update('optionsSource', v)} />
          )}
        </details>
      )}
      {['decimal', 'number'].includes(item.type) && (
        <div className="fa-cols">
          {numberInput('Minimum value', 'min')}
          {numberInput('Maximum value (optional)', 'max')}
        </div>
      )}
      {item.type === 'date' && <div className="fa-cols">
        {['minDate', 'maxDate'].map((key, i) => <Field key={key} label={i ? 'Latest date' : 'Earliest date'}>
          <input type="date" value={item[key] || ''} onChange={e => update(key, e.target.value || undefined)} />
        </Field>)}</div>}
      {['group', 'records'].includes(item.type) && (
        <section className="fa-compound-fields fa-stack">
          <label className="fa-record-permission">
            <input type="checkbox"
              checked={sourceList ? false : item.allowAddRecords ?? (item.type === 'records')}
              disabled={linked}
              onChange={(e) => update('allowAddRecords', e.target.checked)} />
            <span>Allow respondents to add records
              <small>{sourceList ? 'Rows come from Sai Connect. Respondents cannot add or remove them.'
                : linked ? 'This answer is read-only.'
                : item.type === 'group' ? 'Each additional record repeats the fields in this group.'
                : 'Turn off to keep a fixed set of editable rows.'}</small>
            </span>
          </label>
          <h3>{item.type === 'group' ? 'Fields in this group' : 'Fields in each record'} ({fields.length})</h3>
          <div className="fa-stack">
            {fields.map((f, i) => {
              // Fields of an unsaved question, or added since the last save, can change code.
              const unsaved = Boolean(f._new) || fresh
              const inUse = unsaved && fieldCodeInUse(item, f.id)
              const uses = usesOf([...path, f.id])
              const publishedField = published?.fields?.find((p) => p.id === f.id)
              return (
                <div className="fa-field-card" key={f._new ? 'new:' + f._new : f._key ? 'key:' + f._key : f.id}>
                  <details open={f._new ? true : undefined}>
                    <summary>
                      <span>{title(f.label, locale, dictionary) || 'New field'}</span>
                      <small>{types[f.type === 'choice' ? choiceLayout(f) : f.type]}{f.required && ' · Required'}</small>
                    </summary>
                    <div className="fa-stack">
                      <LocalText record={f} locale={locale} label="Field name" required
                        autoFocus={Boolean(f._new)}
                        change={(n) => {
                          if (f._new && !f._customCode && !inUse)
                            n.id = suggestedFieldCode(title(n.label), fields, f)
                          update('fields', setItem(fields, i, n))
                        }} />
                      <Field label="Field code" hint={inUse ? 'This code is used in a rule or starting entry. Clear that reference to change the code or remove the field.'
                        : f._new ? 'Suggested from the field name. You can edit it before saving.' : undefined}>
                        <input aria-label="Field code" required readOnly={!unsaved || inUse} value={f.id}
                          onChange={(e) => update('fields', setItem(fields, i, { ...f, id: e.target.value, _customCode: true }))} />
                      </Field>
                      <ValueEditor item={f} locale={locale} points={points} nested
                        published={publishedField} path={[...path, f.id]}
                        preceding={fields.slice(0, i)} siblings={fields.filter((_, index) => index !== i)}
                        earlier={earlier} outer={nested && singleGroup(item) ? [preceding, ...outer] : []}
                        change={(n) => update('fields', setItem(fields, i, n))} />
                      <details className="fa-disclosure">
                        <summary>Help text and instructions</summary>
                        <div className="fa-stack">
                          <LocalText record={f} prop="help" locale={locale} label="Help for this field"
                            change={(n) => update('fields', setItem(fields, i, n))} />
                          <LocalText record={f} prop="instructions" locale={locale} label="Answer instructions" multiline
                            change={(n) => update('fields', setItem(fields, i, n))} />
                        </div>
                      </details>

                      <UsedBy uses={uses} what="This field" then="Change these first to remove it." />
                      {!unsaved && publishedField && (
                        <small>This field is in a published version, so answers may use it. It cannot be removed.</small>
                      )}
                      {(unsaved || !publishedField) && <Action icon={Trash2} disabled={inUse || uses.length > 0}
                        onClick={() => update('fields', fields.filter((_, index) => index !== i))}>
                        Remove field
                      </Action>}
                    </div>
                  </details>
                  <Order name={title(f.label, locale, dictionary) || f.id} index={i} count={fields.length}
                    onMove={(d) => update('fields', move(fields, i, i + d))} />
                </div>
              )
            })}
            <Action icon={Plus} onClick={() => update('fields', [...fields, {
              id: newCode(fields, 'field-'), label: { en: '' }, type: 'text',
              _new: newCode(fields, 'draft-', '_new'),
            }])}>
              Add field
            </Action>
            {item.type === 'records' && (
              <details className="fa-disclosure">
                <summary>Starting entries and rules</summary>
                <div className="fa-stack">
                  {sourceList && <small role="note">Not used while this list is linked to Sai Connect: its rows come from Sai Connect.</small>}
                  {numberInput('Minimum rows', 'minRows', { min: 0, max: 500 }, 'For example, enter 2 to require at least two rows when this list is filled.')}
                  {ruleFields(
                    'Answer codes that identify a unique entry',
                    'uniqueBy', fields,
                    'For example, Role allows one entry per role. Choose Role and Year together to allow the same role in different years.', true,
                  )}
                  {ruleFields('Code that identifies fixed entries', 'fixedRowsBy', fields,
                    'Choose Role to keep President and Secretary in the starting rows. Convenors can fill their names while those roles stay fixed.')}
                  <RecordSettings item={item} change={change} />
                </div>
              </details>
            )}
          </div>
        </section>
      )}
      {(nested || ['date', 'decimal', 'number'].includes(item.type)) && (
        <details className="fa-disclosure">
          <summary>{nested ? 'When to show this answer and what to accept' : 'What to accept'}</summary>
          <div className="fa-stack">
            {nested && <Condition
              value={item.when}
              choices={preceding}
              change={(v) => update('when', v)}
            />}
            {(['number', 'decimal', 'date'].includes(item.type) || item.maxField || item.maxFields || item.totalOf) && (
              <>
                {ruleFields('Answer code that sets the maximum', 'maxField', limitChoices,
                  'Choose the answer that sets the upper limit.')}
                {ruleFields('Other answer codes that limit the maximum', 'maxFields', limitChoices,
                  'Each available answer sets an upper limit. The lowest limit applies.', true)}
                {nested && numeric(item) && (!linked || item.totalOf?.length > 0) && ruleFields('Answer codes to add together', 'totalOf', totalChoices,
                  'Choose earlier fields to calculate a read-only total. For example, 7 adults and 3 youth give 10. Clear all choices to allow manual entry.', true)}
              </>
            )}
          </div>
        </details>
      )}
    </>
  )
}
function ClassificationSettings({ item, change, catalog }) {
  const update = (key, value) => change({ ...item, [key]: value })
  return (
    <details className="fa-disclosure">
      <summary>Classification and reporting</summary>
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
            catalog.indicatorClasses?.find(
              (c) => c.code === item.classification,
            )?.description
          }
        </small>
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
      </div>
    </details>
  )
}
function IndicatorSettings({
  item,
  change,
  catalog,
  owner,
  includeEvidence = true,
  showToggle = true,
  locked = false,
  criteriaLocked = false,
}) {
  const update = (key, value) => change({ ...item, [key]: value })
  // The evidence, rule and notes are the assessment criteria, which have their own permission.
  return (
    <div className="fa-stack qa-settings">
      {showToggle && <Tick
        label="Assess this indicator"
        checked={item.evaluationEnabled}
        disabled={locked}
        onChange={(v) => update('evaluationEnabled', v)}
      />}
      {owner && item.evaluationEnabled && (
        <fieldset className="fa-unset" disabled={criteriaLocked}>
          <React.Suspense
            fallback={<small role="status">Loading assessment settings…</small>}
          >
            <QuestionAssessment
              {...{ owner, item, change, catalog }}
              editableEvidence={includeEvidence}
            >
              {includeEvidence && (
                <IndicatorEvidence {...{ item, change, catalog, owner }} />
              )}
            </QuestionAssessment>
          </React.Suspense>
        </fieldset>
      )}
      <details className="fa-disclosure">
        <summary>Assessment notes</summary>
        <fieldset className="fa-unset fa-stack" disabled={criteriaLocked}>
          <small>
            Use these notes to document the intent behind the assessment.
          </small>
          {[
            ['applicability', 'When this applies'],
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
        </fieldset>
      </details>
    </div>
  )
}
// A published or archived version's assessment settings for one question. The question
// and its answers are shown as they are; only the settings below them change.
function PublishedAssessment({ editor, setEditor, version }) {
  const { item, catalog } = editor
  const locks = editor.locks || {}
  const change = (indicator) => setEditor({ ...editor, item: { ...item, indicator } })
  return (
    <div className="fa-stack">
      <p className="fa-note">
        Version {version} is published. Saving changes these settings in every cycle that uses
        this version without settings of its own for this question. You see those cycles
        before the change is made. The question and its answers stay as they are, and working
        drafts are not changed.
      </p>
      <div className="fa-answer-question" lang="en">
        <small>{displayCode(item)}</small>
        <p>{title(item.label)}</p>
      </div>
      <fieldset className="fa-unset" disabled={locks.frameworks}>
        <ClassificationSettings item={item.indicator} change={change} catalog={catalog} />
      </fieldset>
      <IndicatorSettings
        item={item.indicator}
        change={change}
        catalog={catalog}
        owner={item}
        locked={locks.frameworks}
        criteriaLocked={locks.criteria}
      />
    </div>
  )
}
function ResponseSourceSetting({ question, link, catalog, change }) {
  const source = link.source || 'confirmed'
  const available = responseSources(question, link.field, catalog)
  const error = responseSourceError(question, link, catalog)
  const manualOnly = available.length === 2 && available.includes('manual')
  const description = {
    confirmed: manualOnly
      ? 'Uses the answer entered by the convenor and saved in the submission.'
      : 'Uses the final answer saved in the submission.',
    original:
      'Uses the original Sai Connect value captured with the submission.',
    manual:
      'Uses the submitted manual answer. An editable prefill requires a recorded question edit.',
    derived:
      'Uses the total calculated from the configured fields and saved in the submission.',
  }
  if (!error && (manualOnly || available.length === 1)) {
    return (
      <div className="fa-field">
        <span>Source value</span>
        <strong>{sourceNames[source]}</strong>
        <small>
          {manualOnly ? description.confirmed : description[source]}
        </small>
      </div>
    )
  }
  return (
    <Field label="Source value" hint={error || description[source]}>
      <select
        aria-label="Source value"
        aria-invalid={Boolean(error)}
        required
        value={error ? '' : source}
        onChange={(event) => change(event.target.value)}
      >
        {error && (
          <option value="" disabled>
            Choose a compatible source
          </option>
        )}
        {available
          .filter((key) => !manualOnly || key !== 'manual')
          .map((key) => (
            <option key={key} value={key}>
              {sourceNames[key]}
            </option>
          ))}
      </select>
    </Field>
  )
}

function IndicatorEvidence({ item, change, catalog, owner }) {
  const [responseSearch, setResponseSearch] = useState('')
  const [pointSearch, setPointSearch] = useState('')
  const groupList = useRef(null)
  const linked = item.questions || []
  const selectedPoints = item.dataPoints || []
  const responseTerm = responseSearch.trim().toLowerCase()
  const pointTerm = pointSearch.trim().toLowerCase()
  const groups = new Map(
    catalog.sections.map((section) => [
      section.id,
      {
        id: section.id,
        name: sectionTitle(section) || section.id,
        questions: [],
        selected: 0,
      },
    ]),
  )
  for (const q of catalog.questions) {
    if (q.id === owner?.id) continue
    const group = groups.get(q.section) || {
      id: q.section,
      name: q.section || 'Other responses',
      questions: [],
      selected: 0,
    }
    groups.set(q.section, group)
    if (linked.includes(q.id)) group.selected++
    if (
      [group.name, group.id, q.id, displayCode(q), title(q.label)].some(
        (value) =>
          String(value || '')
            .toLowerCase()
            .includes(responseTerm),
      )
    ) {
      group.questions.push(q)
    }
  }
  const visibleGroups = [...groups.values()].filter(
    (group) => group.questions.length,
  )
  const points = (catalog.dataPoints || []).filter((p) =>
    [title(p.label), p.id, p.path].some((value) =>
      value?.toLowerCase().includes(pointTerm),
    ),
  )
  const responses = (owner ? [owner.id, ...linked] : linked).map(id => {
    const own = id === owner?.id
    const question = own ? owner : catalog.questions.find(q => q.id === id)
    const link = (own ? item.responseInput : item.inputLinks?.[id]) || {}
    return { id, own, question, link, error: responseSourceError(question, link, catalog) }
  })
  const update = (key, value) => change({ ...item, [key]: value })
  function toggle(key, ids, id, checked) {
    update(key, checked ? [...ids, id] : ids.filter((value) => value !== id))
  }
  function expandGroups(open) {
    for (const group of groupList.current.querySelectorAll('details'))
      group.open = open
  }
  return (
    <div className="qa-evidence-pickers">
      <details className="fa-disclosure">
        <summary>
          Linked responses
          {linked.length > 0 && <small> · {linked.length} selected</small>}
        </summary>
        <div className="fa-stack">
          <Field label="Search linked responses">
            <input
              type="search"
              placeholder="Question, code, section or pillar"
              value={responseSearch}
              onChange={(e) => setResponseSearch(e.target.value)}
            />
          </Field>
          {visibleGroups.length > 0 ? (
            <>
              <div className="qa-group-actions">
                <Action onClick={() => expandGroups(true)}>Expand all</Action>
                <Action onClick={() => expandGroups(false)}>
                  Collapse all
                </Action>
              </div>
              <div className="qa-response-groups" ref={groupList}>
                {visibleGroups.map((group) => {
                  return (
                    <details
                      key={JSON.stringify([group.id, responseTerm])}
                      open={Boolean(responseTerm)}
                    >
                      <summary>
                        {group.name}
                        {group.selected > 0 && (
                          <small> · {group.selected} selected</small>
                        )}
                      </summary>
                      <div className="qa-choice-list">
                        {group.questions.map((q) => (
                          <Tick
                            key={q.id}
                            label={
                              <span>
                                <small>{displayCode(q)}</small> {title(q.label)}
                              </span>
                            }
                            checked={linked.includes(q.id)}
                            onChange={(v) =>
                              toggle('questions', linked, q.id, v)
                            }
                          />
                        ))}
                      </div>
                    </details>
                  )
                })}
              </div>
            </>
          ) : (
            <p role="status">No matching responses.</p>
          )}
        </div>
      </details>
      <details className="fa-disclosure">
        <summary>
          Sai Connect and calculated data points
          {selectedPoints.length > 0 && (
            <small> · {selectedPoints.length} selected</small>
          )}
        </summary>
        <div className="fa-stack">
          <Field label="Search data points">
            <input
              type="search"
              placeholder="Name, code or source path"
              value={pointSearch}
              onChange={(e) => setPointSearch(e.target.value)}
            />
          </Field>
          {points.length ? (
            <div className="qa-choice-list qa-point-list">
              {points.map((point) => (
                <Tick
                  key={point.id}
                  label={title(point.label) || point.id}
                  checked={selectedPoints.includes(point.id)}
                  onChange={(v) =>
                    toggle('dataPoints', selectedPoints, point.id, v)
                  }
                />
              ))}
            </div>
          ) : (
            <p role="status">No matching data points.</p>
          )}
        </div>
      </details>
      {(owner || linked.length > 0) && (
        <details className="fa-disclosure">
          <summary>Response evidence settings{responses.some(response => response.error) && ' · Review source'}</summary>
          <div className="fa-stack">
            {responses.map(({ id, own, question: q, link: rule, error: sourceError }) => {
              const editLink = (next) =>
                own
                  ? update('responseInput', { ...rule, ...next })
                  : update('inputLinks', {
                      ...item.inputLinks,
                      [id]: { ...rule, ...next },
                    })
              const linkedFields = q ? evidenceFields(q) : []
              const needsField = q?.type === 'group' && !rule.field
              const isRecordSet = q?.type === 'records' || q?.allowAddRecords
              return (
                <details key={id} className="fa-disclosure">
                  <summary>
                    {own ? 'This response' : q ? displayCode(q) : id} · Evidence
                    settings{sourceError && ' · Review source'}
                  </summary>
                  <Tick
                    label="Use this evidence"
                    checked={rule.active !== false}
                    onChange={(active) => editLink({ active })}
                  />
                  {rule.active !== false && (
                    <>
                      {!own && linkedFields.length > 0 && (
                        <Field label="Linked field">
                          <select
                            value={rule.field || ''}
                            onChange={(e) =>
                              editLink({ field: e.target.value })
                            }
                          >
                            <option value="">Choose a field</option>
                            {linkedFields.map((f) => (
                              <option key={f.id} value={f.id}>
                                {title(f.label)}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      {q &&
                        (sourceError || (!needsField && !isRecordSet) ? (
                          <ResponseSourceSetting
                            question={q}
                            link={rule}
                            catalog={catalog}
                            change={(source) => editLink({ source })}
                          />
                        ) : (
                          <small>
                            {isRecordSet
                              ? 'Use a calculated data point to assess a set of records.'
                              : 'Choose a field to see its available evidence sources.'}
                          </small>
                        ))}
                    </>
                  )}
                </details>
              )
            })}
          </div>
        </details>
      )}
    </div>
  )
}
// The editor knows where the question being edited is used, with its unsaved changes, so
// its own settings count too. `onOpenUse` opens one of those places.
function DefinitionEditor({ editor, setEditor, onOpenUse }) {
  const { kind, item, catalog, isNew } = editor
  const edited = React.useMemo(() => {
    if (kind !== 'question') return null
    const questions = catalog.questions || []
    return {
      ...catalog,
      questions: questions.some((q) => q.id === item.id)
        ? questions.map((q) => (q.id === item.id ? item : q))
        : [...questions, item],
    }
  }, [kind, catalog, item])
  const context = React.useMemo(() => ({
    fresh: Boolean(isNew),
    usesOf: (fields, option) =>
      edited && !isNew ? itemUses(edited, { question: item.id, fields, ...(option != null && { option }) }) : [],
    openUse: onOpenUse || null,
  }), [edited, isNew, item.id, onOpenUse])
  return (
    <EditingContext.Provider value={context}>
      <DefinitionFields editor={editor} setEditor={setEditor} />
    </EditingContext.Provider>
  )
}
function DefinitionFields({ editor, setEditor }) {
  const locale = 'en'
  const { usesOf } = React.useContext(EditingContext)
  const { kind, item, catalog } = editor
  const numbered = kind === 'question' || kind === 'indicator'
  const parent = numbered && catalog.sections.find((s) => s.id === item.section)
  const savedNumber = numbered && (indicatorNumber(item) || item.id)
  const change = (next) => setEditor({ ...editor, item: next })
  const update = (k, v) => change({ ...item, [k]: v })
  // Moving a question to another section suggests the next free number under its
  // abbreviation. Back in its saved section, it keeps its saved number.
  const savedSection = !editor.isNew && catalog.questions.find((q) => q.id === item.id)?.section
  function moveTo(section) {
    if (section === savedSection)
      return setEditor({ ...editor, item: { ...item, section }, number: undefined })
    const number = suggestedNumber(section, editor.usedCodes || [])
    setEditor({
      ...editor,
      item: { ...item, section, ...(editor.isNew && { id: questionId(section, number) }) },
      number,
    })
  }
  const ordered = catalog.sections.flatMap((s) =>
    catalog.questions.filter((q) => q.section === s.id),
  )
  const position = ordered.findIndex((q) => q.id === item.id)
  const preceding = position < 0 ? ordered : ordered.slice(0, position)
  const details = (
    <div className={numbered ? 'fa-stack fa-indicator-details' : 'fa-stack'}>
      {numbered ? (
        <div className="fa-indicator-identity">
          {kind === 'question' ? (
            <label className="fa-pillar-name">
              <span>Section / pillar</span>
              <select
                required
                value={item.section}
                onChange={(e) => moveTo(e.target.value)}
              >
                {catalog.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {sectionTitle(s)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="fa-pillar-name">
              <span>Section / pillar</span>
              <strong>{sectionTitle(parent)}</strong>
            </div>
          )}
          <label className="fa-number-input">
            <span className="fa-number-label">Indicator number</span>
            <span className="fa-number-prefix" aria-hidden="true">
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
          </label>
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
      {kind === 'question' && (
        <LocalText record={item} prop="subsection" label="Subheading" locale={locale} change={change} />
      )}
      {numbered && <Tick label="Assess this indicator"
        checked={kind === 'indicator' ? item.evaluationEnabled : item.indicator?.evaluationEnabled}
        onChange={enabled => kind === 'indicator' ? update('evaluationEnabled', enabled)
          : update('indicator', { ...(item.indicator || blank.question.indicator), evaluationEnabled: enabled })} />}
      {(kind === 'indicator' || (kind === 'question' && item.indicator)) && (
        <ClassificationSettings item={kind === 'indicator' ? item : item.indicator}
          change={kind === 'indicator' ? change : v => update('indicator', v)} catalog={catalog} />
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
          <AssessmentDataPoint {...{item,change,catalog}} />
          {!item.calculation && ['choice','multi'].includes(item.dataType) && (
            <details className="fa-disclosure">
              <summary>Permitted source options</summary>
              <small>Use the stable option codes returned by the source.</small>
              <OptionsEditor {...{item,change,locale}} sourceOptions />
            </details>
          )}
          {!item.calculation && [
            ['path', 'Location in Sai Connect'],
            ['dataType', 'Value type'],
            ['schemaVersion', 'Sai Connect data version'],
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
      {kind === 'question' && (
        <UsedBy uses={usesOf([])} what="This question" then="Change these first to delete it." />
      )}
    </div>
  )
  const readOnly = editor.mode === 'inspect'
  if (!numbered) return readOnly ? <fieldset disabled className="fa-unset">{details}</fieldset> : details
  // Without a permission, its part of the editor stays visible but read-only.
  const locks = editor.locks || {}
  const framework = (content) =>
    locks.frameworks ? <fieldset disabled className="fa-unset">{content}</fieldset> : content
  if (kind === 'indicator') {
    return (
      <EditorTabs
        label="Indicator settings"
        readOnly={readOnly}
        tabs={[
          { label: 'Details', content: framework(details) },
          {
            label: 'Assessment', disabled: !item.evaluationEnabled,
            content: (
              <IndicatorSettings
                item={item}
                change={change}
                catalog={catalog}
                includeEvidence={false} showToggle={false}
                criteriaLocked={locks.criteria}
              />
            ),
          },
          {
            label: 'Evidence',
            content: (
              <><fieldset className="fa-unset" disabled={locks.criteria}><IndicatorEvidence item={item} change={change} catalog={catalog} /></fieldset>
              <React.Suspense fallback={null}><IndicatorPreview indicator={item} catalog={catalog} SampleData={SampleData}/></React.Suspense></>
            ),
          },
        ]}
      />
    )
  }
  const answers = (
    <div className="fa-stack fa-answer-settings">
      <div className="fa-answer-question" lang="en">
        <small>Question in English</small>
        <p>{title(item.label) || 'Enter the English question in Details.'}</p>
      </div>
      <ValueEditor
        item={item}
        change={change}
        locale={locale}
        published={editor.live?.questions?.find((q) => q.id === item.id)}
        preceding={preceding} siblings={preceding} earlier={preceding}
        points={(catalog.dataPoints || []).filter(p=>!p.calculation)}
      />
      {editor.mode === 'definition' && editor.kind === 'question' && !editor.phone && (
        <Action icon={Smartphone} onClick={() => setEditor((e) => ({ ...e, phone: true }))}>
          Preview on a phone
        </Action>
      )}
      {item.unknown && (
        <LocalText record={item} prop="unknownLabel" label="Unknown answer label" locale={locale} change={change} />
      )}
      {item.type === 'group' && (() => {
        const summable = totalAvailable(item)
        return (
          <div className="fa-stack">
            <Tick
              label="Show a total of the fields"
              checked={item.totalLabel}
              disabled={!item.totalLabel && !summable}
              onChange={(on) => {
                const { totalLabel, ...rest } = item
                change(on ? { ...rest, totalLabel: { en: 'Total' } } : rest)
              }}
            />
            {!item.totalLabel && !summable && (
              <small>A total can be shown when every field in the group is a whole number or decimal.</small>
            )}
            {item.totalLabel && (
              <LocalText record={item} prop="totalLabel" label="Total label" locale={locale} change={change} required />
            )}
          </div>
        )
      })()}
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
      {item.indicator && (
        <IndicatorSettings
          catalog={catalog}
          owner={item} showToggle={false}
          item={item.indicator}
          change={(v) => update('indicator', v)}
          criteriaLocked={locks.criteria}
        />
      )}
    </div>
  )
  return (
    <EditorTabs
      label="Indicator settings"
      readOnly={readOnly}
      tabs={[
        { label: 'Details', content: framework(details) },
        { label: 'Answers', content: framework(answers) },
        { label: 'Assessment', content: assessment, disabled: !item.indicator?.evaluationEnabled },
      ]}
    />
  )
}
// A question's phone preview passes the question, so its sample rows are
// entered with that question's own fields.
function SampleData({ catalog, source, change, question }) {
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
    (findField(question ? [question, ...catalog.questions] : catalog.questions) || {
      type: Object.hasOwn(types, pointAnswerType(point))
        ? pointAnswerType(point)
        : 'text',
      label: point.label,
    })
  // Sample rows keep a linked column under its own name, as Sai Connect sends it,
  // so every answer linked to the same list reads the sample value.
  const columns = new Map(), byColumn = new Map()
  if (field?.type === 'records') {
    const prefix = point.path + '[].'
    for (const f of field.fields || []) {
      const column = !['manual', 'backend'].includes(f.sourceMode) &&
        points.find((p) => p.id === f.dataPoint)
      if (!column || column.active === false || !column.path?.startsWith(prefix)) continue
      const name = column.path.slice(prefix.length)
      columns.set(f.id, name)
      if (!byColumn.has(name)) byColumn.set(name, f.id)
    }
  }
  const rename = (rows, key) =>
    Array.isArray(rows) && columns.size
      ? rows.map((row) => row && typeof row === 'object' && !Array.isArray(row)
        ? Object.fromEntries(Object.entries(row).map(([k, v]) => [key(k), v]))
        : row)
      : rows
  function setValue(next) {
    const value = rename(next, (k) => columns.get(k) ?? k)
    const data = structuredClone(source.data)
    let parent = data
    const path = sourcePathKeys(point.path)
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
    change({ ...source, data })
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
            value={rename(pathValue(source.data, point.path), (k) => byColumn.get(k) ?? k)}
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
  gradation: 'Gradation',
  translations: 'Translation',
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
  previewQuestion,
}) {
  const [expanded, setExpanded] = useState({})
  const filtering = Boolean(section || search.trim() || filter !== 'all')
  const all = definitionList(catalog, kind)
  function preview(item, rowKind) {
    const name = 'Preview ' + displayCode(item)
    if (rowKind === 'indicator')
      return (
        <React.Suspense fallback={null}>
          <IndicatorPreview indicator={item} catalog={catalog} SampleData={SampleData}
            label="Preview" ariaLabel={name} icon={Eye} />
        </React.Suspense>
      )
    if (rowKind !== 'question') return null
    return (
      <Action icon={Eye} aria-label={name} onClick={() => previewQuestion(item)}>
        Preview
      </Action>
    )
  }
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
        (kind === 'point' ? x.path : '') +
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
            {kind === 'point' && <col className="fa-col-details" />}
            {editable && <col className="fa-col-actions" />}
          </colgroup>
          <thead>
            <tr>
              <th>Item</th>
              {kind === 'section' && <th>Questions</th>}
              <th>Status</th>
              {kind === 'point' && <th>Details</th>}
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
                      <th colSpan={editable ? 3 : 2}>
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
                                : rowKind === 'point'
                                  ? item.path
                                  : displayCode(item)}
                            </small>
                            <b>
                              {kind === 'section'
                                ? sectionTitle(item)
                                : title(item.label)}
                            </b>
                            {!editable && (
                              <div className="fa-line">
                                <Action icon={Eye} onClick={() => edit(item, rowKind)}>
                                  View details
                                </Action>
                                {preview(item, rowKind)}
                              </div>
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
                          {kind === 'point' && (
                            <td data-label="Details">{item.path}</td>
                          )}
                          {editable && (
                            <td data-label="Actions">
                              <div className="fa-line">
                                {/* Keeps Preview and Edit in line with the question rows. */}
                                {rowKind === 'indicator' && <span className="fa-order-slot" aria-hidden="true" />}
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
                                {preview(item, rowKind)}
                                <Action
                                  icon={Pencil}
                                  aria-label={'Edit ' + displayCode(item)}
                                  onClick={() => edit(item, rowKind)}
                                >
                                  Edit
                                </Action>
                                {rowKind === 'point' && (
                                  <Action
                                    icon={Trash2}
                                    title="Delete data point"
                                    aria-label={'Delete ' + item.path}
                                    onClick={() => remove(item, rowKind)}
                                  />
                                )}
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
      {item.role === 'translator' && (
        <TranslationLanguages selected={item.translationLanguages}
          onChange={(value) => update('translationLanguages', value)} />
      )}
      {item.role === 'convenor' && (
        <Field
          label="Sai Connect Samithi ID"
          hint="Enter the numeric unit ID used by Sai Connect to load this unit’s profile."
        >
          <input
            inputMode="numeric"
            pattern="[1-9][0-9]{0,14}"
            maxLength={15}
            value={item.saiConnectSamithiId || ''}
            onChange={(e) => update('saiConnectSamithiId', e.target.value)}
          />
        </Field>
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
      {!!allowedRights(item.role).length && (
        <section className="fa-stack" aria-label="What this person can do">
          <h3>What this person can do</h3>
          <PermissionList
            codes={allowedRights(item.role)} checked={item.rights || []}
            disabled={item.role === 'translator'} local
            onChange={(key, yes) => update('rights', yes
              ? [...(item.rights || []), key]
              : (item.rights || []).filter((right) => right !== key))}
          />
        </section>
      )}
      <Tick
        label="Account active"
        checked={active(item)}
        onChange={(v) => update('active', v)}
      />
    </div>
  )
}
// The editor's catalogue with the question as it is being edited, for its phone preview.
function questionPreview(editor) {
  const question = withoutEditorKeys(editor.item)
  const questions = editor.catalog.questions
  const at = questions.findIndex((q) => q.id === question.id)
  let next
  if (at >= 0) next = questions.map((q, i) => (i === at ? question : q))
  else {
    // A new question goes after the last question of its section.
    const last = questions.findLastIndex((q) => q.section === question.section)
    next = [...questions]
    next.splice(last < 0 ? questions.length : last + 1, 0, question)
  }
  return { catalog: { ...editor.catalog, questions: next }, startAt: question.id, question }
}
// The fields and choices of an unsaved item keep their React key while their codes change.
function withKeys(item) {
  if (!item || typeof item !== 'object') return item
  const keyed = (list, nested) => list.map((x) =>
    x && typeof x === 'object' ? (nested ? withKeys : (v) => v)({ ...x, _key: x._key || x.id }) : x)
  return {
    ...item,
    ...(Array.isArray(item.options) && { options: keyed(item.options, false) }),
    ...(Array.isArray(item.fields) && { fields: keyed(item.fields, true) }),
  }
}
function withoutEditorKeys(value) {
  if (Array.isArray(value)) return value.map(withoutEditorKeys)
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== '_new' && key !== '_customCode' && key !== '_key')
        .map(([key, v]) => [key, withoutEditorKeys(v)]),
    )
  return value
}
function editionLabel(edition) {
  if (edition.status === 'DRAFT') return edition.name || 'Working draft'
  return 'Version ' + edition.version + (edition.name ? ' · ' + edition.name : '')
}
function VersionSummary({ api, onEdit, onView }) {
  const [versions, setVersions] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    api('masterVersions').then(
      (result) => {
        if (live) setVersions(result.versions)
      },
      (err) => {
        if (live) setError(err.message)
      },
    )
    return () => {
      live = false
    }
  }, [api])
  return (
    <div className="fa-dialog-body fa-stack">
      {error && <p role="alert">{error}</p>}
      {!versions && !error && <p role="status">Loading versions…</p>}
      {versions?.map((v) => (
        <article className="fa-record" key={v.id}>
          <div className="fa-record-info">
            <b>
              {editionLabel(v)} ·{' '}
              {v.status === 'DRAFT'
                ? 'Unpublished'
                : v.status === 'PUBLISHED'
                  ? 'Active'
                  : 'Inactive'}
            </b>
            <small>
              {v.sections} sections and pillars · {v.questions} questions /
              indicators · {v.points} data points
            </small>
            {v.publishedAt && (
              <small>Published {v.publishedAt.slice(0, 10)}</small>
            )}
          </div>
          <button className="fa-action" onClick={() => onView(v.id)}>Open</button>
          {onEdit && (
            <button className="fa-action" onClick={() => onEdit(v)}>
              Use for a draft
            </button>
          )}
        </article>
      ))}
    </div>
  )
}
export function FrameworkAdmin({
  state,
  api,
  refresh,
  cycleSelector,
  legacyCycleSelector,
  onCycleSaved,
  onQuestionSaved,
  onMaintenance,
}) {
  const rights = state.rights || []
  const can = (right) => rights.includes(right)
  const frameworks = state.frameworks || []
  // Each admin level has its own framework; cycles and accounts still use Samithi and Bhajan Mandali only.
  const levels = state.frameworkLevels || []
  const level = state.frameworkLevel || 'unit'
  const unitFrameworks = frameworks.filter((f) => (f.level || 'unit') === 'unit')
  const tabs = [
    {
      id: 'framework',
      label: 'Frameworks',
      icon: Layers,
      show: can('frameworks') || can('assessment') || can('dataPoints') || can('publish'),
    },
    {
      id: 'cycles',
      label: 'Assessment cycles',
      icon: History,
      show: can('cycles') || can('assessment') || can('publish'),
    },
    { id: 'snapshots', label: 'Organisational snapshots', icon: GitBranch, show: can('cycles') || can('publish') },
    {
      id: 'submissions',
      label: 'Submissions',
      icon: ArchiveRestore,
      show: state.canReadSubmissions || can('responses') || can('reopen'),
    },
    {
      id: 'translations',
      label: 'Translation',
      icon: Languages,
      show: can('translate') && !can('frameworks') && !can('publish'),
    },
    { id: 'accounts', label: 'Accounts', icon: Users, show: can('users') },
    { id: 'access', label: 'User access', icon: ShieldCheck, show: can('users') },
    {
      id: 'integrations',
      label: 'Integration settings',
      icon: ShieldCheck,
      show: (state.profile?.role === 'admin' && can('cycles')) || can('integrations'),
    },
    { id: 'audit', label: 'Change history', icon: History, show: can('audit') },
    // System administrators also find maintenance mode here.
    { id: 'settings', label: 'Settings', icon: Settings, show: can('settings') || !!state.maintenance },
  ].filter((t) => t.show)
  const [snapshotGuard, setSnapshotGuard] = useState(false)
  const ask = useConfirmation()
  const [legacySubmissions, setLegacySubmissions] = useState(false)
  const [tabId, setTab] = useState('')
  const tab = tabs.find((t) => t.id === tabId)?.id || tabs[0]?.id
  // Keep the chosen tab in view when the tab row scrolls sideways, without moving the page.
  const tabRow = useRef(null)
  useEffect(() => {
    const row = tabRow.current
    const button = row?.querySelector('[aria-current="page"]')
    if (!button) return
    if (button.offsetLeft < row.scrollLeft) row.scrollLeft = button.offsetLeft
    else if (button.offsetLeft + button.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollLeft = button.offsetLeft + button.offsetWidth - row.clientWidth
  }, [tab])
  const editions = state.masterEditions || []
  const edition = editions.find((v) => v.id === state.selectedEditionId)
  const isDraft = edition?.status === 'DRAFT'
  const configurable = isDraft && can('frameworks')
  const editablePoints = isDraft && can('dataPoints')
  // Questions and indicators open for editing with either permission; the editor locks the other part.
  const editableKind = (rowKind) =>
    rowKind === 'point' ? editablePoints
      : configurable || (isDraft && can('assessment') && rowKind !== 'section')
  // A published version's question settings change with publishing permission and the
  // permission a draft edit of the same settings needs.
  const publishedSettings = (current) =>
    Boolean(edition) && !isDraft && current?.kind === 'question' && Boolean(current.item?.indicator) &&
    can('publish') && (can('frameworks') || can('assessment'))
  const storedFrame = frameworks.find((f) => f.id === (state.masterId || masterFrameworkId))
  const frame = storedFrame && { ...storedFrame, draftRevision: edition?.revision ?? storedFrame.draftRevision }
  const catalog = frame?.draft || frame?.inspection || frame?.live
  // A level's framework is started with a first draft. The master framework of
  // Samithis and Bhajan Mandalis exists in every provisioned database, but may
  // have no versions yet.
  const notStarted = !(frame && catalog) && (level !== 'unit' || Boolean(frame))
  const [translationEditing, setTranslationEditing] = useState(false)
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
      next.item = withKeys(next.item)
      if (next.kind === 'question' || next.kind === 'indicator') {
        next.number = suggestedNumber(next.item.section, usedCodes)
        next.item.id = questionId(next.item.section, next.number)
      } else
        next.item.id =
          next.kind === 'section' ? '' : 'point-' + crypto.randomUUID()
    }
    next.revisions = Object.fromEntries(
      frame ? [[frame.id, frame.draftRevision]] : [],
    )
    if (next.mode === 'definition') {
      next.usedCodes = usedCodes
      next.live = frame?.live
    }
    setEditor(next)
  }
  async function switchLevel(next) {
    if (lock.current || translationEditing) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await refresh(null, next)
      setSection('')
      setEditor(null)
    } catch (err) {
      setError(err.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function switchEdition(id) {
    if (lock.current || translationEditing) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await refresh(id)
      setSection('')
      setEditor(null)
    } catch (err) {
      setError(err.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function useForDraft(source) {
    open({ mode: 'restore', source, destination: 'create', name: '' })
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
      let result
      try {
        result = await api(action, data)
      } catch (e) {
        // A change to a published version names what it affects before it is made.
        if (!e?.confirmRequired) throw e
        if (!(await ask('Change a published version?', e.message, 'Save and apply'))) return
        result = await api(action, { ...data, confirmPublished: true })
      }
      setEditor(null)
      setMessage(typeof success === 'function' ? success(result) : success)
      after?.()
      if (
        action === 'saveMasterDefinition' &&
        data.kind === 'question' &&
        !data.isNew &&
        !result.edit?.moved &&
        // Saved onto a newer draft, so the whole draft is reloaded.
        !result.edit?.rebased
      )
        onQuestionSaved(result.edit)
      else await refresh(result.editionId)
    } catch (e) {
      if (e?.stale) {
        // The editor keeps the revisions and catalogue it was opened with, so a
        // retry would conflict again. Load the latest copy before another edit.
        setEditor(null)
        try {
          // A discarded edition can no longer be loaded. Fall back to the default.
          await refresh().catch(() => refresh(null))
          setError(
            'Your change was not saved because this information changed in another session. ' +
              'The latest version is now shown. Review it and make your change again.',
          )
        } catch {
          setError(e.message)
        }
      } else setError(e?.message || 'The request could not be completed.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const base = () => ({ catalog, revision: frame.draftRevision, id: frame.id })
  const changeTab = async (id) => {
    if (id !== tab && snapshotGuard === 'busy') return
    if (id !== tab && snapshotGuard) {
      const discard = await ask(
        'Leave without saving?',
        'Unsaved changes on this screen will be discarded.',
        'Discard and leave',
      )
      if (!discard) return
    }
    if (tab !== id) setSnapshotGuard(false)
    setTab(id)
    setTerm('')
    setFilter('all')
    setSection('')
    setMessage('')
    setError('')
  }
  const edit = (item, rowKind) =>
    open({
      mode: editableKind(rowKind) ? 'definition' : 'inspect',
      locks: { frameworks: !can('frameworks'), criteria: !can('assessment') },
      kind: rowKind,
      item: structuredClone(item),
      // The item as opened. The server compares it with the latest draft.
      opened: structuredClone(item),
      ...base(),
    })
  // Opens a place where the edited item is used, after asking to discard unsaved changes.
  async function openUse(use) {
    const target = catalog?.[collection[use.kind]]?.find((x) => x.id === use.id)
    if (!target || lock.current) return
    const unsaved = editor?.mode === 'definition' &&
      JSON.stringify(withoutEditorKeys(editor.item)) !== JSON.stringify(withoutEditorKeys(editor.opened ?? null))
    if (unsaved && !(await ask('Open ' + (title(target.label) || target.id) + '?',
      'Unsaved changes on this screen will be discarded.', 'Discard and open')))
      return
    edit(target, use.kind)
  }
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
        order: {
          key,
          ids: next.map((x) => x.id),
          previous: items.map((x) => x.id),
        },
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
          const saved = !editor.isNew && editor.kind === 'question' &&
            editor.catalog.questions.find((q) => q.id === next.id)
          const target = editor.catalog.sections.find((s) => s.id === next.section)
          run(
            'saveMasterDefinition',
            {
              id: editor.id,
              kind: editor.kind,
              item: next,
              isNew: Boolean(editor.isNew),
              opened: editor.isNew ? undefined : editor.opened,
              revisions: editor.revisions,
            },
            saved && saved.section !== next.section
              ? `Moved ${displayCode(saved)} to ${sectionTitle(target)} as ${displayCode(next)}.`
              : 'Master draft saved.',
          )
          break
        }
        // Only this item is sent. The server puts it into the latest draft.
        run(
          'saveConfig',
          {
            id: editor.id,
            revision: editor.revision,
            definition: {
              key,
              item: next,
              isNew: Boolean(editor.isNew),
              opened: editor.isNew ? undefined : editor.opened,
            },
            newIndicator:
              editor.kind === 'indicator' && editor.isNew ? next.id : undefined,
          },
          'Item saved to the draft.',
        )
        break
      }
      case 'publishedAssessment':
        run(
          'savePublishedAssessment',
          {
            editionId: edition.id,
            revision: edition.revision,
            question: editor.item.id,
            indicator: editor.item.indicator,
          },
          (result) =>
            'Assessment settings saved in version ' + edition.version + '.' +
            (result.superseded ? ' Earlier question assessment and grades were superseded; run them again.' : ''),
        )
        break
      case 'deletePoint':
        run(
          'deleteMasterDataPoint',
          {
            pointId: editor.item.id,
            opened: editor.item,
            revision: editor.revisions[frame.id],
          },
          'Data point removed from the master draft.',
        )
        break
      case 'deleteQuestion':
        run(
          'deleteMasterQuestion',
          {
            id: frame.id,
            kind: 'question',
            item: { id: editor.item.id },
            opened: editor.item,
            revisions: editor.revisions,
          },
          'Question removed from the master draft.',
        )
        break
      case 'discard':
        run('manageMasterDraft', {
          mode: 'discard', sourceId: editor.source.id, sourceRevision: editor.source.revision,
        }, 'Working draft discarded.', () => setSection(''))
        break
      case 'blank':
        run('manageMasterDraft', { mode: 'blank', name: editor.name }, 'Blank working draft created.')
        break
      case 'copyLevel': {
        const [fromLevel, fromVersion] = editor.from.split(':')
        run('manageMasterDraft', { mode: 'copy', fromLevel, fromVersion: Number(fromVersion), name: editor.name },
          'Working draft created from ' + levelLabel(fromLevel) + ' version ' + fromVersion + '.')
        break
      }
      case 'rename':
      case 'restore': {
        const rename = editor.mode === 'rename'
        const target = editions.find((v) => v.id === Number(editor.targetId))
        run('manageMasterDraft', {
          mode: rename ? 'rename' : editor.destination,
          sourceId: editor.source.id, sourceRevision: editor.source.revision,
          name: editor.name, targetId: target?.id, targetRevision: target?.revision,
        }, rename ? 'Draft renamed.' : editor.destination === 'create' ? 'Working draft created.' : 'Selected draft replaced.')
        break
      }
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
            assessmentId:editor.item.assessmentId,
            revision: editor.item.revision,
            reason: editor.reason.trim(),
          },
          'Submission reopened for the convenor.',
        )
        break
      case 'import': {
        const source = frame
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
  const source = frame
  const searchRows = (rows) =>
    rows.filter((row) =>
      Object.values(row).some(
        (v) =>
          typeof v === 'string' &&
          v.toLowerCase().includes(term.trim().toLowerCase()),
      ),
    )
  const phoneShown = editor?.mode === 'definition' && editor.kind === 'question' && Boolean(editor.phone)
  const phoneSettings = {
    api,
    level,
    edition: level + '/' + (state.selectedEditionId ?? 'active'),
    canLoad: can('frameworks') || can('dataPoints'),
    SampleData,
  }
  const modalTitles = {
    chooseSection: 'Choose a section or pillar',
    deleteQuestion: 'Delete indicator',
    deletePoint: 'Delete data point',
    definition:
      (editor?.isNew ? 'Add ' : 'Edit ') +
      (editor?.kind === 'question' ? 'indicator' : editor?.kind || ''),
    preview: 'Questionnaire preview',
    inspect: 'View details',
    publishedAssessment: 'Edit assessment settings',
    publish: 'Publish framework version',
    versions: 'Version summary',
    download: 'Download questionnaire',
    restore: 'Use for a draft',
    blank: 'New blank draft',
    copyLevel: 'Copy another level’s framework',
    rename: 'Rename draft',
    discard: 'Discard working draft?',
    import: 'Copy an existing item',
    reopen: 'Reopen submission',
    account: editor?.isNew ? 'Add account' : 'Edit account',
  }
  const levelSelector = levels.length > 0 && (
    <Field label="Framework level">
      <select value={level} disabled={busy || translationEditing} onChange={(e) => switchLevel(e.target.value)}>
        {levels.map((l) => (
          <option key={l.id} value={l.id}>{l.label}{l.started ? '' : ' · Not started'}</option>
        ))}
      </select>
    </Field>
  )
  // Published versions of the other levels' frameworks, to start a draft from.
  const copySources = frameworks
    .filter((f) => isLevelMaster(f.id) && f.level !== level && f.versions?.length)
    .flatMap((f) => [...f.versions].reverse().map((version) => ({
      key: f.level + ':' + version,
      label: levelLabel(f.level) + ' · Version ' + version + (version === f.published ? ' · Active' : ''),
    })))
  const editionSelector = edition && (
    <Field label="Framework version or draft">
      <select value={edition.id} disabled={busy || translationEditing}
        onChange={(e) => switchEdition(Number(e.target.value))}>
        {['DRAFT', 'PUBLISHED', 'ARCHIVED'].map((status) => {
          const options = editions.filter((v) => v.status === status)
          return options.length > 0 && (
            <optgroup key={status} label={{DRAFT: 'Working drafts', PUBLISHED: 'Active version', ARCHIVED: 'Earlier versions'}[status]}>
              {options.map((v) => <option key={v.id} value={v.id}>{editionLabel(v)}</option>)}
            </optgroup>
          )
        })}
      </select>
    </Field>
  )
  return (
    <ChoiceListProvider api={api}>
    <section className="fa-workspace" aria-label="Framework administration">
      <nav ref={tabRow} className="fa-tabs" aria-label="Administration areas">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            aria-current={tab === id ? 'page' : undefined}
            disabled={busy || translationEditing}
            onClick={() => changeTab(id)}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}
      </nav>
      {/* Kept in view while a long list is scrolled, so a save result is seen. */}
      {message && (
        <div role="status" className="fa-success fa-page-notice">
          <CheckCircle2 size={18} />
          {message}
        </div>
      )}
      {error && !editor && (
        <div role="alert" className="fa-error fa-page-notice">
          {error}
        </div>
      )}
      {tab === 'framework' && notStarted && (
        <div className="fa-frame">
          <div className="fa-frame-name">
            <h2>{level === 'unit' ? 'Master framework' : levelLabel(level) + ' framework'}</h2>
            {levelSelector}
            <small>
              {level === 'unit'
                ? 'The master framework has no versions yet. Start it with a blank draft, or copy a published version of another level\'s framework and change its questions and indicators.'
                : 'This level\'s framework has not been started. Start it with a blank draft, or copy a published version of another level\'s framework and change its questions and indicators. It keeps the same structure, answer types and assessment settings, and is published separately.'}
            </small>
          </div>
          {can('frameworks') && (
            <div className="fa-actions">
              <Action icon={Plus} disabled={busy} onClick={() => open({ mode: 'blank', name: '' })}>
                New blank draft
              </Action>
              <Action icon={Copy} disabled={busy || !copySources.length}
                onClick={() => open({ mode: 'copyLevel', from: copySources[0]?.key || '', name: '' })}>
                Copy another level's framework
              </Action>
            </div>
          )}
        </div>
      )}
      {tab === 'framework' && frame && catalog && (
        <>
          <div className="fa-frame">
            <div className="fa-frame-name">
              <h2>{level === 'unit' ? 'Master framework' : levelLabel(level) + ' framework'}</h2>
              {levelSelector}
              {editionSelector}
              {edition && <small>{isDraft ? 'Working draft · Revision ' + edition.revision :
                edition.status === 'PUBLISHED' ? 'Active published version · Read only' : 'Earlier published version · Read only'}</small>}
            </div>
            <div className="fa-actions">
              <Action icon={History} disabled={busy || translationEditing} onClick={() => open({ mode: 'versions' })}>
                Version summary
              </Action>
              {edition && can('frameworks') && (
                <Action icon={Copy} disabled={busy || translationEditing} onClick={() => useForDraft(edition)}>
                  Use for a draft
                </Action>
              )}
              {can('frameworks') && (
                <Action icon={Plus} disabled={busy || translationEditing} onClick={() => open({ mode: 'blank', name: '' })}>
                  New blank draft
                </Action>
              )}
              {configurable && (
                <Action icon={Pencil} disabled={busy || translationEditing} onClick={() =>
                  open({ mode: 'rename', source: edition, name: editionLabel(edition) })}>
                  Rename draft
                </Action>
              )}
              {configurable && (
                <Action icon={Trash2} disabled={busy || translationEditing}
                  onClick={() => open({ mode: 'discard', source: edition })}>
                  Discard draft
                </Action>
              )}
              <Action
                icon={Eye}
                disabled={busy}
                onClick={() => open({ mode: 'preview', catalog })}
              >
                Preview
              </Action>
              {can('frameworks') && editions.length > 0 && (
                <Action icon={FileDown} disabled={busy || translationEditing} onClick={() => open({ mode: 'download' })}>
                  Download questionnaire
                </Action>
              )}
              {isDraft && can('publish') && (
                <Action
                  icon={ShieldCheck}
                  tone="accent"
                  disabled={busy || translationEditing}
                  onClick={() => open({ mode: 'publish', ...base() })}
                >
                  Publish draft
                </Action>
              )}
            </div>
          </div>
          <div className="fa-layout" inert={busy}>
            <aside className="fa-index">
              <h2>Configuration</h2>
              {[
                [BookOpen, 'section'],
                [ListChecks, 'question'],
                [GitBranch, 'point'],
                [Award, 'gradation'],
                [Languages, 'translations'],
              ].map(([Icon, k]) => (
                <button
                  key={k}
                  type="button"
                  disabled={busy || translationEditing}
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
                  {['section', 'question', 'point'].includes(k) && (
                    <small>{definitionList(catalog, k).length}</small>
                  )}
                </button>
              ))}
            </aside>
            {kind === 'gradation' ? (
              <GradationAdmin
                key={kind + edition?.id}
                api={api}
                editionId={edition?.id}
                level={level}
                catalog={catalog}
              />
            ) : kind === 'translations' ? (
              <Translations
                key={kind + edition?.id}
                editionId={edition?.id}
                onEditingChange={setTranslationEditing}
                frame={frame.id}
                editable={isDraft && canEditTranslations(state.profile)}
                editableLanguages={state.profile.role === 'delegated' ? state.profile.translationLanguages || [] : undefined}
                canApprove={isDraft && can('publish')}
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
                              : 'Name, code or response path'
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
                      edition?.id,
                      kind,
                      term.trim(),
                      section,
                      filter,
                    ])}
                    kind={kind}
                    catalog={catalog}
                    editable={kind === 'point' ? editablePoints : configurable}
                    edit={edit}
                    changeOrder={reorder}
                    filter={filter}
                    search={term}
                    section={section}
                    create={create}
                    previewQuestion={(item) => open({ mode: 'preview', catalog, startAt: item.id })}
                    remove={(item, rowKind) =>
                      open({
                        mode:
                          rowKind === 'point'
                            ? 'deletePoint'
                            : 'deleteQuestion',
                        item,
                      })
                    }
                    copyFrom={() =>
                      open({
                        mode: 'import',
                        kind,
                        ...base(),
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
      {tab === 'framework' && !catalog && !(level === 'unit' && notStarted) && (
        <p className="fa-note">No frameworks are available to this account.</p>
      )}
      {tab === 'access' && <SaiAccessAdmin api={api} systemAdmin={state.systemAdmin === true} />}
      {tab === 'integrations' && <IntegrationSettings api={api} />}
      {tab === 'settings' && (
        <PortalSettings api={api} settings={can('settings')} maintenance={state.maintenance} onMaintenance={onMaintenance} />
      )}
      {tab === 'snapshots' && (
        <OrganisationSnapshots cycles={state.cycles} configure={can('cycles')} publish={can('publish')} api={api} refresh={refresh} guard={setSnapshotGuard} />
      )}
      {tab === 'submissions' && (legacySubmissions ? (
        <button className="st-link" onClick={() => setLegacySubmissions(false)}>Back to submission tracker</button>
      ) : (
        <SubmissionHistory state={state} lang="en" onChanged={refresh}
          onLegacy={can('reopen') && state.cycles?.some(c => !c.captureId && c.status !== 'draft')
            ? () => setLegacySubmissions(true) : undefined} />
      ))}
      {tab === 'cycles' && (
        <CycleAdmin
          configure={can('cycles')}
          assessment={can('assessment')}
          publish={can('publish')}
          renderSettings={({ frozen, criteriaLocked, ...props }) => (
            <>
              <fieldset className="fa-unset" disabled={frozen}>
                <ClassificationSettings {...props} />
              </fieldset>
              <IndicatorSettings {...props} locked={frozen} criteriaLocked={criteriaLocked} />
            </>
          )}
          guard={setSnapshotGuard}
          onSaved={onCycleSaved}
          canRead={state.canReadSubmissions || can('responses')}
          canReopen={can('reopen')}
          reopenAutomatically={state.reopenAutomatically !== false}
          cards={state.cards}
          cycles={state.cycles}
          frameworks={frameworks}
          api={api}
          refresh={refresh}
        />
      )}
      {tab === 'translations' && (
        <>
          {levelSelector}
          {editionSelector}
          <Translations
            key={tab + edition?.id}
            editionId={edition?.id}
            onEditingChange={setTranslationEditing}
            frame={frame?.id}
            assignedLanguages={state.profile.translationLanguages || []}
            editable={isDraft && canEditTranslations(state.profile)}
          />
        </>
      )}
      {tab === 'audit' && cycleSelector}
      {tab === 'submissions' && legacySubmissions && legacyCycleSelector}
      {(['accounts', 'audit'].includes(tab) || (tab === 'submissions' && legacySubmissions && !state.cycle?.captureId)) && (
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
          {tab === 'accounts' && (
            <p className="fa-note">These accounts use local portal sign-in. To grant Sai Connect admin access, create a role and assign it under User access → Admin profiles.</p>
          )}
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
              <article key={a.assessmentId || a.phone} className="fa-record">
                <div className="fa-record-info">
                  <div className="fa-id">
                    {a.has_submitted ? 'Submitted' : 'In progress'} · Revision{' '}
                    {a.revision}
                  </div>
                  <b>{a.samithi || a.name}</b>
                  <small>
                    {[a.name, a.phone, a.version ? 'Version ' + a.version : '', a.captureId ? 'Snapshot ' + a.captureId : '']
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
        <SidePanel
          title={modalTitles[editor.mode]}
          onClose={close}
          className={phoneShown ? 'fa-with-phone' : ''}
          action={editor.mode === 'definition' && editor.kind === 'question' && (
            <Action icon={Smartphone} aria-pressed={phoneShown}
              onClick={() => setEditor((e) => ({ ...e, phone: !e.phone }))}>
              {phoneShown ? 'Hide phone' : 'Phone preview'}
            </Action>
          )}
        >
          {editor.mode === 'versions' ? (
            <VersionSummary
              api={api}
              onView={switchEdition}
              onEdit={can('frameworks') ? useForDraft : null}
            />
          ) : editor.mode === 'download' ? (
            <React.Suspense fallback={<p role="status" className="fa-dialog-body">Loading…</p>}>
              <QuestionnaireDownload
                api={api}
                editions={editions}
                selectedId={state.selectedEditionId}
                cycles={state.cycles || []}
                master={state.masterId || masterFrameworkId}
                categoryName={(id) => frameworks.find((f) => f.id === id)?.label || id}
              />
            </React.Suspense>
          ) : editor.mode === 'preview' ? (
            <div className="fa-dialog-body">
              <ConvenorPreview
                catalog={editor.catalog}
                startAt={editor.startAt}
                {...phoneSettings}
              />
            </div>
          ) : editor.mode === 'inspect' ? (
            <div className="fa-dialog-body">
              {publishedSettings(editor) && (
                <div className="fa-actions">
                  <Action icon={Pencil} onClick={() =>
                    setEditor((e) => ({ ...e, mode: 'publishedAssessment', item: structuredClone(e.opened ?? e.item) }))}>
                    Edit assessment settings
                  </Action>
                </div>
              )}
              <DefinitionEditor editor={editor} setEditor={setEditor} onOpenUse={openUse} />
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className="fa-dialog-body fa-stack">
                {editor.mode === 'chooseSection' && !catalog.sections.length && (
                  <p className="fa-note">Add a section or pillar under Sections and pillars first.</p>
                )}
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
                  <DefinitionEditor editor={editor} setEditor={setEditor} onOpenUse={openUse} />
                )}
                {editor.mode === 'publishedAssessment' && (
                  <PublishedAssessment editor={editor} setEditor={setEditor} version={edition?.version} />
                )}
                {editor.mode === 'deletePoint' && (
                  <p>
                    Delete <strong>{title(editor.item.label)}</strong> (
                    {editor.item.path}) from the master draft? This also removes
                    its links to questions and indicator settings.
                  </p>
                )}
                {editor.mode === 'deleteQuestion' && (
                  <p>
                    Remove {displayCode(editor.item)} from the master draft?
                    Existing published forms keep their copy.
                  </p>
                )}
                {editor.mode === 'discard' && (
                  <p>Discard <strong>{editionLabel(editor.source)}</strong>? This permanently removes this working draft and its unpublished edits.</p>
                )}
                {editor.mode === 'restore' && (
                  <>
                    <p>Copy from <strong>{editionLabel(editor.source)}</strong>.</p>
                    <Field label="Destination">
                      <select value={editor.destination} onChange={(e) => updateEditor('destination', e.target.value)}>
                        <option value="create">Create a new working draft</option>
                        <option value="replace" disabled={!editions.some((v) => v.status === 'DRAFT' && v.id !== editor.source.id)}>
                          Replace an existing working draft
                        </option>
                      </select>
                    </Field>
                    {editor.destination === 'replace' && (
                      <Field label="Draft to replace">
                        <select required value={editor.targetId || ''} onChange={(e) => updateEditor('targetId', e.target.value)}>
                          <option value="">Choose a working draft</option>
                          {editions.filter((v) => v.status === 'DRAFT' && v.id !== editor.source.id).map((v) =>
                            <option key={v.id} value={v.id}>{editionLabel(v)}</option>)}
                        </select>
                        <small>Replacing this draft overwrites its unpublished contents and keeps its name.</small>
                      </Field>
                    )}
                  </>
                )}
                {editor.mode === 'blank' && (
                  <p>Start a working draft with no sections, pillars, questions, indicators or Sai Connect data points. Published versions and other drafts are unchanged.</p>
                )}
                {editor.mode === 'copyLevel' && (
                  <>
                    <p>
                      Start a {levelLabel(level)} working draft from a published version of another level's framework.
                      That framework is unchanged; edit the copy's questions and indicators before publishing it.
                    </p>
                    <Field label="Copy from">
                      <select required value={editor.from} onChange={(e) => updateEditor('from', e.target.value)}>
                        {copySources.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                      </select>
                    </Field>
                  </>
                )}
                {(editor.mode === 'rename' || editor.mode === 'blank' || editor.mode === 'copyLevel' || (editor.mode === 'restore' && editor.destination === 'create')) && (
                  <Field label="Draft name">
                    <input required maxLength={100} value={editor.name} onChange={(e) => updateEditor('name', e.target.value)} />
                  </Field>
                )}
                {editor.mode === 'publish' && (
                  <p>
                    Publish draft revision {editor.revision} of{' '}
                    <b>{editionLabel(edition)}</b> as the next active master version?
                  </p>
                )}
                {editor.mode === 'account' && (
                  <AccountEditor
                    item={editor.item}
                    isNew={editor.isNew}
                    frameworks={unitFrameworks}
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
                        deletePoint: 'Delete from draft',
                        definition: 'Save draft',
                        publishedAssessment: 'Save settings',
                        restore: editor.destination === 'replace' ? 'Replace selected draft' : 'Create draft',
                        blank: 'Create draft',
                        copyLevel: 'Create draft',
                        rename: 'Save name',
                        discard: 'Discard draft',
                        publish: 'Publish version',
                        account: 'Save account',
                        reopen: 'Reopen submission',
                        import: 'Review item',
                      }[editor.mode]}
                </button>
              </div>
            </form>
          )}
          {phoneShown && (
            // Edits reach the phone as they are typed, before they are saved.
            <aside className="fa-phone-column" aria-label="Phone preview">
              <ConvenorPreview {...questionPreview(editor)} {...phoneSettings} />
            </aside>
          )}
        </SidePanel>
      )}
    </section>
    </ChoiceListProvider>
  )
}
export default FrameworkAdmin
