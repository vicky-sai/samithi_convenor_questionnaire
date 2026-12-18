import {cycleQuestionRules, withoutAssessmentRules, writeQuestionRule, replaceQuestionRule} from './question-assessment-store.js'
import { cycleAssessmentStarted, supersedeCycleAssessment } from './question-assessment-job.js'
import { cycleDateIssue, cycleStatusLabel, firstFutureDate } from '../src/data/cycle-dates.js'
import { masterFrameworkId, cycleQuestions } from '../src/data/cycle-questionnaire.js'
import { bindingLevel, levelMaster, levelOf } from '../src/data/admin-levels.js'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { validateCycleQuestions, object, applyCycleQuestions } from './cycle-questionnaire.js'
import { languagePacks, readCatalog } from './catalog-store.js'
import { languageGaps } from './question-languages.js'
import { cycleLanguagesError, regionalLanguages } from '../src/data/settings.js'
import { query, transaction, json } from './database.js'
import {
  generateOrganisationSnapshot,
  prepareCapture,
} from './organisation-snapshot.js'
import { cycleLevelSql, cycleOpenSql, levelCodesSql, participantSql } from './cycle-window.js'
import { cycleQuestionNeeds } from './permission-changes.js'
import { cycleProgress } from './cycle-progress.js'
import { gradeFinality } from './grade-finalisation.js'

export const formKey = (phone, cycleId) =>
  cycleId === 'initial' ? phone : phone + ':' + cycleId
export const covers = (cycle, category) =>
  Object.hasOwn(cycle.bindings, category)
const questionnaireColumn =
  ",JSON_EXTRACT(policy,'$.questionnaire') AS questionnaire"
const cycleSelect = (
  extra = '',
) => `SELECT AssessmentCycleID, source_code AS id,name,reference_start AS dateFrom,reference_end AS dateTo,
  DATE(opens_at + INTERVAL 330 MINUTE) AS opensOn,
  DATE(closes_at + INTERVAL 330 MINUTE - INTERVAL 1 MICROSECOND) AS closesOn,
  snapshot_generation AS snapshotGeneration,(SELECT capture_id FROM snapshot_import WHERE id=snapshot_generation) AS captureId,LOWER(status) AS status,lock_version AS revision,(${cycleOpenSql}) AS writable,
  JSON_UNQUOTE(JSON_EXTRACT(policy,'$.deactivatedAt')) AS deactivatedAt,
  JSON_EXTRACT(policy,'$.languages') AS languages${extra} FROM assessment_cycle`
