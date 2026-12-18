// Read all versioned rules for one context together, including ordered condition operands.
export async function readQuestionRules(
  q,
  version,
  cycle = null,
  category = null,
) {
  const rules = await q(
    `SELECT r.*,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS code
    FROM question_assessment_rule r JOIN master_entity m ON m.id=r.question_id
    JOIN version_definition d ON d.entity_id=m.id AND d.version_id=r.version_id
    WHERE r.version_id=? AND cycle_id <=> ? AND category_id <=> ?`,
    [version, cycle, category],
  )
  const byId = new Map(
    rules.map((r) => [
      r.id,
      {
        method: r.method,
        primary: r.primary_input,
        gateFailure: r.gate_failure,
        ...(r.match_resolution && { resolution: r.match_resolution }),
        ...(r.measure_kind && {
          measure: {
            kind: r.measure_kind,
            ...(r.denominator_input && { denominator: r.denominator_input }),
            ...(r.measure_kind === 'optionValue' && { values: [] }),
          },
        }),
        mapping: [],
        groups: {},
        findings: [],
      },
    ]),
  )
  if (rules.length) {
    const ids = rules.map((r) => r.id),
      bind = ids.map(() => '?').join(',')
    for (const row of await q(
      'SELECT * FROM question_assessment_mapping WHERE rule_id IN (' +
        bind +
        ') ORDER BY option_code',
      ids,
    ))
      byId
        .get(row.rule_id)
        .mapping.push({ option: row.option_code, outcome: row.outcome })
    if (rules.some((r) => r.measure_kind === 'optionValue')) {
      for (const row of await q(
        'SELECT * FROM question_assessment_option_value WHERE rule_id IN (' +
          bind +
          ') ORDER BY option_code',
        ids,
      ))
        byId
          .get(row.rule_id)
          .measure.values.push({
            option: row.option_code,
            value: row.numeric_value,
          })
    }
    const rows = await q(
      `SELECT g.rule_id,g.purpose,g.join_mode,g.minimum_count,c.*,c.id AS condition_id,o.operand
      FROM question_assessment_group g JOIN question_assessment_condition c ON c.group_id=g.id
      LEFT JOIN question_assessment_operand o ON o.condition_id=c.id WHERE g.rule_id IN (${bind})
      ORDER BY g.id,c.position_no,o.position_no`,
      ids,
    )
    const conditions = new Map()
    for (const row of rows) {
      const groups = byId.get(row.rule_id).groups
      const g = (groups[row.purpose] ??= {
        join: row.join_mode,
        min: row.minimum_count,
        rows: [],
      })
      if (!conditions.has(row.condition_id)) {
        const condition = {
          ...(row.condition_key && { key: row.condition_key }),
          input: row.input_key,
          op: row.operator_code,
          count: row.selection_count,
          ...(row.upper_count != null && { upper: row.upper_count }),
          values: [],
        }
        conditions.set(row.condition_id, condition)
        g.rows.push(condition)
      }
      if (row.operand !== null)
        conditions.get(row.condition_id).values.push(row.operand)
    }
    for (const f of await q(
      'SELECT * FROM question_assessment_guidance WHERE rule_id IN (' +
        bind +
        ') ORDER BY position_no',
      ids,
    ))
      byId.get(f.rule_id).findings.push({
        ...(f.condition_key
          ? { condition: f.condition_key, matched: Boolean(f.expected_truth) }
          : { outcome: f.outcome }),
        text: f.finding_text,
        action: f.recommendation,
        owner: f.responsibility,
      })
  }
  return rules.map((r) => ({
    entity: r.question_id,
    id: r.id,
    code: r.code,
    rule: byId.get(r.id),
  }))
}

