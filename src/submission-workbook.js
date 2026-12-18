import { strToU8, zipSync } from 'fflate'
import {
  fields,
  label,
  matches,
  present,
  sectionTitle,
  selected,
} from './framework.js'
import { displayCode } from './data/definition-codes.js'

function answerRows(q, value, source, path = '') {
  if (value?.unknown) return [[path, label(q.unknownLabel) || 'I don’t know']]
  if (value?.notApplicable) return [[path, 'Not applicable']]
  if (!present(value)) return [[path, 'Not answered']]
  if (['group', 'records'].includes(q.type)) {
    const rows = Array.isArray(value) ? value : [value]
    const parts = rows.flatMap((row, i) =>
      fields(q)
        .filter((f) => matches(f.when, row, source))
        .flatMap((f) =>
          answerRows(
            f,
            row?.[f.id],
            source,
            [path, Array.isArray(value) && 'Record ' + (i + 1), label(f.label)]
              .filter(Boolean)
              .join(' / '),
          ),
        ),
    )
    return parts.length ? parts : [[path, 'No records']]
  }
  if (['choice', 'multi'].includes(q.type)) {
    const choices = [selected(value)]
      .flat()
      .map((id) => label(q.options?.find((o) => o.id === id)?.label) || id)
    return [
      [
        path,
        [choices.join(', '), value?.detail].filter(Boolean).join(' · ') ||
          'Not answered',
      ],
    ]
  }
  return [[path, String(value)]]
}

const identity = [
  'Assessment cycle',
  'State',
  'District',
  'Unit',
  'Category',
  'Revision',
  'Submitted on',
]
export function submissionSheets() {
  return [
    {
      name: 'Question responses',
      rows: [
        [
          ...identity,
          'Section',
          'Question code',
          'Question',
          'Field',
          'Response',
          'Question outcome',
          'Explanation',
        ],
      ],
    },
    {
      name: 'Pillar gradation',
      rows: [[...identity, 'Pillar', 'Grade', 'Explanation']],
    },
    {
      name: 'Overall gradation',
      rows: [[...identity, 'Overall outcome', 'Explanation']],
    },
  ]
}

export function appendSubmission(
  sheets,
  { header: h, record, catalog, outcomes = [], findings = [], canEvaluate, canGrade = canEvaluate },
) {
  const common = [
    h.cycleName,
    h.stateName,
    h.districtName,
    h.unitName,
    h.category,
    h.revisionNo,
    h.submittedAt,
  ]
  // Pillar and overall grades have their own access, which follows outcomes unless set.
  const restricted = (allowed) => (allowed === false ? 'Outcome access restricted' : 'No recorded outcome')
  const unavailable = restricted(canEvaluate),
    ungraded = restricted(canGrade)
  const forStage = (stage) =>
    outcomes.filter((r) => r.stage.toUpperCase() === stage)
  // Pillar and overall grades not yet finalised are marked as drafts.
  const graded = (r) => (r?.outcome ? r.outcome + (r.draft ? ' (draft)' : '') : ungraded)
  const explain = (result, allowed = canEvaluate) =>
    [
      result?.reason,
      ...findings
        .filter((f) => result && f.target === result.target)
        .map((f) => f.text),
    ]
      .filter(Boolean)
      .join('\n') ||
    (result
      ? 'No explanation recorded'
      : allowed === false
        ? ''
        : 'No assessment outcome recorded for this revision')
  const questions = forStage('QUESTION')
  for (const q of catalog.questions) {
    const result =
      questions.find((r) => r.target === q.id) ||
      forStage('INDICATOR').find((r) => r.target === q.id)
    const response = !matches(q.when, record.answers, record.source)
      ? [['', 'Question was not shown']]
      : record.skipped?.includes(q.id)
        ? [['', 'Skipped']]
        : answerRows(q, record.answers[q.id], record.source)
    for (const [field, answer] of response)
      sheets[0].rows.push([
        ...common,
        sectionTitle(catalog.sections.find((s) => s.id === q.section)),
        displayCode(q),
        label(q.label),
        field,
        answer,
        result?.outcome || unavailable,
        explain(result),
      ])
  }
  const pillars = forStage('PILLAR')
  // Every pillar, and a unit profile section where it was graded, in the form's order.
  const pillarIds = new Set([
    ...catalog.sections.filter((s) => s.kind === 'pillar' || pillars.some((r) => r.target === s.id)).map((s) => s.id),
    ...pillars.map((r) => r.target),
  ])
  for (const id of pillarIds) {
    const r = pillars.find((p) => p.target === id)
    sheets[1].rows.push([
      ...common,
      sectionTitle(catalog.sections.find((s) => s.id === id)) || id,
      graded(r),
      explain(r, canGrade),
    ])
  }
  const overall = forStage('OVERALL')
  for (const r of overall.length ? overall : [null])
    sheets[2].rows.push([...common, graded(r), explain(r, canGrade)])
}

