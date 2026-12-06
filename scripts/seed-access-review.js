// Populate the shared sample organisation with two historical reporting rounds.
import assert from 'node:assert/strict'
import { close, connect, query, transaction } from '../server/database.js'
import { systemAdminPhone as actor } from '../server/access.js'
import {
  generateOrganisationSnapshot,
  snapshotAction,
} from '../server/organisation-snapshot.js'
import { reviewConvenors } from '../server/organisation-sample.js'
import { get, versionCatalog } from '../server/store.js'
import { newForm } from '../server/fixtures.js'
import { saveForm } from '../server/form-store.js'
import { listCycles, saveCycle } from '../server/cycles.js'
import { validateCycleQuestions } from '../server/cycle-questionnaire.js'
import {
  cycleQuestions,
  masterFrameworkId,
} from '../src/data/cycle-questionnaire.js'
import {
  applyCardEdit,
  assessmentSummary,
  bindSources,
  issue,
} from '../src/framework.js'

const scenarios = {
  3912: {
    established: 1985,
    enrolled: [32, 46],
    visitors: [11, 16],
    seva: [7, 12],
    circles: ['fortnightly', 'every-week'],
  },
  3913: {
    established: 2015,
    enrolled: [14, 19],
    visitors: [6, 9],
    seva: [3, 5],
    circles: ['monthly', 'fortnightly'],
  },
  3914: {
    established: 2004,
    enrolled: [21, 28],
    visitors: [8, 12],
    seva: [5, 7],
    circles: ['monthly', 'most-weeks'],
  },
  4912: {
    established: 1992,
    enrolled: [41, 53],
    visitors: [16, 21],
    seva: [9, 14],
    circles: ['most-weeks', 'every-week'],
  },
}

function answers(scenario, round) {
  return {
    'PR-ESTABLISHED': scenario.established,
    'FV-01a': scenario.circles[round],
    'MP-01': scenario.enrolled[round],
    'MP-02': scenario.visitors[round],
    'MP-07': scenario.seva[round],
  }
}

const marker = 'sai-access-review-v1'
const categories = ['samithi', 'bhajan-mandali']
const version = 1
async function historicalDraft(code, year, rules) {
  const from = year - 1 + '-12-01',
    to = year + '-11-30'
  // Historical fixture imports predate the scheduling UI's future-date window.
  // The same coverage, cycle opening, validation and submission storage apply.
  await transaction(async (q) => {
    const [published] = await q(
      `SELECT v.id, f.id AS framework FROM framework f JOIN framework_version v ON v.framework_id=f.id
      WHERE f.code=? AND v.version_no=? AND v.status IN ('PUBLISHED','ARCHIVED') FOR UPDATE`,
      [masterFrameworkId, version],
    )
    assert.ok(published, 'Published review framework is missing')
    const [existing] = await q(
      "SELECT JSON_UNQUOTE(JSON_EXTRACT(policy,'$.reviewSeed')) AS marker FROM assessment_cycle WHERE source_code=?",
      [code],
    )
    if (existing) {
      assert.equal(existing.marker, marker, 'Cycle code is already in use')
      return
    }
    assert.equal(
      (
        await q(
          'SELECT 1 FROM assessment_cycle WHERE reference_start<=? AND reference_end>=? LIMIT 1',
          [to, from],
        )
      ).length,
      0,
      'Review dates overlap an existing cycle',
    )
    const name = 'Access review · ' + year
    const inserted = await q(
      `INSERT INTO assessment_cycle(name,source_code,reference_start,reference_end,timezone,status,policy)
      VALUES (?,?,?,?,'Asia/Kolkata','DRAFT',?)`,
      [
        name,
        code,
        from,
        to,
        JSON.stringify({
          reviewSeed: marker,
          questionnaire: Object.fromEntries(categories.map((c) => [c, rules])),
        }),
      ],
    )
    for (const category of categories) {
      const linked = await q(
        'INSERT INTO cycle_framework(cycle_id,framework_id,version_id,category_id) SELECT ?,?,?,id FROM category WHERE code=?',
        [inserted.insertId, published.framework, published.id, category],
      )
      assert.equal(linked.affectedRows, 1)
    }
    await q(
      "INSERT INTO audit_event(actor_id,action_code,object_type,object_id,operation_detail) SELECT id,'Import review cycle','CYCLE',?,? FROM app_user WHERE external_subject=?",
      [code, name, actor],
    )
  })
}

