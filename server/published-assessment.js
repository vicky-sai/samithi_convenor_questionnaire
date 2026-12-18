// A published or archived version's assessment settings for one question can change
// without a new version: whether it is assessed, its fulfilment rule and evidence, its
// classification, the critical, pillar, overall and findings flags, and its assessment
// notes. The question and its answers stay as they are, and working drafts are not
// changed. Every cycle that uses the version without a setting of its own for what
// changed works with the new settings, so saving needs publishing permission and a
// confirmation naming those cycles. Question assessment and grades already produced
// there are superseded, to be run again. Archived cycles keep their settings and
// results: what changed is kept for them as settings of their own.
import { isDeepStrictEqual } from 'node:util'
import { json, transaction } from './database.js'
import { catalogRows, insertRows, readCatalog } from './catalog-store.js'
import { cycleQuestionRules, replaceQuestionRule, writeQuestionRule } from './question-assessment-store.js'
import { cycleAssessmentStarted, supersedeCycleAssessment } from './question-assessment-job.js'
import { applyCycleQuestions, object, validateCycleQuestions } from './cycle-questionnaire.js'
import { definitionNeeds } from './permission-changes.js'
import {
  cycleQuestions,
  cycleSettingKeys,
  cycleSettings,
  evidenceSettings,
  indicatorFlags,
  masterFrameworkId,
} from '../src/data/cycle-questionnaire.js'
import { displayCode } from '../src/data/definition-codes.js'

const fail = (status, message, extra = {}) => {
  throw Object.assign(new Error(message), { status, ...extra })
}
const plain = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)))
const same = (a, b) => isDeepStrictEqual(plain(a), plain(b))
const list = (names) => (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0])
const emptyEvidence = { questions: [], dataPoints: [], inputLinks: {}, responseInput: {} }
// Settings stored in indicator_setting. The other non-evidence settings are kept in the
// question's definition.
const settingColumns = ['classification', 'critical', 'evaluationEnabled', 'pillarIncluded', 'overallIncluded', 'findingsIncluded']
const definitionKeys = cycleSettingKeys.filter(
  (key) => key !== 'assessmentRule' && !evidenceSettings.includes(key) && !settingColumns.includes(key),
)

// A stored evidence link reads back with an empty field, which means none.
function link(value) {
  if (!object(value) || value.field !== '') return value
  const { field, ...rest } = value
  return rest
}

// The settings a cycle works with, with unset values in one form, so that an empty note
// and a missing one compare alike.
export function comparableSettings(indicator) {
  if (!indicator) return null
  const settings = cycleSettings({ indicator })
  const result = Object.fromEntries(
    cycleSettingKeys.map((key) => [key, settings[key] ?? emptyEvidence[key] ?? null]),
  )
  result.responseInput = link(result.responseInput)
  if (object(result.inputLinks))
    result.inputLinks = Object.fromEntries(Object.entries(result.inputLinks).map(([id, value]) => [id, link(value)]))
  return result
}

// The question's settings in a cycle category, or null where the cycle leaves it out.
const effective = (catalog, rules, id) =>
  comparableSettings(applyCycleQuestions(catalog, rules).questions.find((x) => x.id === id)?.indicator)

// The submitted settings over the stored ones. Only assessment settings are taken.
export function nextIndicator(prior, submitted) {
  const next = { ...prior }
  for (const key of cycleSettingKeys)
    if (submitted[key] === undefined) delete next[key]
    else next[key] = submitted[key]
  return next
}

