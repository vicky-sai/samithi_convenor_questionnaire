// A framework version's questionnaire laid out as an A4 report, with no responses:
// every section, question, field and answer choice a respondent sees, and optionally
// how each indicator is assessed. Built for printing and for a downloaded PDF.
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

function Tags({ item, catalog, inList, L }) {
  const note = inList ? (inList.has(item.id) ? 'readOnly' : '') : sourceNote(item, catalog)
  return (
    <>
      {note && <span className="qd-tag qd-tag-source">{inList ? 'From Sai Connect' : sourceNotes[note]}</span>}
      {item.type === 'multi' && <span className="qd-tag">Multiple answers</span>}
      {!item.required && !note && <span className="qd-tag qd-tag-quiet">{L('Optional')}</span>}
    </>
  )
}

function Guidance({ item, L }) {
  const help = L(item.help), instructions = L(item.instructions)
  return (
    <>
      {help && <p className="qd-help">{help}</p>}
      {instructions && <p className="qd-help qd-instructions">{instructions}</p>}
    </>
  )
}

function When({ item, context, siblings }) {
  const text = conditionText(item.when, { ...context, siblings })
  return text ? <p className="qd-when"><span>Shown when</span> {text}</p> : null
}

function Limits({ item, context, own }) {
  const notes = limitNotes(item, { own, questions: context.questions, text: context.text })
  if (!notes.length) return null
  return (
    <p className="qd-limits">
      {notes.map(([name, value], i) => (
        <span key={i}>{context.L(name)} <strong>{value}</strong></span>
      ))}
    </p>
  )
}

function Choices({ item, context }) {
  const { L } = context
  const multi = item.type === 'multi'
  const list = options(item)
  const list2 = activityList(item, context.listNames)
  const wide = list.length > 6 && list.every((o) => L(o.label).length <= 38)
  return (
    <>
      {multi && <p className="qd-instruction">{selectionInstruction(item, context.lang)}</p>}
      <ul className={'qd-options' + (wide ? ' qd-options-two' : '')}>
        {list.map((o) => (
          <li key={o.id} data-break="row">
            <span className={multi ? 'qd-box' : 'qd-circle'} aria-hidden="true" />
            <span className="qd-option-text">
              {L(o.label)}
              {multi && o.exclusive && <em className="qd-option-note"> (chosen on its own)</em>}
              {o.detail && (
                <span className="qd-detail">{L(o.detailLabel || 'Please specify')}<span className="qd-line" /></span>
              )}
            </span>
          </li>
        ))}
        {list2 && (
          <li className="qd-option-list" data-break="row">
            <span className={multi ? 'qd-box' : 'qd-circle'} aria-hidden="true" />
            <span className="qd-option-text">
              Activities from the Sai Connect list <strong>“{list2}”</strong>
            </span>
          </li>
        )}
      </ul>
    </>
  )
}

function Markers({ item, L }) {
  if (!item.unknown && !item.applicable) return null
  return (
    <ul className="qd-options qd-markers">
      {item.unknown && (
        <li data-break="row"><span className="qd-circle" aria-hidden="true" />{L(item.unknownLabel || 'I don’t know')}</li>
      )}
      {item.applicable && (
        <li data-break="row"><span className="qd-circle" aria-hidden="true" />{L('Not applicable')}</li>
      )}
    </ul>
  )
}

// A blank table for grouped fields named "Row · Column".
function MatrixTable({ item, matrix, context }) {
  return (
    <table className="qd-matrix">
      <thead>
        <tr>
          <td />
          {matrix.columns.map((c) => <th key={c} scope="col">{c}</th>)}
        </tr>
      </thead>
      <tbody>
        {matrix.rows.map((r) => (
          <tr key={r} data-break="row">
            <th scope="row">{r}</th>
            {matrix.columns.map((c) => {
              const f = matrix.cell(r, c)
              return <td key={c} className={f ? undefined : 'qd-matrix-none'} />
            })}
          </tr>
        ))}
      </tbody>
      {item.totalLabel && (
        <tfoot>
          <tr><th scope="row">{context.L(item.totalLabel)}</th><td colSpan={matrix.columns.length}>Calculated automatically</td></tr>
        </tfoot>
      )}
    </table>
  )
}

