import {readQuestionRules, writeQuestionRule} from './question-assessment-store.js'
import { createHash } from 'node:crypto'
import { json } from './database.js'

// Imported field and option identities include their parent path.
function masterCode(code) {
  return code.length <= 120
    ? code
    : code.slice(0, 85) +
        '~' +
        createHash('sha256').update(code).digest('hex').slice(0, 32)
}

// The stored code of a field or option, from its question and the steps below it,
// built as catalogRows builds it.
export function entityCode(questionId, steps) {
  return steps.reduce(
    (code, [prop, id]) => masterCode(code + '/' + prop + '/' + id),
    masterCode(questionId),
  )
}

// The removed choices and fields (from removedChoices and removedFields) that a non-draft
// version of the framework contains. Submitted answers and cycles may refer to those.
// Item codes are shared between frameworks: a draft copied from another level's framework
// has that framework's codes, which its own versions do not publish.
export async function publishedChoices(q, removed, framework) {
  if (!removed.length) return new Set()
  const codes = removed.map((r) => entityCode(r.owner.id, r.steps))
  const types = [...new Set(removed.map((r) => (r.steps.at(-1)[0] === 'field' ? 'FIELD' : 'OPTION')))]
  const rows = await q(
    `SELECT DISTINCT m.code FROM master_entity m
    JOIN version_definition d ON d.entity_id=m.id
    JOIN framework_version v ON v.id=d.version_id
    JOIN framework f ON f.id=v.framework_id
    WHERE m.entity_type IN (${types.map(() => '?').join(',')}) AND v.status<>'DRAFT' AND f.code=?
      AND m.code IN (${codes.map(() => '?').join(',')})`,
    [...types, framework, ...codes],
  )
  const found = new Set(rows.map((row) => row.code))
  return new Set(removed.filter((r, i) => found.has(codes[i])).map((r) => r.path))
}

export async function insertRows(q, table, columns, rows, suffix = '') {
  for (let i = 0; i < rows.length; i += 150) {
    const batch = rows.slice(i, i + 150)
    const values = '(' + columns.map(() => '?').join(',') + ')'
    await q(
      'INSERT INTO ' +
        table +
        ' (' +
        columns.join(',') +
        ') VALUES ' +
        batch.map(() => values).join(',') +
        suffix,
      batch.flat(),
    )
  }
}

export async function languagePacks(q, locale, release) {
  const rows = await q(
    `SELECT en.content AS english, t.locale_code, t.content
    FROM translation_entry en JOIN translation_entry t
      ON t.key_id=en.key_id AND t.release_id=en.release_id
    WHERE en.locale_code='en' AND t.locale_code<>'en' AND t.release_id=` +
      (release
        ? '?'
        : "(SELECT MAX(id) FROM translation_release WHERE status='PUBLISHED')") +
      (locale ? ' AND t.locale_code=?' : '') +
      ' ORDER BY t.key_id',
    [...(release ? [release] : []), ...(locale ? [locale] : [])],
  )
  const packs = Object.create(null)
  for (const r of rows)
    (packs[r.locale_code] ??= Object.create(null))[r.english] = r.content
  return packs
}

// Release rows are immutable. Keep only English and per-key overrides in the
// catalogue sent to the browser. The language endpoint supplies shared wording.
const releases = new Map()
async function releaseLabels(q, id) {
  if (releases.has(id)) return releases.get(id)
  const rows = await q(
    `SELECT k.code, t.locale_code, t.content FROM translation_entry t
    JOIN translation_key k ON k.id=t.key_id WHERE t.release_id=? ORDER BY t.key_id`,
    [id],
  )
  const labels = new Map(),
    shared = new Map()
  for (const r of rows) {
    if (!labels.has(r.code)) labels.set(r.code, {})
    labels.get(r.code)[r.locale_code] = r.content
  }
  for (const label of labels.values())
    shared.set(label.en, { ...shared.get(label.en), ...label })
  for (const label of labels.values())
    for (const key of Object.keys(label))
      if (key !== 'en' && shared.get(label.en)[key] === label[key])
        delete label[key]
  releases.set(id, labels)
  return labels
}
function localize(value, labels) {
  if (Array.isArray(value)) return value.map((v) => localize(v, labels))
  if (!value || typeof value !== 'object') return value
  if (value.translationKey) {
    const label = labels.get(value.translationKey)
    if (!label) throw Error('Missing catalogue translation key')
    return { ...label }
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, localize(v, labels)]),
  )
}