export function savePublishedAssessment(master, b, actor, authorise) {
  if (!Number.isSafeInteger(b.editionId)) fail(400, 'Choose a framework version.')
  if (typeof b.question !== 'string' || !object(b.indicator))
    fail(400, 'Choose a question and its assessment settings.')
  if (!Number.isSafeInteger(b.revision)) fail(400, 'Reload the framework version and try again.')
  return transaction(async (q) => {
    // Cycle changes are serialised on the master framework.
    await q('SELECT id FROM framework WHERE code=? FOR UPDATE', [masterFrameworkId])
    const [version] = await q(
      `SELECT v.* FROM framework_version v JOIN framework f ON f.id=v.framework_id
      WHERE v.id=? AND f.code=? FOR UPDATE`,
      [b.editionId, master],
    )
    if (!version) fail(404, 'The framework version was not found.', { stale: true })
    if (!['PUBLISHED', 'ARCHIVED'].includes(version.status))
      fail(400, 'Change a working draft in the question editor.')
    if (Number(version.lock_version) !== b.revision)
      fail(409, 'This version was changed in another session. Reload and try again.', { stale: true })
    const catalog = await readCatalog(q, version)
    const question = catalog.questions.find((x) => x.id === b.question)
    if (!question) fail(404, 'The question is not in this version.', { stale: true })
    if (!cycleQuestions(catalog).includes(question))
      fail(400, 'Only an active question of this version can be changed.')
    const code = catalogRows(catalog).questions.get(question.id).code
    const [entity] = await q(
      `SELECT d.entity_id AS id FROM version_definition d JOIN master_entity m ON m.id=d.entity_id
      WHERE d.version_id=? AND m.entity_type='QUESTION' AND m.code=?`,
      [version.id, code],
    )
    const [setting] = entity
      ? await q('SELECT 1 AS found FROM indicator_setting WHERE version_id=? AND indicator_id=?', [version.id, entity.id])
      : []
    if (!question.indicator || !setting)
      fail(400, 'This question has no assessment settings in this version. A cycle can give it settings of its own.')
    const prior = question.indicator
    const next = nextIndicator(prior, b.indicator)
    if (indicatorFlags.some((key) => next[key] != null && typeof next[key] !== 'boolean'))
      fail(400, 'Check the indicator settings on ' + displayCode(question) + '.')
    const before = comparableSettings(prior)
    const after = comparableSettings(next)
    const changed = cycleSettingKeys.filter((key) => !same(before[key], after[key]))
    if (!changed.length) fail(400, 'The assessment settings are unchanged.')
    authorise(definitionNeeds(question, { ...question, indicator: next }, 'question'))
    if (prior.assessmentRule && !next.assessmentRule)
      fail(400, 'A published version keeps its fulfilment rule. Turn off Assess this indicator instead.')
    if (next.evaluationEnabled && !next.assessmentRule && !(prior.evaluationEnabled && !prior.assessmentRule))
      fail(400, displayCode(question) + ' needs a fulfilment rule, or turn off assessment for this question.')
    // What changed is checked as a cycle's own settings are. Only this question's rule is
    // checked, so that another question's stored rule cannot block the change.
    const submitted = Object.fromEntries(changed.map((key) => [key, after[key]]))
    const amended = {
      ...catalog,
      questions: catalog.questions.map((x) => (x.id === question.id ? { ...x, indicator: next } : x)),
    }
    const onlyThis = (version) => ({
      ...version,
      questions: version.questions.map((x) =>
        x.id === question.id || !x.indicator?.assessmentRule ? x : { ...x, indicator: { ...x.indicator, assessmentRule: undefined } }),
    })
    validateCycleQuestions(onlyThis(catalog), { [question.id]: { settings: submitted } }, false)
    validateCycleQuestions(onlyThis(amended), {}, false)

    // Each cycle category that uses the version, and how the question's settings change there.
    const bindings = await q(
      `SELECT a.AssessmentCycleID AS id,a.source_code AS code,a.name,LOWER(a.status) AS status,a.policy,
        b.category_id AS categoryId,c.code AS category
      FROM cycle_framework b JOIN category c ON c.id=b.category_id JOIN assessment_cycle a ON a.AssessmentCycleID=b.cycle_id
      WHERE b.version_id=? ORDER BY a.AssessmentCycleID,c.code FOR UPDATE`,
      [version.id],
    )
    const cycles = new Map()
    for (const row of bindings) {
      if (!cycles.has(row.id)) {
        const questionnaire = json(row.policy)?.questionnaire || {}
        cycles.set(row.id, {
          id: row.id,
          code: row.code,
          name: row.name,
          status: row.status,
          // An archived cycle's questions and settings are fixed.
          kept: row.status === 'archived',
          questionnaire: structuredClone(questionnaire),
          rules: await cycleQuestionRules(q, row.id, structuredClone(questionnaire)),
          changes: [],
        })
      }
      const c = cycles.get(row.id)
      const rules = c.rules[row.category] || {}
      const was = effective(catalog, rules, question.id)
      const will = effective(amended, rules, question.id)
      if (!same(was, will)) c.changes.push({ category: row.category, categoryId: row.categoryId, rules, was, will })
    }
    const affected = [...cycles.values()].filter((c) => c.changes.length)
    const live = affected.filter((c) => !c.kept)
    const kept = affected.filter((c) => c.kept)
    // A change that would leave a cycle's own settings unusable is refused. A problem the
    // cycle already had is not this change's doing.
    for (const c of live)
      for (const change of c.changes) {
        const problem = (version) => {
          try {
            validateCycleQuestions(version, structuredClone(change.rules), c.status !== 'draft')
            return ''
          } catch (error) {
            if (error.status !== 400) throw error
            return error.message
          }
        }
        const error = problem(amended)
        if (error && error !== problem(catalog)) fail(409, c.name + ': ' + error)
      }
    for (const c of live) c.started = await cycleAssessmentStarted(q, c.id)
    const superseding = live.filter((c) => c.started)
    const names = (cycles) => cycles.map((c) => c.name)
    if (b.confirmPublished !== true)
      fail(
        409,
        `Version ${version.version_no} is published. ` +
          (live.length
            ? `${list(names(live))} ${live.length === 1 ? 'uses' : 'use'} these settings for ${displayCode(question)} and will work with the new ones.`
            : `No cycle uses these settings for ${displayCode(question)} now, apart from archived ones; cycles that use this version later get the new ones.`) +
          (superseding.length
            ? ` The question assessment and grades already produced in ${list(names(superseding))} are marked superseded, and must be run again.`
            : '') +
          (kept.length
            ? ` ${list(names(kept))} ${kept.length === 1 ? 'keeps its' : 'keep their'} settings and results.`
            : '') +
          ' Cycles with settings of their own for this question are not affected. Working drafts are not changed.',
        {
          confirmRequired: true,
          cycles: names(live),
          superseding: names(superseding),
          kept: names(kept),
        },
      )

    // Archived cycles keep what changed as settings of their own, and their results keep the
    // rule they were assessed with.
    const ruleChanged = changed.includes('assessmentRule')
    const [stored] = ruleChanged
      ? await q('SELECT id FROM question_assessment_rule WHERE version_id=? AND question_id=? AND cycle_id IS NULL', [version.id, entity.id])
      : []
    for (const c of kept) {
      for (const change of c.changes) {
        if (!change.was) continue
        const keys = cycleSettingKeys.filter(
          (key) => key !== 'assessmentRule' && !same(change.was[key], change.will?.[key]),
        )
        if (keys.length) {
          const entry = ((c.questionnaire[change.category] ??= {})[question.id] ??= {})
          entry.settings = { ...entry.settings, ...Object.fromEntries(keys.map((key) => [key, change.was[key]])) }
        }
        if (change.was.assessmentRule && !same(change.was.assessmentRule, change.will?.assessmentRule)) {
          const copy = await writeQuestionRule(q, version.id, entity.id, change.was.assessmentRule, c.id, change.categoryId)
          if (stored)
            await q(
              `UPDATE question_assessment_result s JOIN evaluation_run e ON e.id=s.run_id
              JOIN assessment_revision r ON r.id=e.revision_id JOIN assessment a ON a.id=r.assessment_id
              SET s.rule_id=? WHERE s.rule_id=? AND a.cycle_id=? AND a.category_id=?`,
              [copy, stored.id, c.id, change.categoryId],
            )
        }
      }
      await q(
        "UPDATE assessment_cycle SET policy=JSON_SET(COALESCE(policy,'{}'),'$.questionnaire',JSON_EXTRACT(?,'$')),lock_version=lock_version+1 WHERE AssessmentCycleID=?",
        [JSON.stringify(c.questionnaire), c.id],
      )
    }

    // The version's own rows for the question.
    const rows = catalogRows(amended)
    const node = rows.questions.get(question.id)
    const ids = new Map(
      (
        await q(
          'SELECT m.id,m.entity_type AS type,m.code FROM version_definition d JOIN master_entity m ON m.id=d.entity_id WHERE d.version_id=?',
          [version.id],
        )
      ).map((m) => [m.type + ':' + m.code, m.id]),
    )
    const notes = definitionKeys.filter((key) => !same(prior[key], next[key]))
    if (notes.length) {
      // Keys come only from the server-side list of settings kept in the definition. The
      // indicator object is added only where the definition has none.
      let body = "JSON_INSERT(definition,'$.indicator',JSON_OBJECT())"
      const params = []
      for (const key of notes)
        if (next[key] === undefined) body = `JSON_REMOVE(${body},'$.indicator.${key}')`
        else {
          body = `JSON_SET(${body},'$.indicator.${key}',JSON_EXTRACT(?,'$'))`
          params.push(JSON.stringify(next[key]))
        }
      await q(`UPDATE version_definition SET definition=${body} WHERE version_id=? AND entity_id=?`, [
        ...params,
        version.id,
        entity.id,
      ])
    }
    if (changed.some((key) => settingColumns.includes(key))) {
      const [, , ...values] = rows.settings.find(([n]) => n === node)
      await q(
        `UPDATE indicator_setting SET classification_code=?,critical=?,assess_indicator=?,include_in_pillar=?,
        include_in_overall=?,include_in_findings=? WHERE version_id=? AND indicator_id=?`,
        [...values, version.id, entity.id],
      )
    }
    if (changed.some((key) => evidenceSettings.includes(key))) {
      const links = rows.links.filter(([n]) => n === node).map(([, input, ...rest]) => {
        const id = input && ids.get(input.type + ':' + input.code)
        if (!id) fail(409, 'The evidence refers to an item that is not in this version.')
        return [version.id, entity.id, id, ...rest]
      })
      await q('DELETE FROM indicator_input WHERE version_id=? AND indicator_id=?', [version.id, entity.id])
      await insertRows(
        q,
        'indicator_input',
        ['version_id', 'indicator_id', 'input_entity_id', 'active', 'source_selection', 'display_order', 'field_code'],
        links,
      )
    }
    if (ruleChanged) {
      // The rule keeps its id, so results of the cycles that use it stay linked to it.
      if (stored) await replaceQuestionRule(q, stored.id, next.assessmentRule)
      else await writeQuestionRule(q, version.id, entity.id, next.assessmentRule)
    }
    await q('UPDATE framework_version SET lock_version=lock_version+1 WHERE id=?', [version.id])

    let superseded = 0
    for (const c of live) {
      const runs = c.started ? await supersedeCycleAssessment(q, c.id) : 0
      superseded += runs
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
        SELECT id,'Master assessment settings changed','CYCLE',?,? FROM app_user WHERE external_subject=?`,
        [
          c.code,
          (`Version ${version.version_no} · ${displayCode(question)} · ` +
            (c.started ? runs + ' question assessment runs superseded; run the assessment again' : 'Assessment not started')).slice(0, 512),
          actor,
        ],
      )
    }
    for (const c of kept)
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
        SELECT id,'Master assessment settings kept','CYCLE',?,? FROM app_user WHERE external_subject=?`,
        [c.code, `Version ${version.version_no} · ${displayCode(question)} · earlier settings kept as this cycle's own`.slice(0, 512), actor],
      )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,details)
      VALUES ((SELECT id FROM app_user WHERE external_subject=?),'savePublishedAssessment','FRAMEWORK',?,?)`,
      [
        actor,
        String(version.framework_id),
        JSON.stringify({
          actor,
          action: 'savePublishedAssessment',
          created_at: new Date().toISOString(),
          detail: {
            version: version.version_no,
            question: displayCode(question),
            changed,
            cycles: names(live),
            superseded: names(superseding),
            kept: names(kept),
          },
        }),
      ],
    )
    return {
      editionId: version.id,
      revision: Number(version.lock_version) + 1,
      cycles: names(live),
      superseded,
      kept: names(kept),
    }
  })
}