function FieldList({ item, context, inList }) {
  const parts = fields(item)
  return (
    <ol className="qd-fields">
      {parts.map((f) => (
        <li key={f.id} className="qd-field" data-break="row">
          <div className="qd-field-head">
            <span className="qd-field-label">
              {context.L(f.label)}
              {f.required && <span className="qd-required" aria-label="Required">*</span>}
            </span>
            <Tags item={f} catalog={context.catalog} inList={inList} L={context.L} />
          </div>
          <When item={f} context={context} siblings={parts} />
          <Guidance item={f} L={context.L} />
          <Answer item={f} context={context} own={parts} nested />
        </li>
      ))}
    </ol>
  )
}

function Records({ item, context }) {
  const { L } = context
  const fromSaiConnect = sourceNote(item, context.catalog) === 'rows'
  const columns = fromSaiConnect ? listColumns(item, context.catalog) : null
  const listed = listedRecords(item, context.text)
  const notes = []
  if (fromSaiConnect)
    notes.push('One record for each entry Sai Connect lists. ' + (columns.size
      ? 'Fields marked “From Sai Connect” are filled in; the respondent answers the rest.'
      : 'Values Sai Connect gives are filled in; the respondent answers the rest.'))
  else {
    if (listed.length) notes.push('Starts with these records: ' + listed.join(', ') + '.')
    if (item.minRows) notes.push('At least ' + item.minRows + ' record' + (item.minRows === 1 ? '' : 's') + '.')
    notes.push(item.allowAddRecords === false ? 'Records cannot be added.' : 'Add a record for each entry.')
  }
  return (
    <div className="qd-records">
      <p className="qd-records-title">{L('Record')} · fields to complete</p>
      {notes.map((n, i) => <p key={i} className="qd-records-note">{n}</p>)}
      <FieldList item={item} context={context} inList={columns} />
      {(item.summaries || []).length > 0 && (
        <p className="qd-records-note">Counted: {item.summaries.map((s) => L(s.label)).join(', ')}</p>
      )}
    </div>
  )
}

function Answer({ item, context, own = [], nested = false }) {
  const { L } = context
  if (item.totalOf?.length) {
    const names = item.totalOf.map((id) => {
      const part = own.find((f) => f.id === id) || context.questions.find((q) => q.id === id)
      return part ? (own.includes(part) ? L(part.label) : displayCode(part)) : id
    })
    return <p className="qd-calculated">Calculated automatically: {names.join(' + ')}</p>
  }
  const supplied = !nested && sourceNote(item, context.catalog) === 'readOnly'
  let body = null
  if (item.type === 'choice' || item.type === 'multi') body = <Choices item={item} context={context} />
  else if (item.type === 'number' || item.type === 'decimal')
    body = <div className="qd-entry qd-entry-number"><span className="qd-entry-box" /><small>{typeHints[item.type]}</small></div>
  else if (item.type === 'date')
    body = <div className="qd-entry qd-entry-date"><span>DD</span>/<span>MM</span>/<span className="qd-year">YYYY</span></div>
  else if (item.type === 'text')
    body = supplied ? null : <div className="qd-lines"><span /><span />{!nested && <span />}</div>
  else if (item.type === 'records' || (item.type === 'group' && item.allowAddRecords === true))
    body = <Records item={item} context={context} />
  else if (item.type === 'group') {
    const matrix = groupMatrix(item, context.text)
    body = matrix
      ? <MatrixTable item={item} matrix={matrix} context={context} />
      : (
        <>
          <FieldList item={item} context={context} />
          {item.totalLabel && <p className="qd-calculated">{L(item.totalLabel)} · calculated automatically</p>}
        </>
      )
  }
  return (
    <div className={'qd-answer' + (supplied ? ' qd-supplied' : '')}>
      {supplied && item.type === 'text' && <div className="qd-supplied-box">Shown from Sai Connect</div>}
      {body}
      <Markers item={item} L={L} />
      <Limits item={item} context={context} own={own} />
    </div>
  )
}