// A version's definitions are about 2 MB and every convenor request reads them. Each
// server instance keeps the rows of the versions it read last and asks the database only
// for a checksum of them, a few bytes. Any change to a version's definitions, however it
// is made, changes the checksum, and the rows are read again. The rows are only read:
// each catalogue is built afresh from them, so callers may change their copy freely.
const definitionCache = new Map()
const definitionCacheSize = 8
async function definitionStamp(q, versionId) {
  const [mark] = await q(
    `SELECT COUNT(*) AS n,COALESCE(SUM(t.c),0) AS total,COALESCE(BIT_XOR(t.c),0) AS mixed FROM (
      SELECT CRC32(CONCAT_WS('|',d.entity_id,COALESCE(d.parent_entity_id,'-'),d.active,d.applicable,
        d.display_order,m.entity_type,m.code,d.definition)) AS c
      FROM version_definition d JOIN master_entity m ON m.id=d.entity_id WHERE d.version_id=?) t`,
    [versionId],
  )
  return mark ? [mark.n, mark.total, mark.mixed].join(':') : null
}
async function definitionRows(q, versionId) {
  const stamp = await definitionStamp(q, versionId)
  const kept = definitionCache.get(versionId)
  if (stamp && kept?.stamp === stamp) {
    definitionCache.delete(versionId)
    definitionCache.set(versionId, kept)
    return kept.rows
  }
  const rows = (await q(
    `SELECT d.*, m.entity_type,m.code FROM version_definition d
    JOIN master_entity m ON m.id=d.entity_id WHERE version_id=? ORDER BY display_order,entity_id`,
    [versionId],
  )).map((r) => ({
    ...r,
    // Kept as text, so each catalogue parses its own copy.
    definition: typeof r.definition === 'string' ? r.definition : JSON.stringify(r.definition),
  }))
  // Kept only when nothing changed while they were read.
  if (stamp && (await definitionStamp(q, versionId)) === stamp) {
    definitionCache.delete(versionId)
    definitionCache.set(versionId, { stamp, rows })
    while (definitionCache.size > definitionCacheSize)
      definitionCache.delete(definitionCache.keys().next().value)
  }
  return rows
}

export async function readCatalog(q, version) {
  if (!version) return null
  const params = [version.id]
  const rows = await definitionRows(q, version.id)
  const sources = await q(
    'SELECT * FROM definition_source WHERE version_id=? ORDER BY entity_id',
    params,
  )
  const settings = await q(
    'SELECT * FROM indicator_setting WHERE version_id=?',
    params,
  )
  const links = await q(
    'SELECT * FROM indicator_input WHERE version_id=? ORDER BY display_order,input_entity_id',
    params,
  )
  const classes = await q(
    'SELECT code,display_name AS name,description,display_order AS position_index FROM indicator_classification ORDER BY display_order',
  )
  const labels = await releaseLabels(q, version.translation_release_id)
  const metadata = json(version.portal_metadata) || {}
  const catalog = {
    ...metadata,
    translationReleaseId: version.translation_release_id,
    sections: [],
    questions: [],
    dataPoints: [],
    indicators: [],
    indicatorClasses: classes,
  }
  if (!catalog.period) {
    const [cycle] = await q(
      `SELECT reference_start AS \`from\`,reference_end AS \`to\` FROM assessment_cycle c
      JOIN cycle_framework b ON b.cycle_id=c.AssessmentCycleID WHERE b.version_id=?
      ORDER BY (c.source_code='initial') DESC,c.AssessmentCycleID LIMIT 1`,
      params,
    )
    if (cycle) catalog.period = cycle
  }
  const nodes = new Map()
  for (const r of rows) {
    const n = localize(json(r.definition), labels)
    n.id ??= r.code
    n.active = Boolean(r.active)
    n.categoryEnabled = Boolean(r.applicable)
    nodes.set(r.entity_id, n)
  }
  for (const s of sources) {
    const consumer = nodes.get(s.entity_id)
    const point = nodes.get(s.data_point_id)
    if (s.binding_kind === 'VALUE') {
      consumer.source = point.path
      if (!point.sourceOnly) consumer.dataPoint = point.id
    } else consumer.optionsSource = point.path
    if (point.origin === 'legacy-source-path') {
      point.label ??= consumer.label
      point.dataType ??= consumer.type
    }
  }
  let pillar = 0
  for (const r of rows) {
    const n = nodes.get(r.entity_id),
      parent = nodes.get(r.parent_entity_id)
    switch (r.entity_type) {
      case 'PILLAR':
      case 'SECTION':
        n.pillarNumber = r.entity_type === 'PILLAR' ? ++pillar : null
        catalog.sections.push(n)
        break
      case 'QUESTION':
        n.section = parent.id
        catalog.questions.push(n)
        break
      case 'FIELD':
        ;(parent.fields ??= []).push(n)
        break
      case 'OPTION':
        ;(parent.options ??= []).push(n)
        break
      case 'DATA_POINT':
        if (n.sourceOnly) break
        n.label ??= { en: n.path }
        catalog.dataPoints.push(n)
        break
      case 'INDICATOR':
        catalog.indicators.push(n)
        break
    }
  }
  const settingOwners = new Map()
  for (const s of settings) {
    const node = nodes.get(s.indicator_id)
    const n = catalog.questions.includes(node) ? (node.indicator ??= {}) : node
    settingOwners.set(s.indicator_id, n)
    if (n === node) n.section = nodes.get(s.pillar_id).id
    Object.assign(n, {
      classification: s.classification_code,
      critical: Boolean(s.critical),
      evaluationEnabled: Boolean(s.assess_indicator),
      pillarIncluded: Boolean(s.include_in_pillar),
      overallIncluded: Boolean(s.include_in_overall),
      findingsIncluded: Boolean(s.include_in_findings),
      questions: [],
      dataPoints: [],
      inputLinks: {},
    })
  }
  for (const l of links) {
    const n = settingOwners.get(l.indicator_id),
      input = nodes.get(l.input_entity_id)
    if (catalog.dataPoints.includes(input)) {
      n.dataPoints.push(input.id)
      continue
    }
    if (!catalog.questions.includes(input)) continue
    const link = {
      active: Boolean(l.active),
      source: l.source_selection.toLowerCase(),
      field: l.field_code || '',
    }
    if (l.input_entity_id === l.indicator_id) n.responseInput = link
    else {
      n.questions.push(input.id)
      n.inputLinks[input.id] = link
    }
  }
  const calculations=await q('SELECT * FROM question_assessment_calculation WHERE version_id=?',params)
  for (const c of calculations) nodes.get(c.point_id).calculation={question:nodes.get(c.source_question_id).id,operation:c.operation,field:c.value_field,filter:c.filter_field,option:c.filter_option}
  for (const {entity,rule} of await readQuestionRules(q,version.id)) {
    const owner = nodes.get(entity)
    if (owner?.indicator) owner.indicator.assessmentRule = rule
  }
  return catalog
}

