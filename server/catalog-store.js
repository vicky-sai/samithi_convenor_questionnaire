// Version zero is the editable draft. Published editions are immutable.
const scope = 'framework_id=$1 AND version=$2'
export function catalogMetadata({
  sections,
  questions,
  indicators,
  indicatorClasses,
  ...rest
}) {
  return { ...rest, rowSchema: 1 }
}
export async function clearDraft(query, id) {
  for (const table of ['sdf_indicators', 'sdf_questions', 'sdf_sections'])
    await query(
      'DELETE FROM ' + table + ' WHERE framework_id=$1 AND version=0',
      [id],
    )
}
async function insertRows(q, table, cols, rows) {
  for (let i = 0; i < rows.length; i += 40) {
    const batch = rows.slice(i, i + 40)
    const parameters = batch
      .map(
        (_, r) =>
          '(' +
          cols.map((_, c) => '$' + (1 + r * cols.length + c)).join(',') +
          ')',
      )
      .join(',')
    await q(
      'INSERT INTO ' + table + ' (' + cols.join(',') + ') VALUES ' + parameters,
      batch.flat(),
    )
  }
}
const itemCols = [
  'framework_id',
  'version',
  'id',
  'position_index',
  'is_active',
  'is_applicable',
  'labels',
  'details',
]
export async function writeCatalog(q, framework, version, catalog) {
  if (version === 0) await clearDraft(q, framework)
  let pillar = 0
  await insertRows(
    q,
    'sdf_sections',
    [...itemCols, 'kind', 'pillar_number'],
    catalog.sections.map((s, index) => {
      const {
        id,
        active = true,
        categoryEnabled = true,
        label,
        kind,
        pillarNumber,
        ...other
      } = s
      return [
        framework,
        version,
        id,
        index,
        active,
        categoryEnabled,
        JSON.stringify(label),
        JSON.stringify(other),
        kind,
        kind === 'pillar' ? ++pillar : null,
      ]
    }),
  )
  await insertRows(
    q,
    'sdf_questions',
    [...itemCols, 'section_id', 'response_type'],
    catalog.questions.map((q, index) => {
      const {
        id,
        active = true,
        categoryEnabled = true,
        label,
        section,
        type,
        ...other
      } = q
      return [
        framework,
        version,
        id,
        index,
        active,
        categoryEnabled,
        JSON.stringify(label),
        JSON.stringify(other),
        section,
        type,
      ]
    }),
  )
  const links = []
  await insertRows(
    q,
    'sdf_indicators',
    [
      'framework_id',
      'version',
      'id',
      'position_index',
      'section_id',
      'labels',
      'description',
      'classification',
      'critical',
      'is_active',
      'applicability',
      'data_points',
      'formula',
      'outcome_rules',
      'evaluation_enabled',
      'inclusion_enabled',
      'findings',
      'responsibility',
      'details',
    ],
    catalog.indicators.map((item, index) => {
      const {
        id,
        section,
        label,
        description = {},
        classification,
        critical = false,
        active = true,
        applicability = '',
        dataPoints = [],
        formula = '',
        outcomeRules = '',
        evaluationEnabled = false,
        inclusionEnabled = false,
        findings = '',
        responsibility = '',
        requiredFrequency = '',
        pillarIncluded = false,
        overallIncluded = pillarIncluded,
        findingsIncluded = false,
        questions = [],
        inputLinks = {},
        ...other
      } = item
      questions.forEach((question, n) => {
        const link = inputLinks[question] || {}
        links.push([
          framework,
          version,
          id,
          question,
          n,
          link.active !== false,
          link.source || 'confirmed',
          link.field || null,
        ])
      })
      return [
        framework,
        version,
        id,
        index,
        section,
        JSON.stringify(label),
        JSON.stringify(description),
        classification,
        critical,
        active,
        applicability,
        JSON.stringify(dataPoints),
        formula,
        outcomeRules,
        evaluationEnabled,
        inclusionEnabled,
        findings,
        responsibility,
        JSON.stringify({
          ...other,
          requiredFrequency,
          pillarIncluded,
          overallIncluded,
          findingsIncluded,
        }),
      ]
    }),
  )
  await insertRows(
    q,
    'sdf_indicator_questions',
    [
      'framework_id',
      'version',
      'indicator_id',
      'question_id',
      'position_index',
      'is_active',
      'source_selection',
      'field_id',
    ],
    links,
  )
}
// One statement provides a consistent snapshot of sections, questions and links,
// including while a different administrator is saving a new draft.
export async function readCatalog(q, id, version, meta) {
  if (!meta) return null
  const sets = [
    'sdf_sections',
    'sdf_questions',
    'sdf_indicators',
    'sdf_indicator_questions',
  ]
  const sql =
    'SELECT ' +
    sets
      .map(
        (table, i) =>
          '(SELECT json_agg(t ORDER BY position_index) FROM ' +
          table +
          ' t WHERE ' +
          scope +
          ') AS set' +
          i,
      )
      .join(',') +
    ',(SELECT json_agg(c ORDER BY position_index) FROM sdf_indicator_classes c) AS classes'
  const {
    rows: [r],
  } = await q(sql, [id, version])
  const common = (s) => ({
    ...s.details,
    id: s.id,
    label: s.labels,
    active: s.is_active,
    categoryEnabled: s.is_applicable,
  })
  const sections = (r.set0 || []).map((s) => ({
    ...common(s),
    kind: s.kind,
    pillarNumber: s.pillar_number,
  }))
  const questions = (r.set1 || []).map((s) => ({
    ...common(s),
    section: s.section_id,
    type: s.response_type,
  }))
  const indicators = (r.set2 || []).map((i) => {
    const links = (r.set3 || []).filter((l) => l.indicator_id === i.id)
    return {
      ...i.details,
      id: i.id,
      label: i.labels,
      description: i.description,
      section: i.section_id,
      classification: i.classification,
      critical: i.critical,
      active: i.is_active,
      applicability: i.applicability,
      dataPoints: i.data_points,
      formula: i.formula,
      outcomeRules: i.outcome_rules,
      evaluationEnabled: i.evaluation_enabled,
      inclusionEnabled: i.inclusion_enabled,
      findings: i.findings,
      responsibility: i.responsibility,
      questions: links.map((l) => l.question_id),
      inputLinks: Object.fromEntries(
        links.map((l) => [
          l.question_id,
          {
            active: l.is_active,
            source: l.source_selection,
            field: l.field_id || '',
          },
        ]),
      ),
    }
  })
  const { rowSchema, ...catalog } = meta
  return {
    ...catalog,
    sections,
    questions,
    indicators,
    indicatorClasses: r.classes,
  }
}
