// Stored pillar and overall gradation rules. The editor names pillars and indicators
// by their codes; rows keep the stable master entity ids, as question rules do.
import { cleanConfig, configIssues, parameters } from '../src/data/gradation.js'

const fail = (status, message, extra = {}) => {
  throw Object.assign(new Error(message), { status, ...extra })
}
const codeSql = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code)"
const slots = (list) => list.map(() => '?').join(',')
const subjectTypes = { indicator: 'QUESTION', pillar: 'PILLAR' }
// Pillars, and unit profile sections, which are graded as pillars and stored as sections.
export const pillarTypes = ['PILLAR', 'SECTION']

// A configuration is a version's master default for a category, or a cycle's own copy.
const owner = (where) => (where.cycle != null ? [0, where.cycle] : [where.version, 0])
export async function configRow(q, where, lock = false) {
  const [row] = await q(
    `SELECT id,revision FROM grade_config WHERE version_key=? AND cycle_key=? AND category_id=?${lock ? ' FOR UPDATE' : ''}`,
    [...owner(where), where.category],
  )
  return row || null
}

// The rows of one configuration, with entity ids.
async function loadRows(q, configId) {
  const pillars = await q(
    'SELECT pillar_id,graded,include_in_overall FROM grade_pillar_setting WHERE config_id=? ORDER BY pillar_id',
    [configId],
  )
  const sets = await q('SELECT * FROM grade_rule_set WHERE config_id=? ORDER BY level,pillar_key', [configId])
  const ids = sets.map((s) => s.id)
  const rules = ids.length
    ? await q(`SELECT * FROM grade_rule WHERE rule_set_id IN (${slots(ids)}) ORDER BY rule_set_id,priority_no`, ids)
    : []
  const guidance = ids.length
    ? await q(`SELECT * FROM grade_guidance WHERE rule_set_id IN (${slots(ids)}) ORDER BY rule_set_id,position_no`, ids)
    : []
  const ruleIds = rules.map((r) => r.id)
  const conditions = ruleIds.length
    ? await q(`SELECT * FROM grade_condition WHERE rule_id IN (${slots(ruleIds)}) ORDER BY rule_id,position_no`, ruleIds)
    : []
  const conditionIds = conditions.map((c) => c.id)
  const members = conditionIds.length
    ? await q(`SELECT * FROM grade_condition_member WHERE condition_id IN (${slots(conditionIds)})`, conditionIds)
    : []
  return { pillars, sets, rules, guidance, conditions, members }
}

// Rows as a configuration that still holds entity ids for pillars and subjects.
function fromRows({ pillars, sets, rules, guidance, conditions, members }) {
  return {
    pillars: pillars.map((p) => ({ id: p.pillar_id, graded: Boolean(p.graded), includeInOverall: Boolean(p.include_in_overall) })),
    sets: sets.map((s) => ({
      id: s.id,
      level: s.level,
      pillar: s.pillar_id,
      fallback: s.fallback,
      rules: rules
        .filter((r) => r.rule_set_id === s.id)
        .map((r) => ({
          grade: r.grade,
          priority: Number(r.priority_no),
          join: r.join_mode,
          min: r.minimum_count == null ? null : Number(r.minimum_count),
          conditions: conditions
            .filter((c) => c.rule_id === r.id)
            .map((c) => {
              const p = parameters[c.parameter]
              const order = p.members || []
              return {
                key: c.condition_key,
                parameter: c.parameter,
                scope: c.indicator_scope,
                classification: c.classification_code,
                critical: Boolean(c.critical_only),
                subject: c.subject_id,
                members: members
                  .filter((m) => m.condition_id === c.id)
                  .map((m) => m.member_code)
                  .sort((a, b) => order.indexOf(a) - order.indexOf(b)),
                operator: c.operator_code,
                value:
                  p.type === 'flag' ? Boolean(c.flag_value)
                    : p.type === 'outcome' || p.type === 'grade' ? c.value_code
                      : Number(c.number_value),
                empty: c.empty_group,
                // AND and OR combined: the join before this condition.
                ...(r.join_mode === 'mixed' && { connector: c.connector ?? null }),
              }
            }),
        })),
      guidance: guidance
        .filter((g) => g.rule_set_id === s.id)
        .map((g) => ({
          result: g.result_code,
          condition: g.condition_key,
          expected: g.expected_truth == null ? null : Boolean(g.expected_truth),
          finding: g.finding_text,
          recommendation: g.recommendation,
          responsibility: g.responsibility,
        })),
    })),
  }
}