// Builds the rows a catalogue is stored as, without writing them.
export function catalogRows(catalog) {
  const nodes = [],
    sources = [],
    settings = [],
    links = []
  const sections = new Map(),
    questions = new Map(),
    paths = new Map(),
    points = new Map()
  function add(type, code, node, parent, order) {
    const {
      fields,
      options,
      active = true,
      categoryEnabled = true,
      source,
      optionsSource,
      ...body
    } = node
    const entry = {
      type,
      code: masterCode(code),
      parent,
      order,
      active,
      categoryEnabled,
      body,
    }
    nodes.push(entry)
    if (fields) body.fields = []
    if (options) body.options = []
    for (const [prop, children, childType] of [
      ['field', fields, 'FIELD'],
      ['option', options, 'OPTION'],
    ])
      children?.forEach((child, i) =>
        add(
          childType,
          entry.code + '/' + prop + '/' + child.id,
          child,
          entry,
          i,
        ),
      )
    for (const [kind, path] of [
      ['VALUE', source],
      ['OPTIONS', optionsSource],
    ]) {
      const linked = kind === 'VALUE' && points.get(node.dataPoint)
      if (linked) {
        sources.push([entry, kind, linked])
        continue
      }
      if (!path) continue
      if (!paths.has(path))
        paths.set(
          path,
          add('DATA_POINT', path, { path, sourceOnly: true }, null, paths.size),
        )
      sources.push([entry, kind, paths.get(path)])
    }
    return entry
  }
  for (const [i, p] of (catalog.dataPoints || []).entries()) {
    const {calculation,...point} = p
    const entry = add('DATA_POINT', p.id, point, null, i)
    entry.calculation=calculation
    points.set(p.id, entry)
    if (!paths.has(p.path)) paths.set(p.path, entry)
  }
  catalog.sections.forEach((s, i) =>
    sections.set(
      s.id,
      add(s.kind === 'pillar' ? 'PILLAR' : 'SECTION', s.id, s, null, i),
    ),
  )
  catalog.questions.forEach((n, i) => {
    const { indicator, ...question } = n
    questions.set(
      n.id,
      add('QUESTION', n.id, question, sections.get(n.section), i),
    )
  })
  function addSettings(entry, n) {
    const {
      questions: inputs = [],
      dataPoints = [],
      inputLinks = {},
      classification,
      critical,
      evaluationEnabled,
      pillarIncluded,
      overallIncluded = pillarIncluded,
      findingsIncluded,
      ...metadata
    } = n
    const parent = entry.parent
    settings.push([
      entry,
      parent,
      classification,
      !!critical,
      !!evaluationEnabled,
      !!pillarIncluded,
      !!overallIncluded,
      !!findingsIncluded,
    ])
    dataPoints.forEach((id, i) =>
      links.push([entry, points.get(id), true, 'ORIGINAL', i, null]),
    )
    inputs.forEach((id, i) => {
      const link = inputLinks[id] || {}
      links.push([
        entry,
        questions.get(id),
        link.active !== false,
        (link.source || 'confirmed').toUpperCase(),
        i,
        link.field || null,
      ])
    })
    return metadata
  }
  for (const n of catalog.questions) {
    if (!n.indicator) continue
    const entry = questions.get(n.id)
    const { responseInput = {}, assessmentRule, ...settings } = n.indicator
    entry.assessmentRule = assessmentRule
    entry.body.indicator = addSettings(entry, settings)
    links.push([
      entry,
      entry,
      responseInput.active !== false,
      (responseInput.source || 'confirmed').toUpperCase(),
      settings.questions.length,
      responseInput.field || null,
    ])
  }
  catalog.indicators.forEach((n, i) => {
    const entry = add('INDICATOR', n.id, n, sections.get(n.section), i)
    entry.body = addSettings(entry, entry.body)
  })
  return { nodes, sources, settings, links, points, questions }
}