const escape = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
// Split unusually long findings across rows; Excel cells hold 32,767 UTF-16 code units.
function fitCells(rows) {
  return rows.flatMap((row) => {
    if (!row.some(cell => typeof cell === 'string' && cell.length > 32767)) return [row]
    const chunks = row.map((cell) => {
      if (typeof cell !== 'string' || cell.length <= 32767) return [cell]
      const parts = []
      while (cell.length > 32767) {
        const end = /[\uD800-\uDBFF]/.test(cell[32766]) ? 32766 : 32767
        parts.push(cell.slice(0, end))
        cell = cell.slice(end)
      }
      return [...parts, cell]
    })
    return Array.from(
      { length: Math.max(...chunks.map((c) => c.length)) },
      (_, i) => chunks.map((c) => (c.length === 1 ? c[0] : c[i] || '')),
    )
  })
}
export function workbookBytes(sheets) {
  const files = {}
  const put = (path, xml) => {
    files[path] = strToU8('<?xml version="1.0" encoding="UTF-8"?>' + xml)
  }
  const parts = []
  for (const sheet of sheets) {
    const records = fitCells(sheet.rows)
    // Large cycle downloads can exceed the Excel row limit of a single worksheet.
    for (
      let offset = 1;
      offset === 1 || offset < records.length;
      offset += 1048575
    ) {
      const rows = [records[0], ...records.slice(offset, offset + 1048575)]
      const name =
        sheet.name + (offset > 1 ? ' ' + (1 + (offset - 1) / 1048575) : '')
      const n = parts.push(name)
      put(
        'xl/worksheets/sheet' + n + '.xml',
        '<worksheet xmlns="' +
          main +
          '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
          rows[0]
            .map(
              (title, i) =>
                '<col min="' +
                (i + 1) +
                '" max="' +
                (i + 1) +
                '" width="' +
                (['Question', 'Response', 'Explanation'].includes(title)
                  ? 62
                  : 23) +
                '" customWidth="1"/>',
            )
            .join('') +
          '</cols><sheetData>' +
          rows
            .map(
              (row, i) =>
                '<row r="' +
                (i + 1) +
                '">' +
                row
                  .map(
                    (v) =>
                      '<c t="inlineStr"><is><t xml:space="preserve">' +
                      escape(v) +
                      '</t></is></c>',
                  )
                  .join('') +
                '</row>',
            )
            .join('') +
          '</sheetData></worksheet>',
      )
    }
  }
  put(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      parts
        .map(
          (_, i) =>
            '<Override PartName="/xl/worksheets/sheet' +
            (i + 1) +
            '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
        )
        .join('') +
      '</Types>',
  )
  put(
    '_rels/.rels',
    '<Relationships xmlns="' +
      pkg +
      '"><Relationship Id="r1" Type="' +
      rel +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  )
  put(
    'xl/workbook.xml',
    '<workbook xmlns="' +
      main +
      '" xmlns:r="' +
      rel +
      '"><sheets>' +
      parts
        .map(
          (name, i) =>
            '<sheet name="' +
            escape(name) +
            '" sheetId="' +
            (i + 1) +
            '" r:id="r' +
            (i + 1) +
            '"/>',
        )
        .join('') +
      '</sheets></workbook>',
  )
  put(
    'xl/_rels/workbook.xml.rels',
    '<Relationships xmlns="' +
      pkg +
      '">' +
      parts
        .map(
          (_, i) =>
            '<Relationship Id="r' +
            (i + 1) +
            '" Type="' +
            rel +
            '/worksheet" Target="worksheets/sheet' +
            (i + 1) +
            '.xml"/>',
        )
        .join('') +
      '</Relationships>',
  )
  return zipSync(files)
}
export function downloadWorkbook(sheets, name) {
  const url = URL.createObjectURL(
    new Blob([workbookBytes(sheets)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
  const link = Object.assign(document.createElement('a'), {
    href: url,
    download: name.replace(/[^\p{L}\p{N} ._-]/gu, '-') + '.xlsx',
  })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