async function readCycles(q, withQuestions = false) {
  const cycles = await q(
    (withQuestions ? cycleSelect(questionnaireColumn) : cycleSelect()) +
      ' ORDER BY AssessmentCycleID DESC',
  )
  const bindings =
    await q(`SELECT b.cycle_id,c.code,f.code AS source,v.version_no,b.version_id FROM cycle_framework b JOIN category c ON c.id=b.category_id
      JOIN framework f ON f.id=b.framework_id JOIN framework_version v ON v.id=b.version_id`)
  const organisationByCycle = new Map()
  if (withQuestions) {
    const rows = await q(`SELECT c.AssessmentCycleID, h.name AS captureName,
      COUNT(CASE WHEN cat.code='samithi' THEN 1 END) AS samithis,
      COUNT(CASE WHEN cat.code='bhajan-mandali' THEN 1 END) AS mandalis,
      COUNT(DISTINCT d.unit_id) AS districts, COUNT(DISTINCT st.unit_id) AS states
      FROM assessment_cycle c
      LEFT JOIN snapshot_import i ON i.id=c.snapshot_generation
      LEFT JOIN organisation_capture h ON h.id=i.capture_id
      LEFT JOIN organisation_snapshot u ON u.AssessmentCycleID=c.AssessmentCycleID AND u.selected=1
        AND u.category_id IS NOT NULL AND (u.level_kind='unit' OR u.level_kind IS NULL)
        AND (c.status<>'DRAFT' OR c.snapshot_generation IS NULL OR
          (COALESCE(u.operational,1)=1 AND EXISTS (SELECT 1 FROM cycle_framework b
            WHERE b.cycle_id=c.AssessmentCycleID AND b.category_id=u.category_id)))
      LEFT JOIN category cat ON cat.id=u.category_id
      LEFT JOIN organisation_snapshot d ON d.AssessmentCycleID=u.AssessmentCycleID
        AND d.AdminLevelID=u.ParentAdminLevelID AND d.LocaleID=u.ParentLocaleID
      LEFT JOIN organisation_snapshot st ON st.AssessmentCycleID=d.AssessmentCycleID
        AND st.AdminLevelID=d.ParentAdminLevelID AND st.LocaleID=d.ParentLocaleID
      GROUP BY c.AssessmentCycleID,h.name`)
    for (const { AssessmentCycleID, ...summary } of rows)
      organisationByCycle.set(AssessmentCycleID, { ...summary, participants: 0 })
    // Cycles for districts, states or the national body count the bodies they cover.
    for (const { AssessmentCycleID, participants } of await q(`SELECT s.AssessmentCycleID,COUNT(*) AS participants
      FROM organisation_snapshot s JOIN assessment_cycle c ON c.AssessmentCycleID=s.AssessmentCycleID
      JOIN cycle_framework b ON b.cycle_id=s.AssessmentCycleID AND b.category_id=s.category_id
      JOIN category cat ON cat.id=s.category_id AND ${participantSql('s', 'cat')}
      WHERE s.selected=1 AND s.level_kind IN (${levelCodesSql}) AND (c.status<>'DRAFT' OR COALESCE(s.operational,1)=1)
      GROUP BY s.AssessmentCycleID`))
      if (organisationByCycle.has(AssessmentCycleID))
        organisationByCycle.get(AssessmentCycleID).participants = Number(participants)
  }
  const byVersion = new Map()
  if (withQuestions && bindings.length) {
    // Fetch only the index of active questions once per bound edition.
    const versions = [...new Set(bindings.map((b) => b.version_id))]
    const rows = await q(
      `SELECT d.version_id,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code) AS question,
        s.entity_id AS sectionId,COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.definition,'$.label.en')),e.content,sm.code) AS section
       FROM version_definition d JOIN master_entity m ON m.id=d.entity_id AND m.entity_type='QUESTION'
       JOIN version_definition s ON s.version_id=d.version_id AND s.entity_id=d.parent_entity_id
       JOIN master_entity sm ON sm.id=s.entity_id JOIN framework_version v ON v.id=d.version_id
       LEFT JOIN translation_key k ON k.code=JSON_UNQUOTE(JSON_EXTRACT(s.definition,'$.label.translationKey'))
       LEFT JOIN translation_entry e ON e.key_id=k.id AND e.release_id=v.translation_release_id AND e.locale_code='en'
       WHERE d.version_id IN (${versions.map(() => '?').join(',')}) AND d.active=1 AND d.applicable=1 AND s.active=1 AND s.applicable=1
       ORDER BY s.display_order,s.entity_id`,
      versions,
    )
    for (const row of rows) {
      if (!byVersion.has(row.version_id)) byVersion.set(row.version_id, [])
      byVersion.get(row.version_id).push(row)
    }
  }
  // Cycles whose question assessment has started need a confirmation to change.
  const assessed = new Set(
    withQuestions
      ? (
          await q(`SELECT DISTINCT a.cycle_id FROM evaluation_run e JOIN assessment_revision r ON r.id=e.revision_id
          JOIN assessment a ON a.id=r.assessment_id WHERE e.engine_version='question-assessment-v1'`)
        ).map((r) => r.cycle_id)
      : [],
  )
  // How far each closed cycle's assessment and gradation have gone.
  const progress = withQuestions ? await cycleProgress(q, cycles.map((c) => c.AssessmentCycleID)) : new Map()
  // Whether their pillar and overall grades are draft or final.
  const finality = await gradeFinality(q, [...progress.keys()])
  return Promise.all(cycles.map(
    async ({ AssessmentCycleID, questionnaire: stored, ...cycle }) => {
      const categories = bindings.filter(
        (b) => b.cycle_id === AssessmentCycleID,
      )
      const questionnaire = withQuestions ? await cycleQuestionRules(q,AssessmentCycleID,json(stored) || {}) : {}
      return {
        ...cycle,
        level: bindingLevel(categories.map((b) => b.code)),
        writable: Boolean(cycle.writable),
        deactivated: Boolean(cycle.deactivatedAt),
        // The cycle's own language list, or null to use the portal-wide one.
        languages: json(cycle.languages) || null,
        bindings: Object.fromEntries(
          categories.map((b) => [b.code, b.version_no]),
        ),
        bindingSources: Object.fromEntries(
          categories.map((b) => [b.code, b.source]),
        ),
        ...(withQuestions && {
          questionnaire,
          assessmentStarted: assessed.has(AssessmentCycleID),
          progress: progress.get(AssessmentCycleID) || null,
          finality: finality.get(AssessmentCycleID) || null,
          organisationCoverage: organisationByCycle.get(AssessmentCycleID),
          coverage: Object.fromEntries(
            categories.map((b) => {
              const sections = new Map()
              for (const { sectionId, section, question } of byVersion.get(
                b.version_id,
              ) || []) {
                if (!sections.has(sectionId))
                  sections.set(sectionId, { section, total: 0, included: 0 })
                const summary = sections.get(sectionId)
                summary.total++
                if (!questionnaire[b.code]?.[question]?.excluded)
                  summary.included++
              }
              return [b.code, [...sections.values()]]
            }),
          ),
        }),
      }
    },
  ))
}
export const listCycles = (withQuestions = false) =>
  transaction((q) => readCycles(q, withQuestions), true)
