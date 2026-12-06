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
    const rows = await q(
      `SELECT g.*,c.id AS condition_id,c.condition_key,c.input_key,c.operator_code,c.selection_count,o.operand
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
      byId
        .get(f.rule_id)
        .findings.push({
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
    `INSERT INTO question_assessment_rule(version_id,question_id,cycle_id,category_id,method,primary_input,gate_failure)
    VALUES (?,?,?,?,?,?,?)`,
    [
      version,
      entity,
      cycle,
      category,
      rule.method,
      rule.primary,
      rule.gateFailure || 'NF',
    ],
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
        'INSERT INTO question_assessment_condition(group_id,position_no,condition_key,input_key,operator_code,selection_count) VALUES(?,?,?,?,?,?)',
        [group, index, row.key ?? null, row.input, row.op, row.count ?? 1],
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
      if (rule.settings) delete rule.settings.assessmentRule
    }
  return base
}
