// A framework version's questionnaire laid out as an A4 report, with no responses:
// every section, question, field and, optionally, answer choice a respondent sees,
// and optionally how each indicator is assessed. Built for printing and for a
// downloaded PDF. Plain blocks only: the portal styles some elements, such as
// header, for its own pages.
import React from 'react'
import './questionnaire-document.css'
import { label, sectionTitle, fields, options } from './framework.js'
import { displayCode } from './data/definition-codes.js'
import { selectionInstruction } from './data/selection-instruction.js'
import { languages } from './data/catalog.js'
import { levelLabel } from './data/admin-levels.js'
import {
  documentSections,
  subsectionGroups,
  documentCounts,
  sourceNote,
  sourceNotes,
  listColumns,
  activityList,
  conditionText,
  limitNotes,
  listedRecords,
  groupMatrix,
  formatDate,
  indicatorFlagNames,
  indicatorNoteNames,
  ruleSummary,
} from './data/questionnaire-document.js'

const statusNames = { DRAFT: 'Working draft', PUBLISHED: 'Active published version', ARCHIVED: 'Earlier published version' }
export function versionName(version) {
  if (!version) return ''
  if (version.status === 'DRAFT') return version.name || 'Working draft'
  return 'Version ' + version.number + (version.name ? ' · ' + version.name : '')
}

const typeHints = { number: 'Whole number', decimal: 'Number' }
const listed = (item) => item.type === 'records' || (item.type === 'group' && item.allowAddRecords === true)

function Tags({ item, context, nested }) {
  const note = sourceNote(item, context.catalog)
  const tags = []
  if (note) tags.push(['source', nested ? 'From Sai Connect' : sourceNotes[note]])
  if (item.type === 'multi') tags.push(['', 'Multiple answers'])
  if (!item.required && !note) tags.push(['', context.L('Optional')])
  if (!tags.length) return null
  return (
    <p className="qd-tags">
      {tags.map(([kind, text], i) => (
        <span key={i} className={kind ? 'qd-tag-' + kind : undefined}>{i > 0 && ' · '}{text}</span>
      ))}
    </p>
  )
}

function Guidance({ item, L }) {
  const help = L(item.help), instructions = L(item.instructions)
  return (
    <>
      {help && <p className="qd-help">{help}</p>}
      {instructions && <p className="qd-help">{instructions}</p>}
    </>
  )
}

function When({ item, context, siblings }) {
  const text = conditionText(item.when, { ...context, siblings })
  return text ? <p className="qd-when"><b>Shown when</b> {text}</p> : null
}

function Limits({ item, context, own }) {
  const notes = limitNotes(item, { own, questions: context.questions, text: context.text })
  if (!notes.length) return null
  return (
    <p className="qd-limits">
      {notes.map(([name, value], i) => (
        <span key={i}>{i > 0 && ' · '}{context.L(name)} {value}</span>
      ))}
    </p>
  )
}

// "I don't know" and "Not applicable", offered beside the answer.
function markerList(item, L) {
  return [
    item.unknown && L(item.unknownLabel || 'I don’t know'),
    item.applicable && L('Not applicable'),
  ].filter(Boolean)
}
function Mark({ multi, children, className = '' }) {
  return (
    <span className={'qd-option ' + className} data-break="part">
      <span className={multi ? 'qd-box' : 'qd-circle'} aria-hidden="true" />
      <span className="qd-option-text">{children}</span>
    </span>
  )
}

function Choices({ item, context, nested }) {
  const { L } = context
  const multi = item.type === 'multi'
  const list = options(item)
  const names = list.map((o) => L(o.label))
  const longest = Math.max(0, ...names.map((n) => n.length))
  const columns = nested ? 'qd-flow'
    : list.length > 9 && longest <= 24 ? 'qd-cols-3'
      : list.length > 4 && longest <= 38 ? 'qd-cols-2' : ''
  const source = activityList(item, context.listNames)
  const markers = markerList(item, L)
  return (
    <>
      {multi && <p className="qd-instruction">{selectionInstruction(item, context.lang)}</p>}
      <div className={'qd-options ' + columns}>
        {list.map((o, i) => (
          <Mark key={o.id} multi={multi}>
            {names[i]}
            {multi && o.exclusive && <i className="qd-muted"> (only on its own)</i>}
            {o.detail && <span className="qd-detail">{L(o.detailLabel || 'Please specify')}<span className="qd-blank" /></span>}
          </Mark>
        ))}
        {source && <Mark multi={multi} className="qd-option-source">Activities from the Sai Connect list “{source}”</Mark>}
        {markers.map((m) => <Mark key={m} className="qd-option-marker">{m}</Mark>)}
      </div>
    </>
  )
}