function fail(status, msg) {
  throw Object.assign(Error(msg), { status })
}
export async function saveCycle(value, actor, creationId = randomUUID(), hooks = {}) {
  if (
    !value ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.trim().length > 160
  )
    fail(400, 'Enter a cycle name of up to 160 characters.')
  const { dateFrom, dateTo, opensOn, closesOn, status, bindings } = value
  if (!['draft', 'open', 'closed'].includes(status))
    fail(400, 'Choose a cycle status.')
  const initial = value.id === 'initial'
  if (
    !initial &&
    (!bindings ||
      typeof bindings !== 'object' ||
      Array.isArray(bindings) ||
      !Object.keys(bindings).length ||
      Object.values(bindings).some((v) => !Number.isSafeInteger(v) || v < 1))
  )
    fail(400, 'Choose at least one category and a published version.')
  // A cycle assesses one admin level: Samithis and Bhajan Mandalis, or districts, states or the national body.
  const level = initial ? 'unit' : bindingLevel(Object.keys(bindings))
  if (!initial && Object.keys(bindings).some((code) => levelOf(code) !== level))
    fail(400, 'A cycle assesses one admin level. Choose categories of the same level.')
  const id = value.id || creationId
  const result = await transaction(async (q) => {
    // Serialize calendar changes, including the first booking of an empty period.
    const [master] = await q(
      'SELECT id FROM framework WHERE code=? FOR UPDATE',
      [masterFrameworkId],
    )
    if (!master)
      fail(
        400,
        'Create the master framework before scheduling an assessment cycle.',
      )
    const [old] = value.id
      ? await q(
          cycleSelect(questionnaireColumn) + ' WHERE source_code=? FOR UPDATE',
          [id],
        )
      : []
    if (value.id && !old) fail(404, 'Cycle was not found.')
    if (old && value.revision !== old.revision)
      fail(
        409,
        'The cycle was edited in another session. Refresh and try again.',
      )
    if ((!old || old.status === 'draft') && status !== 'draft')
      fail(
        400,
        'Save the draft and open it from Organisational snapshot after confirming coverage.',
      )
    if (
      old &&
      ['closed', 'archived'].includes(old.status) &&
      status !== old.status
    )
      fail(400, 'A completed assessment cycle cannot be reopened.')
    // The snapshot's coverage was chosen for the cycle's level, so the level stays once it exists.
    if (old?.snapshotGeneration && !initial) {
      const [current] = await q(`SELECT ${cycleLevelSql('?')} AS level`, [old.AssessmentCycleID])
      if (current.level !== level)
        fail(400, 'The admin level is fixed once an organisational snapshot is linked to the cycle.')
    }
    // Reporting periods may overlap, within a level or across levels; the cycle editor and
    // Open cycle warn about an overlap within the level.
    const issue = cycleDateIssue(value, old, [])
    if (issue) fail(400, issue)
    if (
      old &&
      old.status !== 'draft' &&
      (status === 'draft' || dateFrom !== old.dateFrom || dateTo !== old.dateTo)
    )
      fail(400, 'The reference period is fixed once a cycle has opened.')
    if (old && old.status !== 'draft' && !initial) {
      const existing = await q(
        `SELECT c.code,v.version_no FROM cycle_framework b JOIN category c ON c.id=b.category_id
        JOIN framework_version v ON v.id=b.version_id WHERE b.cycle_id=?`,
        [old.AssessmentCycleID],
      )
      if (
        existing.length !== Object.keys(bindings).length ||
        existing.some((r) => bindings[r.code] !== r.version_no)
      )
        fail(400, 'The published versions are fixed once a cycle has opened.')
    }
    const previous = old ? await cycleQuestionRules(q,old.AssessmentCycleID,json(old.questionnaire) || {}) : {}
    const rules =
      value.questionnaire === undefined ? previous : value.questionnaire
    if (
      !object(rules) ||
      Object.keys(rules).some((code) => !Object.hasOwn(bindings || {}, code))
    )
      fail(400, 'Cycle questions must belong to an included category.')
    const changedRules = !isDeepStrictEqual(rules, previous)
    if (hooks.authorise) {
      // Cycle details and settings need the cycle permission; assessment criteria need their own.
      const needs = cycleQuestionNeeds(previous, rules)
      let detailsChanged = !old
      if (old) {
        const current = initial
          ? []
          : await q(
              `SELECT c.code,v.version_no AS version,f.code AS source FROM cycle_framework b JOIN category c ON c.id=b.category_id
              JOIN framework f ON f.id=b.framework_id JOIN framework_version v ON v.id=b.version_id WHERE b.cycle_id=?`,
              [old.AssessmentCycleID],
            )
        detailsChanged =
          value.name.trim() !== old.name ||
          dateFrom !== old.dateFrom ||
          dateTo !== old.dateTo ||
          (opensOn || null) !== old.opensOn ||
          (closesOn || null) !== old.closesOn ||
          status !== old.status ||
          (!initial &&
            (current.length !== Object.keys(bindings).length ||
              current.some(
                (r) =>
                  bindings[r.code] !== r.version ||
                  (value.bindingSources?.[r.code] || levelMaster(levelOf(r.code))) !== r.source,
              )))
      }
      if (detailsChanged) needs.add('cycles')
      hooks.authorise(needs)
    }
    if (changedRules && (initial || old?.status === 'archived'))
      fail(400, 'Cycle questions and settings are fixed for this cycle.')
    // Questions, settings and criteria of an opened cycle may change within its
    // pinned versions. Once assessment has run, the change must be confirmed.
    const liveChange = changedRules && !initial && Boolean(old) && old.status !== 'draft'
    let bound = [],
      started = false
    if (liveChange) {
      bound = await q(
        `SELECT v.*,c.code AS category_code,b.category_id AS bound_category FROM cycle_framework b
        JOIN category c ON c.id=b.category_id JOIN framework_version v ON v.id=b.version_id WHERE b.cycle_id=?`,
        [old.AssessmentCycleID],
      )
      for (const b of bound) {
        b.master = await readCatalog(q, b)
        if (Object.hasOwn(rules, b.category_code))
          validateCycleQuestions(b.master, rules[b.category_code], true)
      }
      // A completed cycle takes no more answers, so it cannot gain questions.
      if ([old.status, status].includes('closed')) {
        const included = (set) =>
          new Set(bound.flatMap((b) =>
            cycleQuestions(applyCycleQuestions(b.master, set[b.category_code]))
              .map((x) => b.category_code + ':' + x.id)))
        const before = included(previous)
        if ([...included(rules)].some((x) => !before.has(x)))
          fail(400, 'Questions cannot be added to a completed assessment cycle. You can still switch questions off and change their settings.')
      }
      started = await cycleAssessmentStarted(q, old.AssessmentCycleID)
      if (started && value.confirmRerun !== true)
        throw Object.assign(
          Error(
            'Question assessment has already run for this cycle. Confirm that its results will be replaced and the assessment run again.',
          ),
          { status: 409, rerunRequired: true },
        )
    }
    const dates = [
      value.name.trim(),
      dateFrom,
      dateTo,
      opensOn || null,
      closesOn || null,
      status.toUpperCase(),
    ]
    const fields = `name=?,reference_start=?,reference_end=?,opens_at=DATE_SUB(CAST(? AS DATE),INTERVAL 330 MINUTE),
      closes_at=DATE_ADD(CAST(? AS DATE),INTERVAL 1110 MINUTE),status=?`
    let cycle = old?.AssessmentCycleID
    if (old)
      await q(
        'UPDATE assessment_cycle SET ' +
          fields +
          ",policy=JSON_SET(policy,'$.questionnaire',JSON_EXTRACT(?,'$')),lock_version=lock_version+1 WHERE AssessmentCycleID=?",
        [...dates, JSON.stringify(withoutAssessmentRules(rules)), cycle],
      )
    else
      cycle = (
        await q(
          'INSERT INTO assessment_cycle SET ' +
            fields +
            ",policy=?,source_code=?,timezone='Asia/Kolkata'",
          [...dates, JSON.stringify({ questionnaire: withoutAssessmentRules(rules) }), id],
        )
      ).insertId
    let questionChange
    if (liveChange) {
      const superseded = started
        ? await supersedeCycleAssessment(q, old.AssessmentCycleID)
        : 0
      await syncCycleSettings(q, old.AssessmentCycleID, bound, rules)
      const reopen = hooks.reopenAffected
        ? await hooks.reopenAffected(q, {
            cycleId: id,
            writable: Boolean(old.writable),
            bound,
            before: previous,
            after: rules,
          })
        : { reopened: 0, waiting: 0, held: [] }
      questionChange = { superseded, ...reopen }
      await q(
        `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
        SELECT id,'Changed questions and settings','CYCLE',?,? FROM app_user WHERE external_subject=?`,
        [
          id,
          [
            started ? superseded + ' question assessment runs superseded; run the assessment again' : 'Assessment not started',
            reopen.reopened + ' submissions reopened',
            ...(reopen.waiting ? [reopen.waiting + ' submissions need answers after the close date is extended'] : []),
            ...(reopen.held?.length ? [reopen.held.length + ' submissions have new questions and wait to be reopened: ' + reopen.held.join(', ')] : []),
          ].join(' · ').slice(0, 512),
          actor,
        ],
      )
    }
    if (!initial && (!old || old.status === 'draft')) {
      const existing = old
        ? await q(
            'SELECT c.code,f.code AS source FROM cycle_framework b JOIN category c ON c.id=b.category_id JOIN framework f ON f.id=b.framework_id WHERE b.cycle_id=?',
            [cycle],
          )
        : []
      await q('DELETE FROM cycle_answer_options WHERE cycle_id=?',[cycle])
      await q('DELETE FROM question_assessment_rule WHERE cycle_id=?',[cycle])
      await q('DELETE FROM cycle_framework WHERE cycle_id=?', [cycle])
      for (const [code, v] of Object.entries(bindings)) {
        // Existing drafts can retain a legacy binding or switch to the master of the cycle's level.
        const master = levelMaster(level)
        const source = value.bindingSources?.[code] || master
        if (
          source !== master &&
          !existing.some((b) => b.code === code && b.source === source)
        )
          fail(400, 'Choose a published master version.')
        const [version] = await q(
          `SELECT v.*,c.id AS category_id FROM framework f JOIN framework_version v ON v.framework_id=f.id JOIN category c ON c.code=?
          WHERE f.code=? AND v.version_no=? AND v.status IN ('PUBLISHED','ARCHIVED')`,
          [code, source, v],
        )
        if (!version)
          fail(400, 'Select an existing published framework version.')
        if (Object.hasOwn(rules, code))
          validateCycleQuestions(
            await readCatalog(q, version),
            rules[code],
            status !== 'draft',
          )
        for (const [question, entry] of Object.entries(rules[code] || {})) {
          if (!entry.settings?.assessmentRule && !entry.answerOptions) continue
          const [entity] = await q("SELECT m.id FROM master_entity m JOIN version_definition d ON d.entity_id=m.id WHERE d.version_id=? AND m.entity_type='QUESTION' AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code)=?",[version.id,question])
          if (entry.answerOptions && Object.keys(entry.answerOptions).length) await q(
            'INSERT INTO cycle_answer_options(cycle_id,category_id,version_id,question_id,allow_unknown,allow_not_applicable) VALUES (?,?,?,?,?,?)',
            [cycle,version.category_id,version.id,entity.id,entry.answerOptions.unknown ?? null,entry.answerOptions.applicable ?? null])
          if (entry.settings?.assessmentRule) await writeQuestionRule(q,version.id,entity.id,entry.settings.assessmentRule,cycle,version.category_id)
        }
        await q(
          'INSERT INTO cycle_framework (cycle_id,framework_id,category_id,version_id) VALUES (?,?,?,?)',
          [cycle, version.framework_id, version.category_id, version.id],
        )
      }
      // A category taken out of a draft cycle takes its own gradation rules with it.
      await q(
        'DELETE FROM grade_config WHERE cycle_id=? AND category_id NOT IN (SELECT category_id FROM cycle_framework WHERE cycle_id=?)',
        [cycle, cycle],
      )
    }
    if (old?.status === 'draft')
      await q(
        'UPDATE assessment_cycle SET coverage_confirmed_at=NULL WHERE AssessmentCycleID=?',
        [cycle],
      )
    const action = old ? 'Updated assessment cycle' : 'Created assessment cycle'
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,?,'CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        action,
        id,
        value.name.trim() +
          ' · ' +
          cycleStatusLabel(status) +
          ' · ' +
          dateFrom +
          ' – ' +
          dateTo,
        actor,
      ],
    )
    const cycles = await readCycles(q, true)
    const [auditEvent] = await q(
      cycleAuditSelect + ' ORDER BY e.id DESC LIMIT 1',
      [id],
    )
    return { id, cycles, auditEvent, ...(questionChange && { questionChange }) }
  })
  if (!value.id && value.deferSnapshot !== true) {
    try {
      if (value.reviewSnapshot === true) {
        const cycle = result.cycles.find((c) => c.id === id)
        Object.assign(result, await prepareCapture(actor, id, cycle.revision))
      } else {
        await generateOrganisationSnapshot(id, actor)
        result.cycles = await listCycles(true)
      }
    } catch (error) {
      result.snapshotIssue = error.status
        ? error.message
        : 'Snapshot generation failed. Retry in Organisational snapshot.'
    }
  }
  return result
}