// Replace a configuration's rows. Rule sets keep their ids, so results that name them stay linked.
async function writeRows(q, configId, config) {
  await q('DELETE FROM grade_pillar_setting WHERE config_id=?', [configId])
  for (const p of config.pillars)
    await q('INSERT INTO grade_pillar_setting(config_id,pillar_id,graded,include_in_overall) VALUES (?,?,?,?)', [
      configId, p.id, p.graded, p.includeInOverall,
    ])
  const existing = await q('SELECT id,level,pillar_key FROM grade_rule_set WHERE config_id=?', [configId])
  const kept = new Map(existing.map((s) => [s.level + ':' + s.pillar_key, s.id]))
  for (const set of config.sets) {
    const key = set.level + ':' + (set.pillar ?? 0)
    let id = kept.get(key)
    if (id) {
      kept.delete(key)
      await q('UPDATE grade_rule_set SET fallback=? WHERE id=?', [set.fallback, id])
      // Conditions and their members are removed with their rules.
      await q('DELETE FROM grade_rule WHERE rule_set_id=?', [id])
      await q('DELETE FROM grade_guidance WHERE rule_set_id=?', [id])
    } else
      id = (
        await q('INSERT INTO grade_rule_set(config_id,level,pillar_id,fallback) VALUES (?,?,?,?)', [
          configId, set.level, set.pillar ?? null, set.fallback,
        ])
      ).insertId
    for (const rule of set.rules) {
      const { insertId: ruleId } = await q(
        'INSERT INTO grade_rule(rule_set_id,grade,priority_no,join_mode,minimum_count) VALUES (?,?,?,?,?)',
        [id, rule.grade, rule.priority, rule.join, rule.join === 'minimum' ? rule.min : null],
      )
      // Only AND and OR combined writes a join per condition (migration 027), so other rules
      // save as before without it.
      const linked = rule.join === 'mixed'
      for (const [position, c] of rule.conditions.entries()) {
        const type = parameters[c.parameter].type
        const { insertId: conditionId } = await q(
          `INSERT INTO grade_condition(rule_id,position_no,condition_key,parameter,indicator_scope,classification_code,
          critical_only,subject_id,operator_code,number_value,value_code,flag_value,empty_group${linked ? ',connector' : ''})
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?${linked ? ',?' : ''})`,
          [
            ruleId, position, c.key, c.parameter, c.scope ?? null, c.classification ?? null,
            Boolean(c.critical), c.subject ?? null, c.operator,
            type === 'count' || type === 'percent' ? c.value : null,
            type === 'outcome' || type === 'grade' ? c.value : null,
            type === 'flag' ? c.value : null,
            c.empty,
            ...(linked ? [c.connector ?? null] : []),
          ],
        )
        for (const member of c.members)
          await q('INSERT INTO grade_condition_member(condition_id,member_code) VALUES (?,?)', [conditionId, member])
      }
    }
    for (const [position, g] of set.guidance.entries())
      await q(
        `INSERT INTO grade_guidance(rule_set_id,position_no,result_code,condition_key,expected_truth,finding_text,recommendation,responsibility)
        VALUES (?,?,?,?,?,?,?,?)`,
        [id, position, g.result ?? null, g.condition ?? null, g.expected ?? null, g.finding, g.recommendation, g.responsibility],
      )
  }
  for (const id of kept.values()) await q('DELETE FROM grade_rule_set WHERE id=?', [id])
}