export async function writeQuestionRule(
  q,
  version,
  entity,
  rule,
  cycle = null,
  category = null,
) {
  const { insertId: id } = await q(
    `INSERT INTO question_assessment_rule(version_id,question_id,cycle_id,category_id,method,primary_input,gate_failure,match_resolution,measure_kind,denominator_input)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      version,
      entity,
      cycle,
      category,
      rule.method,
      rule.primary,
      rule.gateFailure || 'NF',
      rule.resolution ?? null,
      rule.measure?.kind ?? null,
      rule.measure?.denominator ?? null,
    ],
  )
  await writeRuleParts(q, id, rule)
  return id
}

// Replace a stored rule's criteria but keep its id, so results that refer to it stay valid.
export async function replaceQuestionRule(q, id, rule) {
  await q(
    'UPDATE question_assessment_rule SET method=?,primary_input=?,gate_failure=?,match_resolution=?,measure_kind=?,denominator_input=? WHERE id=?',
    [
      rule.method,
      rule.primary,
      rule.gateFailure || 'NF',
      rule.resolution ?? null,
      rule.measure?.kind ?? null,
      rule.measure?.denominator ?? null,
      id,
    ],
  )
  // Conditions and operands are removed with their groups.
  for (const table of [
    'question_assessment_option_value',
    'question_assessment_mapping',
    'question_assessment_group',
    'question_assessment_guidance',
  ])
    await q('DELETE FROM ' + table + ' WHERE rule_id=?', [id])
  await writeRuleParts(q, id, rule)
}

async function writeRuleParts(q, id, rule) {
  for (const v of rule.measure?.values || [])
    await q(
      'INSERT INTO question_assessment_option_value(rule_id,option_code,numeric_value) VALUES(?,?,?)',
      [id, v.option, v.value],
    )
  for (const m of rule.mapping)
    await q('INSERT INTO question_assessment_mapping VALUES(?,?,?)', [
      id,
      m.option,
      m.outcome,
    ])
  for (const [name, g] of Object.entries(rule.groups)) {
    const { insertId: group } = await q(
      'INSERT INTO question_assessment_group(rule_id,purpose,join_mode,minimum_count) VALUES(?,?,?,?)',
      [id, name, g.join, g.min ?? 1],
    )
    for (const [index, row] of g.rows.entries()) {
      const { insertId: condition } = await q(
        'INSERT INTO question_assessment_condition(group_id,position_no,condition_key,input_key,operator_code,selection_count,upper_count) VALUES(?,?,?,?,?,?,?)',
        [
          group,
          index,
          row.key ?? null,
          row.input,
          row.op,
          row.count ?? 1,
          row.op === 'countRange' ? row.upper : null,
        ],
      )
      for (const [i, v] of row.values.entries())
        await q('INSERT INTO question_assessment_operand VALUES(?,?,?)', [
          condition,
          i,
          v,
        ])
    }
  }
  for (const [i, f] of rule.findings.entries())
    await q(
      'INSERT INTO question_assessment_guidance VALUES(?,?,?,?,?,?,?,?)',
      [
        id,
        i,
        f.outcome ?? null,
        f.condition ?? null,
        f.matched ?? true,
        f.text,
        f.action,
        f.owner,
      ],
    )
}

// Cycle settings returned to the editor combine the existing questionnaire settings with relational rule overrides.
export async function cycleQuestionRules(q, cycle, questionnaire) {
  const markers = await q(`SELECT c.code AS category, COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS code,
    a.allow_unknown,a.allow_not_applicable FROM cycle_answer_options a JOIN category c ON c.id=a.category_id
    JOIN master_entity m ON m.id=a.question_id JOIN version_definition d ON d.entity_id=m.id AND d.version_id=a.version_id WHERE a.cycle_id=?`, [cycle])
  for (const row of markers) {
    const category = questionnaire[row.category] ??= {}
    const rule = category[row.code] ??= {}
    rule.answerOptions = {
      ...(row.allow_unknown != null && { unknown: Boolean(row.allow_unknown) }),
      ...(row.allow_not_applicable != null && { applicable: Boolean(row.allow_not_applicable) }),
    }
  }
  const overrides = await q(
    'SELECT DISTINCT r.version_id,r.category_id,c.code FROM question_assessment_rule r JOIN category c ON c.id=r.category_id WHERE r.cycle_id=?',
    [cycle],
  )
  for (const row of overrides) {
    const category = (questionnaire[row.code] ??= {})
    for (const entry of await readQuestionRules(
      q,
      row.version_id,
      cycle,
      row.category_id,
    )) {
      const question = (category[entry.code] ??= {})
      ;(question.settings ??= {}).assessmentRule = entry.rule
    }
  }
  return questionnaire
}

export function withoutAssessmentRules(questionnaire) {
  const base = structuredClone(questionnaire)
  for (const rules of Object.values(base))
    for (const rule of Object.values(rules)) {
      delete rule.answerOptions
      if (rule.settings) delete rule.settings.assessmentRule
    }
  return base
}