const questionEntitySql = `SELECT m.id FROM master_entity m JOIN version_definition d ON d.entity_id=m.id
  WHERE d.version_id=? AND m.entity_type='QUESTION' AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(d.definition,'$.id')),m.code)=?`

// Answer options and assessment rules of an opened cycle. Rules are replaced in
// place, so stored results keep a valid link to the rule they were assessed with.
async function syncCycleSettings(q, cycle, bound, rules) {
  await q('DELETE FROM cycle_answer_options WHERE cycle_id=?', [cycle])
  for (const b of bound) {
    const desired = new Map()
    for (const [question, entry] of Object.entries(rules[b.category_code] || {})) {
      if (!entry.settings?.assessmentRule && !entry.answerOptions) continue
      const [entity] = await q(questionEntitySql, [b.id, question])
      if (!entity) fail(400, 'A cycle setting refers to a question outside its version.')
      if (entry.answerOptions && Object.keys(entry.answerOptions).length)
        await q(
          'INSERT INTO cycle_answer_options(cycle_id,category_id,version_id,question_id,allow_unknown,allow_not_applicable) VALUES (?,?,?,?,?,?)',
          [cycle, b.bound_category, b.id, entity.id, entry.answerOptions.unknown ?? null, entry.answerOptions.applicable ?? null],
        )
      if (entry.settings?.assessmentRule) desired.set(entity.id, entry.settings.assessmentRule)
    }
    const existing = await q(
      'SELECT id,question_id FROM question_assessment_rule WHERE cycle_id=? AND category_id=? AND version_id=?',
      [cycle, b.bound_category, b.id],
    )
    for (const row of existing) {
      const rule = desired.get(row.question_id)
      desired.delete(row.question_id)
      if (rule) await replaceQuestionRule(q, row.id, rule)
      else {
        // Only results of superseded runs can still refer to a removed cycle rule.
        await q('UPDATE question_assessment_result SET rule_id=NULL WHERE rule_id=?', [row.id])
        await q('DELETE FROM question_assessment_rule WHERE id=?', [row.id])
      }
    }
    for (const [entity, rule] of desired)
      await writeQuestionRule(q, b.id, entity, rule, cycle, b.bound_category)
  }
}