// Codes of the given entities as the version names them; entities outside it keep their master code.
async function entityCodes(q, version, ids) {
  const wanted = [...new Set(ids.filter((id) => id != null))]
  if (!wanted.length) return new Map()
  const rows = await q(
    `SELECT m.id,${codeSql} AS code FROM master_entity m
    LEFT JOIN version_definition d ON d.entity_id=m.id AND d.version_id=? WHERE m.id IN (${slots(wanted)})`,
    [version, ...wanted],
  )
  return new Map(rows.map((r) => [r.id, r.code]))
}
// Ids of the given codes of one entity type, or of several, as the version names them, else
// by master code. Where types share a code, the first listed type wins.
export async function entityIds(q, version, type, codes) {
  const wanted = [...new Set(codes)]
  if (!wanted.length) return new Map()
  const types = [type].flat()
  // Later rows replace earlier ones, so the preferred type comes last.
  const order = `ORDER BY FIELD(m.entity_type,${slots(types)}) DESC`
  const rows = await q(
    `SELECT m.id,${codeSql} AS code FROM master_entity m JOIN version_definition d ON d.entity_id=m.id AND d.version_id=?
    WHERE m.entity_type IN (${slots(types)}) ${order}`,
    [version, ...types, ...types],
  )
  const found = new Map(rows.filter((r) => wanted.includes(r.code)).map((r) => [r.code, r.id]))
  const missing = wanted.filter((code) => !found.has(code))
  if (missing.length)
    for (const r of await q(
      `SELECT m.id,m.code FROM master_entity m WHERE m.entity_type IN (${slots(types)}) AND m.code IN (${slots(missing)}) ${order}`,
      [...types, ...missing, ...types],
    ))
      found.set(r.code, r.id)
  return found
}

// A configuration with codes, as the editor and the evaluator use it, or null. Rule sets
// carry their ids, for results; cleanConfig leaves them out.
export async function readGradeConfig(q, where) {
  const row = await configRow(q, where)
  if (!row) return null
  const config = fromRows(await loadRows(q, row.id))
  const subjects = config.sets.flatMap((s) => s.rules.flatMap((r) => r.conditions.map((c) => c.subject)))
  const codes = await entityCodes(q, where.version, [
    ...config.pillars.map((p) => p.id),
    ...config.sets.map((s) => s.pillar),
    ...subjects,
  ])
  const code = (id) => (id == null ? null : codes.get(id) ?? String(id))
  return {
    revision: row.revision,
    pillars: Object.fromEntries(config.pillars.map((p) => [code(p.id), { graded: p.graded, includeInOverall: p.includeInOverall }])),
    sets: config.sets.map((s) => ({
      ...s,
      pillar: code(s.pillar),
      rules: s.rules.map((r) => ({ ...r, conditions: r.conditions.map((c) => ({ ...c, subject: code(c.subject) })) })),
    })),
  }
}

// Check a configuration against the catalogue it grades and save it. `where.version`
// names the version whose codes are used; `revision` is the one the editor started from.
export async function saveGradeConfig(q, where, raw, revision, catalog) {
  const config = cleanConfig(raw)
  const { errors } = configIssues(config, catalog, false)
  if (errors.length) fail(400, errors[0], { issues: errors.slice(0, 20) })
  const pillarIds = await entityIds(q, where.version, pillarTypes, [
    ...Object.keys(config.pillars),
    ...config.sets.map((s) => s.pillar).filter((p) => p != null),
  ])
  const subjects = { QUESTION: [], PILLAR: [] }
  for (const s of config.sets)
    for (const r of s.rules)
      for (const c of r.conditions) {
        const type = subjectTypes[parameters[c.parameter].subject]
        if (type) subjects[type].push(c.subject)
      }
  const questionIds = await entityIds(q, where.version, 'QUESTION', subjects.QUESTION)
  const pillarSubjects = await entityIds(q, where.version, pillarTypes, subjects.PILLAR)
  const id = (map, code, what) => map.get(code) ?? fail(400, `${what} ${code} is not in this framework.`)
  const rows = {
    pillars: Object.entries(config.pillars).map(([code, s]) => ({ id: id(pillarIds, code, 'Pillar'), ...s })),
    sets: config.sets.map((s) => ({
      ...s,
      pillar: s.pillar == null ? null : id(pillarIds, s.pillar, 'Pillar'),
      rules: s.rules.map((r) => ({
        ...r,
        conditions: r.conditions.map((c) => {
          const subject = parameters[c.parameter].subject
          return {
            ...c,
            subject: !subject ? null
              : subject === 'indicator' ? id(questionIds, c.subject, 'Indicator')
                : id(pillarSubjects, c.subject, 'Pillar'),
          }
        }),
      })),
    })),
  }
  const row = await configRow(q, where, true)
  if ((row?.revision ?? null) !== (revision ?? null))
    fail(409, 'The gradation rules were changed in another session. Reload and try again.', { stale: true })
  let configId = row?.id
  if (!row)
    configId = (
      await q('INSERT INTO grade_config(version_id,cycle_id,category_id,revision) VALUES (?,?,?,1)', [
        where.cycle != null ? null : where.version,
        where.cycle ?? null,
        where.category,
      ])
    ).insertId
  else await q('UPDATE grade_config SET revision=revision+1 WHERE id=?', [configId])
  await writeRows(q, configId, rows)
  return { revision: (row?.revision ?? 0) + 1, config }
}