// A blank table for grouped fields named "Row · Column".
function MatrixTable({ item, matrix, context }) {
  return (
    <table className="qd-matrix">
      <thead>
        <tr>
          <th />
          {matrix.columns.map((c) => <th key={c} scope="col">{c}</th>)}
        </tr>
      </thead>
      <tbody>
        {matrix.rows.map((r) => (
          <tr key={r} data-break="row">
            <th scope="row">{r}</th>
            {matrix.columns.map((c) => <td key={c} className={matrix.cell(r, c) ? undefined : 'qd-matrix-none'} />)}
          </tr>
        ))}
        {item.totalLabel && (
          <tr data-break="row">
            <th scope="row">{context.L(item.totalLabel)}</th>
            <td colSpan={matrix.columns.length} className="qd-muted">Calculated automatically</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

// Grouped fields: the field and its notes on the left, how it is answered on the right.
// `outer` lists the fields around a group inside another, the nearest first.
function FieldTable({ item, context, outer = [] }) {
  const parts = fields(item)
  return (
    <div className="qd-ftable">
      {parts.map((f) => (
        <div key={f.id} className="qd-frow" data-break="row">
          <div className="qd-fname">
            <p className="qd-flabel">
              {context.L(f.label)}
              {f.required && <span className="qd-required" aria-label="Required">*</span>}
            </p>
            <Tags item={f} context={context} nested />
            <When item={f} context={context} siblings={parts} />
            <Guidance item={f} L={context.L} />
          </div>
          <div className="qd-fanswer">
            <Answer item={f} context={context} own={parts} outer={outer} nested />
          </div>
        </div>
      ))}
    </div>
  )
}

// Without answer choices, a group still names its fields.
function FieldNames({ item, context }) {
  const parts = fields(item)
  return (
    <div className="qd-fieldnames">
      {parts.map((f) => {
        const when = conditionText(f.when, { ...context, siblings: parts })
        return (
          <p key={f.id} data-break="row">
            <span className="qd-flabel">{context.L(f.label)}</span>
            {f.required && <span className="qd-required" aria-label="Required">*</span>}
            {sourceNote(f, context.catalog) && <span className="qd-tag-source qd-inline-tag">From Sai Connect</span>}
            {when && <span className="qd-when-inline"> · shown when {when}</span>}
          </p>
        )
      })}
    </div>
  )
}

function recordNotes(item, context) {
  if (sourceNote(item, context.catalog) === 'rows')
    return ['One record for each entry Sai Connect lists. ' + (listColumns(item, context.catalog).size
      ? 'Fields marked “From Sai Connect” are filled in; the respondent answers the rest.'
      : 'Values Sai Connect gives are filled in; the respondent answers the rest.')]
  const names = listedRecords(item, context.text)
  return [
    names.length ? 'Starts with these records: ' + names.join(', ') + '.' : '',
    item.minRows ? 'At least ' + item.minRows + ' record' + (item.minRows === 1 ? '' : 's') + '.' : '',
    item.allowAddRecords === false ? 'Records cannot be added.' : 'Answered for each record the respondent adds.',
  ].filter(Boolean)
}

function Answer({ item, context, own = [], outer = [], nested = false }) {
  const { L } = context
  if (item.totalOf?.length) {
    // A code such as gents-senior/gents-senior-actual names a field of a group beside it,
    // and ../gents-senior/gents-senior-actual one beside the group around it.
    const inner = (id) => {
      const names = []
      let code = id, up = 0
      while (code.startsWith('../')) {
        code = code.slice(3)
        up++
      }
      let list = up ? outer[up - 1] || [] : own, found = null
      for (const step of code.split('/')) {
        found = list.find((f) => f.id === step)
        if (!found) return null
        names.push(L(found.label) || found.id)
        list = found.fields || []
      }
      return names.join(' · ')
    }
    const names = item.totalOf.map((id) => {
      if (String(id).includes('/')) return inner(id) || id
      const part = own.find((f) => f.id === id) || context.questions.find((q) => q.id === id)
      return part ? (own.includes(part) ? L(part.label) : displayCode(part)) : id
    })
    return <p className="qd-calculated">Calculated automatically: {names.join(' + ')}</p>
  }
  if (sourceNote(item, context.catalog) === 'readOnly')
    return <p className="qd-supplied">Filled in from Sai Connect</p>
  const markers = markerList(item, L)
  const besides = markers.map((m) => <Mark key={m} className="qd-option-marker">{m}</Mark>)
  if (item.type === 'choice' || item.type === 'multi')
    return <div className="qd-answer"><Choices item={item} context={context} nested={nested} /></div>
  if (item.type === 'number' || item.type === 'decimal' || item.type === 'date')
    return (
      <div className="qd-answer">
        <div className="qd-entry">
          {item.type === 'date'
            ? <span className="qd-date"><span>DD</span>/<span>MM</span>/<span className="qd-year">YYYY</span></span>
            : <><span className="qd-numbox" /><span className="qd-muted qd-small">{typeHints[item.type]}</span></>}
          {besides}
        </div>
        <Limits item={item} context={context} own={own} />
      </div>
    )
  if (item.type === 'text')
    return (
      <div className="qd-answer">
        {!nested && <span className="qd-blank qd-blank-line" />}
        <div className="qd-entry"><span className="qd-blank" />{besides}</div>
      </div>
    )
  if (listed(item))
    return (
      <div className="qd-answer qd-records">
        {recordNotes(item, context).map((n, i) => <p key={i} className="qd-note">{n}</p>)}
        <FieldTable item={item} context={context} />
        {(item.summaries || []).length > 0 && (
          <p className="qd-note">Counted: {item.summaries.map((s) => L(s.label)).join(', ')}</p>
        )}
      </div>
    )
  if (item.type === 'group') {
    const matrix = groupMatrix(item, context.text)
    return (
      <div className="qd-answer">
        {matrix ? <MatrixTable item={item} matrix={matrix} context={context} />
          : <FieldTable item={item} context={context} outer={nested && item.allowAddRecords !== true ? [own, ...outer] : []} />}
        {!matrix && item.totalLabel && <p className="qd-calculated">{L(item.totalLabel)} · calculated automatically</p>}
        {besides.length > 0 && <div className="qd-entry">{besides}</div>}
      </div>
    )
  }
  return null
}

function Assessment({ owner, settings, context }) {
  if (!settings) return <p className="qd-assess qd-assess-none" data-break="row"><b>Assessment</b> Not assessed</p>
  const { catalog, text } = context
  let rule = null
  try {
    rule = settings.evaluationEnabled ? ruleSummary(owner, settings, catalog, text) : null
  } catch {
    rule = { method: 'Rule details unavailable', evidence: [], mapping: [], groups: [], notes: [], findings: [] }
  }
  const classification = (catalog.indicatorClasses || []).find((c) => c.code === settings.classification)
  const flags = indicatorFlagNames.filter(([key]) =>
    key === 'overallIncluded' ? settings.overallIncluded ?? settings.pillarIncluded : settings[key])
  const notes = indicatorNoteNames.map(([key, name]) => [name, text(settings[key])]).filter(([, v]) => v)
  const facts = [
    ['Assessed', settings.evaluationEnabled ? 'Yes' : 'No'],
    classification && ['Classification', classification.code + ' · ' + classification.name],
    rule && ['Method', rule.method],
    rule?.primary && ['Primary evidence', rule.primary],
    rule?.evidence.length > 1 && ['Evidence', rule.evidence.join('; ')],
    flags.length > 0 && ['Used for', flags.map(([, name]) => name).join(' · ')],
  ].filter(Boolean)
  return (
    <div className="qd-assess" data-break="row">
      <p className="qd-assess-title">Assessment</p>
      {facts.map(([name, value]) => (
        <p key={name} className="qd-assess-line"><b>{name}:</b> {value}</p>
      ))}
      {rule?.mapping.length > 0 && (
        <table className="qd-mapping">
          <thead><tr><th scope="col">Answer</th><th scope="col">Outcome</th></tr></thead>
          <tbody>{rule.mapping.map((m, i) => <tr key={i}><td>{m.option}</td><td>{m.outcome}</td></tr>)}</tbody>
        </table>
      )}
      {rule?.groups.map((g, i) => (
        <div key={i} className="qd-rule-group">
          <p><b>{g.name}</b>{g.join && ' · ' + g.join}</p>
          {g.rows.map((r, j) => <p key={j} className="qd-rule-row">– {r}</p>)}
        </div>
      ))}
      {rule?.notes.map((n, i) => <p key={i} className="qd-assess-line">{n}</p>)}
      {rule?.findings.length > 0 && (
        <div className="qd-rule-group">
          <p><b>Developmental findings</b></p>
          {rule.findings.map((f, i) => (
            <p key={i} className="qd-rule-row">
              – <i>{f.trigger}:</i> {f.text}
              {f.action && ' · Recommended action: ' + f.action}
              {f.owner && ' · Responsibility: ' + f.owner}
            </p>
          ))}
        </div>
      )}
      {notes.map(([name, value]) => (
        <p key={name} className="qd-assess-line"><b>{name}:</b> {value}</p>
      ))}
    </div>
  )
}

function Question({ q, context, shown }) {
  const { L } = context
  // Short questions are kept on one page when printed; long ones may continue.
  const compact = !listed(q) && q.type !== 'group' && (q.options || []).length <= 12
  return (
    <div className={'qd-question' + (compact ? ' qd-compact' : '')} data-break="block" data-code={displayCode(q)}>
      <div className="qd-code">{displayCode(q)}</div>
      <div className="qd-body">
        <p className="qd-label">
          {L(q.label)}
          {q.required && <span className="qd-required" aria-label="Required">*</span>}
        </p>
        <Tags item={q} context={context} />
        <When item={q} context={context} siblings={[]} />
        <Guidance item={q} L={L} />
        {shown.choices
          ? <Answer item={q} context={context} />
          : (q.type === 'group' || listed(q)) && (
            <>
              {listed(q) && recordNotes(q, context).map((n, i) => <p key={i} className="qd-note">{n}</p>)}
              <FieldNames item={q} context={context} />
            </>
          )}
        {shown.assessment && <Assessment owner={q} settings={q.indicator} context={context} />}
      </div>
    </div>
  )
}

function Indicator({ item, context }) {
  return (
    <div className="qd-question" data-break="block" data-code={displayCode(item)}>
      <div className="qd-code">{displayCode(item)}</div>
      <div className="qd-body">
        <p className="qd-label">{context.L(item.label)}</p>
        <Assessment owner={item} settings={item} context={context} />
      </div>
    </div>
  )
}

export function QuestionnaireDocument({
  doc, lang = 'en', dictionary = {}, includeChoices = true, includeAssessment = false, generatedOn,
}) {
  const catalog = doc.catalog
  const L = (v) => label(v, lang, dictionary)
  const text = (v) => (v == null ? '' : L(v))
  const context = {
    catalog,
    lang,
    L,
    text,
    questions: catalog.questions || [],
    dataPoints: catalog.dataPoints || [],
    listNames: doc.listNames || {},
  }
  const shown = { choices: includeChoices, assessment: includeAssessment }
  const parts = documentSections(catalog)
  const counts = documentCounts(catalog)
  const language = languages.find((l) => l.id === lang)
  const draft = doc.version?.status === 'DRAFT'
  const facts = [
    ['Framework', doc.framework?.name],
    ['Assessed level', levelLabel(doc.framework?.level)],
    ['Version', versionName(doc.version) + (draft ? ' · Revision ' + (doc.version.revision ?? 0) : '')],
    ['Status', statusNames[doc.version?.status] || doc.version?.status],
    doc.version?.publishedOn && ['Published on', formatDate(doc.version.publishedOn)],
    doc.cycle && ['Assessment cycle', doc.cycle.name],
    doc.cycle?.from && ['Reference period', formatDate(doc.cycle.from) + ' to ' + formatDate(doc.cycle.to)],
    doc.category && ['Category', doc.category.name],
    ['Language', language ? language.english + (language.id === 'en' ? '' : ' · ' + language.name) : lang],
    ['Contents', (includeChoices ? 'Questions and answer choices' : 'Questions only') +
      (includeAssessment ? ', with assessment details' : '')],
    ['Generated on', generatedOn],
  ].filter((f) => f && f[1])
  return (
    <div className="qd-document" lang={lang}>
      <div className="qd-cover" data-break="block">
        <div className="qd-brand">
          <img src="/media/SSSSO%20Logo%20Latest%20Small.png" alt="" />
          <div>
            <p className="qd-brand-name">Sri Sathya Sai Seva Organisations, India</p>
            <p className="qd-brand-sub">Organisational Diagnostic Framework</p>
          </div>
        </div>
        <p className="qd-kicker">Questionnaire{doc.view === 'cycle' ? ' · as the cycle shows it' : ''}</p>
        <h1 className="qd-title">{doc.framework?.name}</h1>
        <p className="qd-subtitle">
          {versionName(doc.version)}
          <span className={'qd-status qd-status-' + String(doc.version?.status || '').toLowerCase()}>
            {statusNames[doc.version?.status] || doc.version?.status}
          </span>
        </p>
        {draft && (
          <p className="qd-draft-note">
            This is a working draft. Its questions and answer choices may change before it is published.
          </p>
        )}
        <div className="qd-facts">
          {facts.map(([name, value]) => (
            <div key={name}><p className="qd-fact-name">{name}</p><p className="qd-fact-value">{value}</p></div>
          ))}
        </div>
      </div>

      <div className="qd-overview" data-break="block">
        <h2 className="qd-heading">At a glance</h2>
        <div className="qd-stats">
          {[
            ['Sections and pillars', counts.sections],
            ['Questions', counts.questions],
            ['Required', counts.required],
            ['Shown only in some cases', counts.conditional],
            ['Filled in from Sai Connect', counts.saiConnect],
            includeAssessment && ['Assessed', counts.assessed],
          ].filter(Boolean).map(([name, value]) => (
            <div key={name}><p className="qd-stat-value">{value}</p><p className="qd-stat-name">{name}</p></div>
          ))}
        </div>
        <p className="qd-minor-heading">How to read this document</p>
        <div className="qd-legend">
          {includeChoices && <p><span className="qd-circle" aria-hidden="true" /> Choose one answer</p>}
          {includeChoices && <p><span className="qd-box" aria-hidden="true" /> Choose all that apply, within the stated limit</p>}
          <p><span className="qd-required">*</span> The respondent must answer</p>
          <p><b className="qd-when-key">Shown when</b> The question or field appears only in that case</p>
          <p><b className="qd-tag-source">Sai Connect</b> The portal fills it in from Sai Connect</p>
        </div>
        <p className="qd-minor-heading">Contents</p>
        <div className="qd-contents">
          {parts.map(({ section, questions }) => (
            <p key={section.id}>
              <span>{sectionTitle(section, lang, dictionary)}</span>
              <span className="qd-muted">
                {questions.length} question{questions.length === 1 ? '' : 's'}
                {questions.length > 0 && ' · ' + displayCode(questions[0]) +
                  (questions.length > 1 ? ' to ' + displayCode(questions.at(-1)) : '')}
              </span>
            </p>
          ))}
        </div>
      </div>

      {parts.map(({ section, questions, indicators }) => (
        <div key={section.id} className="qd-section" data-page-start="true">
          <div className="qd-section-title">
            <p className="qd-pillar">{section.kind === 'pillar' && section.pillarNumber ? 'Pillar ' + section.pillarNumber : 'Section'}</p>
            <h2 className="qd-section-name">{L(section.label)}</h2>
            {(L(section.description) || L(section.help)) && (
              <p className="qd-section-note">{L(section.description) || L(section.help)}</p>
            )}
          </div>
          {subsectionGroups(questions, text).map((group, i) => (
            <React.Fragment key={i}>
              {group.name && <p className="qd-subsection">{group.name}</p>}
              {group.questions.map((q) => <Question key={q.id} q={q} context={context} shown={shown} />)}
            </React.Fragment>
          ))}
          {includeAssessment && indicators.length > 0 && (
            <>
              <p className="qd-subsection">Indicators assessed without a question</p>
              {indicators.map((item) => <Indicator key={item.id} item={item} context={context} />)}
            </>
          )}
        </div>
      ))}
      <p className="qd-end" data-break="block">End of questionnaire</p>
    </div>
  )
}