// A later close date keeps every submission already made valid, so an open
// cycle can be extended on its own, without reopening the full cycle editor.
export async function extendCycleClose(value, actor) {
  const { id, revision, closesOn } = value || {}
  if (typeof id !== 'string' || !id) fail(400, 'Choose an assessment cycle.')
  if (typeof closesOn !== 'string' || !closesOn) fail(400, 'Enter the new close date.')
  const issue = cycleDateIssue({ closesOn }, null, [], firstFutureDate(), true)
  if (issue) fail(400, issue)
  return transaction(async (q) => {
    // Match the cycle editor's lock order.
    await q('SELECT id FROM framework WHERE code=? FOR UPDATE', [masterFrameworkId])
    const [old] = await q(cycleSelect() + ' WHERE source_code=? FOR UPDATE', [id])
    if (!old) fail(404, 'Cycle was not found.')
    if (old.revision !== revision)
      fail(409, 'The cycle was edited in another session. Refresh and try again.')
    if (old.status !== 'open')
      fail(409, 'Only an open assessment cycle can have its close date extended.')
    if (!old.closesOn) fail(409, 'This cycle has no close date to extend.')
    if (closesOn <= old.closesOn)
      fail(400, 'Choose a close date after ' + old.closesOn + '.')
    await q(
      'UPDATE assessment_cycle SET closes_at=DATE_ADD(CAST(? AS DATE),INTERVAL 1110 MINUTE),lock_version=lock_version+1 WHERE AssessmentCycleID=?',
      [closesOn, old.AssessmentCycleID],
    )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Extended close date','CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [id, old.name + ' · ' + old.closesOn + ' → ' + closesOn, actor],
    )
    const cycles = await readCycles(q, true)
    const [auditEvent] = await q(cycleAuditSelect + ' ORDER BY e.id DESC LIMIT 1', [id])
    return { id, cycles, auditEvent }
  })
}