export async function writeCatalog(q, versionId, catalog) {
  const { nodes, sources, settings, links, points, questions } = catalogRows(catalog)
  const key = (type, code) => type + ':' + code
  await insertRows(
    q,
    'master_entity',
    ['entity_type', 'code'],
    nodes.map((n) => [n.type, n.code]),
    ' ON DUPLICATE KEY UPDATE id=master_entity.id',
  )
  const masters = new Map(
    (await q('SELECT id,entity_type,code FROM master_entity')).map((m) => [
      key(m.entity_type, m.code),
      m.id,
    ]),
  )
  for (const n of nodes) n.dbId = masters.get(key(n.type, n.code))
  // Parents are inserted before their children to satisfy the same-version FK.
  await insertRows(
    q,
    'version_definition',
    [
      'version_id',
      'entity_id',
      'parent_entity_id',
      'active',
      'applicable',
      'display_order',
      'definition',
    ],
    nodes.map((n) => [
      versionId,
      n.dbId,
      n.parent?.dbId ?? null,
      n.active,
      n.categoryEnabled,
      n.order,
      JSON.stringify(n.body),
    ]),
  )
  await insertRows(
    q,
    'definition_source',
    ['version_id', 'entity_id', 'binding_kind', 'data_point_id'],
    sources.map(([n, kind, p]) => [versionId, n.dbId, kind, p.dbId]),
  )
  await insertRows(
    q,
    'indicator_setting',
    [
      'version_id',
      'indicator_id',
      'pillar_id',
      'classification_code',
      'critical',
      'assess_indicator',
      'include_in_pillar',
      'include_in_overall',
      'include_in_findings',
    ],
    settings.map(([n, p, ...rest]) => [versionId, n.dbId, p.dbId, ...rest]),
  )
  await insertRows(
    q,
    'indicator_input',
    [
      'version_id',
      'indicator_id',
      'input_entity_id',
      'active',
      'source_selection',
      'display_order',
      'field_code',
    ],
    links.map(([n, p, ...rest]) => [versionId, n.dbId, p.dbId, ...rest]),
  )
  for (const entry of points.values()) {
    const c=entry.calculation
    if (c) await q('INSERT INTO question_assessment_calculation VALUES(?,?,?,?,?,?,?)',[versionId,entry.dbId,questions.get(c.question).dbId,c.operation,c.field,c.filter,c.option])
  }
  for (const entry of questions.values()) {
    if (entry.assessmentRule) await writeQuestionRule(q,versionId,entry.dbId,entry.assessmentRule)
  }
  const {
    sections: unusedSections,
    questions: unusedQuestions,
    indicators,
    dataPoints,
    indicatorClasses,
    ...metadata
  } = catalog
  await q('UPDATE framework_version SET portal_metadata=? WHERE id=?', [
    JSON.stringify(metadata),
    versionId,
  ])
}

export async function clearDraft(q, versionId) {
  for (const t of ['definition_source', 'indicator_input', 'indicator_setting'])
    await q('DELETE FROM ' + t + ' WHERE version_id=?', [versionId])
  await q(
    'UPDATE version_definition SET parent_entity_id=NULL WHERE version_id=?',
    [versionId],
  )
  await q('DELETE FROM version_definition WHERE version_id=?', [versionId])
}