function Assessment({ owner, settings, context }) {
  if (!settings) return (
    <aside className="qd-assess qd-assess-none" data-break="row"><span>Assessment</span> Not assessed</aside>
  )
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
  return (
    <aside className="qd-assess" data-break="row">
      <p className="qd-assess-title">Assessment</p>
      <dl className="qd-assess-facts">
        <div><dt>Assessed</dt><dd>{settings.evaluationEnabled ? 'Yes' : 'No'}</dd></div>
        {classification && <div><dt>Classification</dt><dd>{classification.code} · {classification.name}</dd></div>}
        {rule && <div><dt>Method</dt><dd>{rule.method}</dd></div>}
        {rule?.primary && <div><dt>Primary evidence</dt><dd>{rule.primary}</dd></div>}
      </dl>
      {flags.length > 0 && (
        <p className="qd-flags">{flags.map(([key, name]) => <span key={key} className={key === 'critical' ? 'qd-critical' : ''}>{name}</span>)}</p>
      )}
      {rule?.evidence.length > 1 && <p className="qd-assess-line"><strong>Evidence:</strong> {rule.evidence.join('; ')}</p>}
      {rule?.mapping.length > 0 && (
        <table className="qd-mapping">
          <thead><tr><th scope="col">Answer</th><th scope="col">Outcome</th></tr></thead>
          <tbody>
            {rule.mapping.map((m, i) => <tr key={i}><td>{m.option}</td><td>{m.outcome}</td></tr>)}
          </tbody>
        </table>
      )}
      {rule?.groups.map((g, i) => (
        <div key={i} className="qd-rule-group">
          <p><strong>{g.name}</strong>{g.join && <span> · {g.join}</span>}</p>
          <ul>{g.rows.map((r, j) => <li key={j}>{r}</li>)}</ul>
        </div>
      ))}
      {rule?.notes.map((n, i) => <p key={i} className="qd-assess-line">{n}</p>)}
      {rule?.findings.length > 0 && (
        <div className="qd-rule-group">
          <p><strong>Developmental findings</strong></p>
          <ul>
            {rule.findings.map((f, i) => (
              <li key={i}>
                <em>{f.trigger}:</em> {f.text}
                {f.action && <> · Recommended action: {f.action}</>}
                {f.owner && <> · Responsibility: {f.owner}</>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {notes.map(([name, value]) => (
        <p key={name} className="qd-assess-line"><strong>{name}:</strong> {value}</p>
      ))}
    </aside>
  )
}

function Question({ q, context, includeAssessment }) {
  const { L } = context
  return (
    <article className="qd-question" data-break="block">
      <header className="qd-question-head">
        <span className="qd-code">{displayCode(q)}</span>
        <div>
          <h4 className="qd-label">
            {L(q.label)}
            {q.required && <span className="qd-required" aria-label="Required">*</span>}
          </h4>
          <p className="qd-tags"><Tags item={q} catalog={context.catalog} L={L} /></p>
        </div>
      </header>
      <div className="qd-question-body">
        <When item={q} context={context} siblings={[]} />
        <Guidance item={q} L={L} />
        <Answer item={q} context={context} />
        {includeAssessment && <Assessment owner={q} settings={q.indicator} context={context} />}
      </div>
    </article>
  )
}

function Indicator({ item, context }) {
  return (
    <article className="qd-question qd-indicator" data-break="block">
      <header className="qd-question-head">
        <span className="qd-code">{displayCode(item)}</span>
        <div><h4 className="qd-label">{context.L(item.label)}</h4></div>
      </header>
      <div className="qd-question-body">
        <Assessment owner={item} settings={item} context={context} />
      </div>
    </article>
  )
}

export function QuestionnaireDocument({ doc, lang = 'en', dictionary = {}, includeAssessment = false, generatedOn }) {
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
    ['Assessment details', includeAssessment ? 'Included' : 'Not included'],
    ['Generated on', generatedOn],
  ].filter((f) => f && f[1])
  return (
    <div className="qd-document" lang={lang}>
      <header className="qd-cover" data-break="block">
        <div className="qd-brand">
          <img src="/media/SSSSO%20Logo%20Latest%20Small.png" alt="" />
          <div>
            <strong>Sri Sathya Sai Seva Organisations, India</strong>
            <span>Organisational Diagnostic Framework</span>
          </div>
        </div>
        <p className="qd-kicker">Questionnaire{doc.view === 'cycle' ? ' · as the cycle shows it' : ''}</p>
        <h1>{doc.framework?.name}</h1>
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
        <dl className="qd-facts">
          {facts.map(([name, value]) => (
            <div key={name}><dt>{name}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      </header>

      <section className="qd-overview" data-break="block">
        <h2>At a glance</h2>
        <dl className="qd-stats">
          <div><dt>Sections and pillars</dt><dd>{counts.sections}</dd></div>
          <div><dt>Questions</dt><dd>{counts.questions}</dd></div>
          <div><dt>Required</dt><dd>{counts.required}</dd></div>
          <div><dt>Shown only in some cases</dt><dd>{counts.conditional}</dd></div>
          <div><dt>Filled from Sai Connect</dt><dd>{counts.saiConnect}</dd></div>
          {includeAssessment && <div><dt>Assessed</dt><dd>{counts.assessed}</dd></div>}
        </dl>
        <h3>How to read this document</h3>
        <ul className="qd-legend">
          <li><span className="qd-circle" aria-hidden="true" /> Choose one answer</li>
          <li><span className="qd-box" aria-hidden="true" /> Choose all that apply, within the stated limit</li>
          <li><span className="qd-required">*</span> The respondent must answer</li>
          <li><span className="qd-when-key">Shown when</span> The question or field appears only in that case</li>
          <li><span className="qd-tag qd-tag-source">Sai Connect</span> The portal fills it in from Sai Connect</li>
        </ul>
        <h3>Contents</h3>
        <ol className="qd-contents">
          {parts.map(({ section, questions }) => (
            <li key={section.id}>
              <span>{sectionTitle(section, lang, dictionary)}</span>
              <span className="qd-contents-count">
                {questions.length} question{questions.length === 1 ? '' : 's'}
                {questions.length > 0 && ' · ' + displayCode(questions[0]) +
                  (questions.length > 1 ? ' to ' + displayCode(questions.at(-1)) : '')}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {parts.map(({ section, questions, indicators }) => (
        <section key={section.id} className="qd-section" data-page-start="true">
          <h2 className="qd-section-title">
            {section.kind === 'pillar' && section.pillarNumber
              ? <span className="qd-pillar">Pillar {section.pillarNumber}</span>
              : <span className="qd-pillar">Section</span>}
            {L(section.label)}
          </h2>
          {(L(section.description) || L(section.help)) && (
            <p className="qd-section-note">{L(section.description) || L(section.help)}</p>
          )}
          {subsectionGroups(questions, text).map((group, i) => (
            <React.Fragment key={i}>
              {group.name && <h3 className="qd-subsection">{group.name}</h3>}
              {group.questions.map((q) => (
                <Question key={q.id} q={q} context={context} includeAssessment={includeAssessment} />
              ))}
            </React.Fragment>
          ))}
          {includeAssessment && indicators.length > 0 && (
            <>
              <h3 className="qd-subsection">Indicators assessed without a question</h3>
              {indicators.map((item) => <Indicator key={item.id} item={item} context={context} />)}
            </>
          )}
        </section>
      ))}
      <p className="qd-end" data-break="block">End of questionnaire</p>
    </div>
  )
}