// Deactivation keeps the cycle's status, coverage and submissions. While it is
// deactivated the cycle accepts no submissions, and it is left out of question
// assessment and progress figures. Reactivation restores it unchanged.
export async function setCycleActive(value, actor) {
  const { id, revision, active } = value || {}
  if (typeof id !== 'string' || !id) fail(400, 'Choose an assessment cycle.')
  if (typeof active !== 'boolean') fail(400, 'Choose whether to deactivate or reactivate the cycle.')
  return transaction(async (q) => {
    // Match the cycle editor's lock order.
    await q('SELECT id FROM framework WHERE code=? FOR UPDATE', [masterFrameworkId])
    const [old] = await q(cycleSelect() + ' WHERE source_code=? FOR UPDATE', [id])
    if (!old) fail(404, 'Cycle was not found.')
    if (old.revision !== revision)
      fail(409, 'The cycle was edited in another session. Refresh and try again.')
    if (id === 'initial' || old.status === 'draft')
      fail(409, 'Only an opened assessment cycle can be deactivated.')
    if (Boolean(old.deactivatedAt) !== active)
      fail(409, active ? 'This assessment cycle is already active.' : 'This assessment cycle is already deactivated.')
    await q(
      active
        ? "UPDATE assessment_cycle SET policy=JSON_REMOVE(policy,'$.deactivatedAt'),lock_version=lock_version+1 WHERE AssessmentCycleID=?"
        : "UPDATE assessment_cycle SET policy=JSON_SET(policy,'$.deactivatedAt',DATE_FORMAT(UTC_TIMESTAMP(6),'%Y-%m-%dT%H:%i:%s.%fZ')),lock_version=lock_version+1 WHERE AssessmentCycleID=?",
      [old.AssessmentCycleID],
    )
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,?,'CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        active ? 'Reactivated assessment cycle' : 'Deactivated assessment cycle',
        id,
        old.name + ' · ' + cycleStatusLabel(old.status),
        actor,
      ],
    )
    const cycles = await readCycles(q, true)
    const [auditEvent] = await q(cycleAuditSelect + ' ORDER BY e.id DESC LIMIT 1', [id])
    return { id, cycles, auditEvent }
  })
}