// Remove a version's master defaults, as when a working draft is discarded or replaced.
export async function deleteVersionGradeConfigs(q, version) {
  await q('DELETE FROM grade_config WHERE version_id=?', [version])
}
export async function deleteCycleGradeConfigs(q, cycle, category = null) {
  await q(
    'DELETE FROM grade_config WHERE cycle_id=?' + (category == null ? '' : ' AND category_id=?'),
    category == null ? [cycle] : [cycle, category],
  )
}

// Copy a version's master defaults to a new draft of the same framework.
export async function copyVersionGradeConfigs(q, source, target) {
  const configs = await q('SELECT id,category_id FROM grade_config WHERE version_id=? ORDER BY id', [source])
  for (const c of configs) {
    const { insertId } = await q('INSERT INTO grade_config(version_id,category_id,revision) VALUES (?,?,1)', [target, c.category_id])
    await writeRows(q, insertId, fromRows(await loadRows(q, c.id)))
  }
}

// ---- Runs ---------------------------------------------------------------------------

export const gradeEngines = { PILLAR: 'pillar-gradation-v1', OVERALL: 'overall-gradation-v1' }
const runScope = (cycle, { category = null, units = null, levels }) => {
  const engines = levels.map((l) => gradeEngines[l])
  return {
    where:
      `a.cycle_id=? AND e.engine_version IN (${slots(engines)})` +
      (category != null ? ' AND a.category_id=?' : '') +
      (units ? ` AND a.unit_id IN (${slots(units)})` : ''),
    args: [cycle, ...engines, ...(category != null ? [category] : []), ...(units || [])],
  }
}
const runJoins = 'JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id'

// Grades made with rules or outcomes that have since changed are kept for the record, but
// relabelled and made non-authoritative, so the next run grades those revisions again.
export async function supersedeGradation(q, cycle, { category = null, units = null, levels = ['PILLAR', 'OVERALL'] } = {}) {
  if (units && !units.length) return 0
  const { where, args } = runScope(cycle, { category, units, levels })
  await q(
    `UPDATE evaluation_job j JOIN evaluation_run e ON e.id=j.run_id ${runJoins} SET j.status='SUPERSEDED'
    WHERE ${where} AND j.status IN ('QUEUED','ERROR')`,
    args,
  )
  const updated = await q(
    `UPDATE evaluation_run e ${runJoins} SET e.engine_version=CONCAT(e.engine_version,':superseded'),e.authoritative=0 WHERE ${where}`,
    args,
  )
  return updated.affectedRows
}

// The levels a cycle category has been graded at, current runs only.
export async function gradedLevels(q, cycle, category) {
  const { where, args } = runScope(cycle, { category, levels: ['PILLAR', 'OVERALL'] })
  const rows = await q(`SELECT DISTINCT e.engine_version AS engine FROM evaluation_run e ${runJoins} WHERE ${where}`, args)
  return Object.keys(gradeEngines).filter((level) => rows.some((r) => r.engine === gradeEngines[level]))
}