async function seedRound(year, round, rules) {
  const code = 'sai-access-review-' + year
  await historicalDraft(code, year, rules)
  const action = (name, fields = {}) =>
    snapshotAction({ action: name, cycleId: code, ...fields }, actor)
  let cycle = (await listCycles()).find((c) => c.id === code)
  if (cycle.status === 'draft') {
    await generateOrganisationSnapshot(code, actor)
    let view = await action('organisationSnapshot')
    assert.equal(view.sourceMode, 'sample')
    const units = view.rows.filter(
      (r) => r.kind === 'unit' && scenarios[r.locale],
    )
    assert.equal(units.length, Object.keys(scenarios).length)
    const [capture] = await query(
      'SELECT name,details_revision AS revision,source_mode AS mode FROM organisation_capture WHERE id=?',
      [view.cycle.captureId],
    )
    assert.equal(capture.mode, 'sample')
    if (!capture.name)
      await snapshotAction(
        {
          action: 'updateCaptureDetails',
          captureId: view.cycle.captureId,
          detailsRevision: capture.revision,
          name: 'Access review · ' + year,
          description: 'Illustrative units in West Bengal and Karnataka.',
        },
        actor,
      )
    view = await action('saveCoverage', {
      revision: view.cycle.revision,
      units: units.map((u) => u.unitId),
    })
    view = await action('confirmCoverage', { revision: view.cycle.revision })
    await action('openCycle', { revision: view.cycle.revision })
    cycle = (await listCycles()).find((c) => c.id === code)
  }
  if (cycle.status === 'closed') return
  assert.equal(cycle.status, 'open')
  const participants = await query(
    `SELECT p.*,CAST(u.locale_id AS CHAR) AS locale FROM cycle_participant p
    JOIN organisation_capture_unit u ON u.capture_id=? AND u.unit_id=p.unitId JOIN organisation_capture h ON h.id=u.capture_id
    WHERE p.cycle_code=? AND h.source_mode='sample'`,
    [cycle.captureId, code],
  )
  assert.equal(participants.length, Object.keys(scenarios).length)
  const records = []
  for (const unit of participants) {
    const scenario = scenarios[unit.locale],
      phone = reviewConvenors.get(unit.locale)
    assert.ok(scenario && phone)
    const account = await get('account', phone)
    assert.ok(account?.active && account.role === 'convenor')
    const catalog = await versionCatalog(
      masterFrameworkId,
      version,
      code,
      unit.category,
    )
    catalog.period = { from: cycle.dateFrom, to: cycle.dateTo }
    const form = newForm(
      { ...unit, phone, name: account.name },
      version,
      catalog,
    )
    const bound = bindSources(catalog, form.source)
    const partial = round === 1 && unit.locale === '3914'
    const values = answers(scenario, round)
    const at = new Date().toISOString()
    for (const question of bound.questions) {
      if (partial && !['PR-ESTABLISHED', 'MP-01'].includes(question.id))
        continue
      const value = values[question.id]
      assert.equal(
        issue(question, value, form.source, form.answers, true),
        '',
        question.id,
      )
      applyCardEdit(
        form,
        bound,
        question,
        { action: 'answer', value },
        { actor: phone, at },
      )
    }
    const summary = assessmentSummary(bound, form)
    assert.equal(summary.items.length, Object.keys(values).length)
    assert.equal(summary.remaining.length > 0, partial)
    Object.assign(form, {
      cycleId: code,
      confirmations: { state: true, district: true, samithi: true },
      percent: summary.percent,
      has_submitted: !partial,
      submitted_at: partial ? null : at,
      submittedBy: partial ? null : account.name,
    })
    records.push({ form, unitId: unit.unitId })
  }
  await transaction(async (q) => {
    for (const { form, unitId } of records) {
      // Creation only. A retry preserves drafts edited or submitted by a reviewer.
      await saveForm(q, form, null, false, unitId)
    }
  })
  if (round === 0) {
    const [remaining] = await query(
      "SELECT COUNT(*) AS n FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id WHERE c.source_code=? AND a.status<>'SUBMITTED'",
      [code],
    )
    if (!remaining.n) await saveCycle({ ...cycle, status: 'closed' }, actor)
  }
}

const db = await connect()
try {
  const [[{ locked }]] = await db.execute(
    "SELECT GET_LOCK(SHA2(CONCAT(DATABASE(),'/seed-access-review'),256),0) AS locked",
  )
  assert.equal(locked, 1, 'Another access review seed is running')
  const [service] = await query(
    "SELECT source_mode AS mode FROM organisation_service WHERE service_code='hierarchy'",
  )
  assert.equal(
    service?.mode,
    'sample',
    'This seed requires the sample organisation',
  )
  assert.ok((await get('account', actor))?.active)
  const catalog = await versionCatalog(masterFrameworkId, version)
  const selected = Object.keys(answers(scenarios['3912'], 0))
  const available = cycleQuestions(catalog)
  assert.ok(selected.every((id) => available.some((q) => q.id === id)))
  const rules = Object.fromEntries(
    available
      .filter((q) => !selected.includes(q.id))
      .map((q) => [q.id, { excluded: true }]),
  )
  validateCycleQuestions(catalog, rules, true)
  await query(`INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only,review_seed_key)
    VALUES ('Review district coordinator','district',JSON_ARRAY(JSON_OBJECT('sourceType','customRole','sourceId',202,'name','District Reporting Coordinator')),0,1,1,1,'district-review-coordinator')
    ON DUPLICATE KEY UPDATE id=id`)
  for (const [round, year] of [2024, 2025].entries())
    await seedRound(year, round, rules)
  console.log(
    await query(`SELECT c.name,a.status,COUNT(*) AS units FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
    WHERE c.source_code IN ('sai-access-review-2024','sai-access-review-2025') GROUP BY c.name,a.status ORDER BY c.name,a.status`),
  )
} finally {
  await db.end()
  await close()
}