// The languages a cycle's convenors and office bearers can choose. The cycle's own list
// replaces the portal-wide one; null returns to it. It can change at any time before the
// cycle is archived, and affects only what respondents are offered.
export async function setCycleLanguages(value, actor) {
  const { id, revision, languages } = value || {}
  if (typeof id !== 'string' || !id) fail(400, 'Choose an assessment cycle.')
  const issue = cycleLanguagesError(languages)
  if (issue) fail(400, issue)
  return transaction(async (q) => {
    // Match the cycle editor's lock order.
    await q('SELECT id FROM framework WHERE code=? FOR UPDATE', [masterFrameworkId])
    const [old] = await q(cycleSelect() + ' WHERE source_code=? FOR UPDATE', [id])
    if (!old) fail(404, 'Cycle was not found.')
    if (old.revision !== revision)
      fail(409, 'The cycle was edited in another session. Refresh and try again.')
    if (old.status === 'archived') fail(409, 'An archived cycle keeps its languages.')
    if (isDeepStrictEqual(json(old.languages) || null, languages))
      fail(400, 'The languages are unchanged.')
    await q(
      languages
        ? "UPDATE assessment_cycle SET policy=JSON_SET(policy,'$.languages',JSON_EXTRACT(?,'$')),lock_version=lock_version+1 WHERE AssessmentCycleID=?"
        : "UPDATE assessment_cycle SET policy=JSON_REMOVE(policy,'$.languages'),lock_version=lock_version+1 WHERE AssessmentCycleID=?",
      languages ? [JSON.stringify(languages), old.AssessmentCycleID] : [old.AssessmentCycleID],
    )
    const names = (on) => regionalLanguages.filter((l) => Boolean(languages[l.id]) === on).map((l) => l.english).join(', ')
    await q(
      `INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail)
      SELECT id,'Changed cycle languages','CYCLE',?,? FROM app_user WHERE external_subject=?`,
      [
        id,
        (old.name + ' · ' + (languages
          ? 'Languages in this cycle: English' + (names(true) ? ', ' + names(true) : '') + ' · Not available: ' + (names(false) || 'none')
          : 'Languages follow the portal settings')).slice(0, 512),
        actor,
      ],
    )
    const cycles = await readCycles(q, true)
    const [auditEvent] = await q(cycleAuditSelect + ' ORDER BY e.id DESC LIMIT 1', [id])
    return { id, cycles, auditEvent }
  })
}

// Before languages are offered in a cycle: the phrases each lacks, and the translations
// waiting for approval, in the questions each category of the cycle uses.
export function cycleLanguageGaps(value) {
  const { id, locales } = value || {}
  if (typeof id !== 'string' || !id) fail(400, 'Choose an assessment cycle.')
  if (!Array.isArray(locales) || !locales.length || new Set(locales).size !== locales.length ||
      locales.some((l) => !regionalLanguages.some((r) => r.id === l)))
    fail(400, 'Choose regional languages.')
  return transaction(async (q) => {
    const [cycle] = await q(
      "SELECT AssessmentCycleID AS id,JSON_EXTRACT(policy,'$.questionnaire') AS questionnaire FROM assessment_cycle WHERE source_code=?",
      [id],
    )
    if (!cycle) fail(404, 'Cycle was not found.')
    const rules = json(cycle.questionnaire) || {}
    const bound = await q(
      `SELECT c.code,COALESCE((SELECT x.portal_label FROM framework x WHERE x.category_id=c.id ORDER BY x.id LIMIT 1),c.code) AS name,
      v.* FROM cycle_framework b JOIN category c ON c.id=b.category_id JOIN framework_version v ON v.id=b.version_id
      WHERE b.cycle_id=? ORDER BY c.code`,
      [cycle.id],
    )
    const gaps = Object.fromEntries(locales.map((l) => [l, []]))
    for (const version of bound) {
      const catalog = applyCycleQuestions(await readCatalog(q, version), rules[version.code])
      for (const locale of locales) {
        const packs = await languagePacks(q, locale, version.translation_release_id)
        const counts = languageGaps(catalog, packs, locale)
        if (counts.missing || counts.unapproved)
          gaps[locale].push({ framework: version.name, version: version.version_no, ...counts })
      }
    }
    return { gaps }
  }, true)
}

const cycleAuditSelect = `SELECT u.external_subject AS actor,e.action_code AS action,
    COALESCE(e.operation_detail, JSON_UNQUOTE(JSON_EXTRACT(details,'$.detail'))) AS detail,DATE_FORMAT(e.created_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS created_at
    FROM audit_event e JOIN app_user u ON u.id=e.actor_id WHERE object_type='CYCLE' AND object_id=?`
export async function cycleAudit(id) {
  return query(cycleAuditSelect + ' ORDER BY e.id DESC', [id])
}
