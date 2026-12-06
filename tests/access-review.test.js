import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { isolatedDatabase, seedPortal } from './mysql.js'
import { query } from '../server/database.js'
import { reviewMember, saiWorkspace } from '../server/sai-workspace.js'

await isolatedDatabase()
await seedPortal()

test('sample cycles separate locales, retain progress across rounds and preserve edits on reseed', async () => {
  const seed = () =>
    execFileSync(process.execPath, ['scripts/seed-access-review.js'], {
      stdio: 'pipe',
    })
  const review = (id, body = {}) =>
    saiWorkspace(
      reviewMember('DEMO' + id),
      { action: 'state', ...body },
      { review: true },
    )
  await query(
    "UPDATE organisation_service SET source_mode='sample' WHERE service_code='hierarchy'",
  )
  seed()
  const national = await review(106)
  assert.equal(national.submissions.length, 7)
  assert.equal(new Set(national.submissions.map((r) => r.state.id)).size, 2)
  assert.equal((await review(105)).submissions.length, 5)
  const kolkata = await review(104)
  assert.equal(kolkata.submissions.length, 4)
  const bengaluru = await review(102, { accessMode: 'viewer' })
  assert.deepEqual(
    bengaluru.submissions.map((r) => r.cycleName),
    ['Access review · 2025', 'Access review · 2024'],
  )
  const counts = []
  for (const r of bengaluru.submissions) {
    const detail = await review(102, {
      accessMode: 'viewer',
      action: 'submissionDetail',
      assessmentId: r.assessmentId,
    })
    counts.push(detail.record.answers['MP-01'])
  }
  assert.deepEqual(counts, [53, 41])
  await assert.rejects(
    review(104, {
      action: 'submissionDetail',
      assessmentId: bengaluru.submissions[0].assessmentId,
    }),
    { status: 404 },
  )
  const cycleId = 'sai-access-review-2025'
  const draft = await review(103, { cycleId })
  assert.equal(draft.assessment.has_submitted, false)
  await review(103, {
    action: 'answer',
    cycleId,
    id: 'MP-02',
    value: 17,
    revision: draft.assessment.revision,
  })
  seed()
  const retained = await review(103, { cycleId })
  assert.equal(retained.assessment.answers['MP-02'], 17)
  assert.equal((await review(106)).submissions.length, 7)
})

test('independent grants follow each typed assignment and locale across forms, tracker, detail and exports', async () => {
  const { manageSaiAccess } = await import('../server/sai-access.js')
  const admin = { phone: '9000000109', rights: ['users'] }
  const manage = (action, fields = {}) =>
    manageSaiAccess(admin, { action, ...fields })
  const { entries } = await manage('accessCatalogue', {
    scopeKind: 'district',
    reviewOnly: true,
  })
  assert.deepEqual(
    new Set(entries.map((a) => a.sourceType)),
    new Set(['designation', 'customRole']),
  )
  assert.deepEqual(
    entries.map((r) => r.sourceId),
    [101, 102, 103, 104, 105, 201, 202, 203],
  )
  const base = {
    name: 'Unit access',
    scopeKind: 'unit',
    assignments: [],
    canFill: true,
    canView: false,
    active: true,
    reviewOnly: true,
  }
  for (const scopeKind of ['national', 'state', 'district']) {
    const { entries } = await manage('accessCatalogue', {
      scopeKind,
      reviewOnly: true,
    })
    await assert.rejects(
      manage('saveAccessRule', {
        item: { ...base, scopeKind, assignments: entries },
      }),
      { status: 400 },
    )
  }
  const unitRule = {
    ...base,
    assignments: (
      await manage('accessCatalogue', { scopeKind: 'unit', reviewOnly: true })
    ).entries,
  }
  for (const value of [true, false])
    await assert.rejects(
      manage('saveAccessRule', {
        item: { ...unitRule, canFill: value, canView: value },
      }),
      { status: 400 },
    )
  await assert.rejects(
    manage('saveAccessRule', {
      item: {
        ...unitRule,
        assignments: [{ sourceType: 'customRole', sourceId: 202 }],
      },
    }),
    { status: 400 },
  )
  const seed = (await manage('accessConfiguration')).rules.find(
    (r) => r.name === 'Review convenor',
  )
  await assert.rejects(
    manage('saveAccessRule', {
      item: { ...unitRule, canFill: false, canView: true },
    }),
    { status: 409 },
  )
  await manage('deactivateAccessRule', {
    item: { id: seed.id, revision: seed.revision, active: false },
  })
  let config = await manage('saveAccessRule', { item: unitRule })
  let rule = config.rules.find((r) => r.name === unitRule.name)
  const member = reviewMember('DEMO104')
  member.assignments = [
    { sourceType: 'designation', sourceId: 101, key: 'sc:4:4912' },
    { sourceType: 'customRole', sourceId: 501, key: 'sc:2:19' },
  ]
  const request = (action, fields = {}) =>
    saiWorkspace(member, { action, ...fields }, { review: true })
  assert.deepEqual(
    (await request('state')).accessModes.map((m) => m.id),
    ['viewer', 'sc:4:4912'],
  )
  const cycleId = 'sai-access-review-2025'
  const viewer = { accessMode: 'viewer', cycleId }
  const { tracker } = await request('submissionTracker', viewer)
  assert.equal(tracker.length, 3)
  assert.ok(tracker.every((r) => r.state.name === 'West Bengal'))
  assert.equal((await request('dashboard', viewer)).submitted, 2)
  assert.deepEqual((await request('exportReport', viewer)).records, tracker)
  const draft = tracker.find((r) => !r.submittedAt)
  assert.ok(draft && !Object.hasOwn(draft, 'answers'))
  await assert.rejects(
    request('submissionDetail', {
      ...viewer,
      assessmentId: draft.assessmentId,
    }),
    { status: 404 },
  )
  await assert.rejects(
    request('answer', { ...viewer, id: 'MP-02', value: 5 }),
    { status: 403 },
  )
  await assert.rejects(request('state', { accessMode: draft.unit.id }), {
    status: 403,
  })
  const bengaluru = await request('state', { accessMode: 'sc:4:4912', cycleId })
  assert.equal(bengaluru.assessment.unit.samithi, 'Malleswaram Samithi')
  const other = (
    await query(
      "SELECT a.id FROM assessment a JOIN unit_crosswalk x ON x.unit_id=a.unit_id WHERE x.source_key='review:4:4912' LIMIT 1",
    )
  )[0]
  await assert.rejects(
    request('submissionDetail', { ...viewer, assessmentId: other.id }),
    { status: 404 },
  )
  config = await manage('saveAccessRule', {
    item: { ...rule, canFill: false, canView: true, active: true },
  })
  rule = config.rules.find((r) => r.id === rule.id)
  assert.equal((await request('submissionTracker', viewer)).tracker.length, 4)
  config = await manage('deactivateAccessRule', {
    item: { id: rule.id, revision: rule.revision, active: false },
  })
  assert.deepEqual(
    config.ruleHistory
      .filter((r) => Number(r.ruleId) === rule.id)
      .map((e) => e.action),
    ['Deactivated', 'Modified', 'Created'],
  )
  await assert.rejects(request('state', { accessMode: 'sc:4:4912', cycleId }), {
    status: 403,
  })
  assert.equal((await request('state')).tracker.length, 6)
  member.assignments = []
  await assert.rejects(
    request('state', {
      assignments: [
        { sourceType: 'customRole', sourceId: 501, key: 'sc:2:19' },
      ],
    }),
    { status: 403 },
  )
})

test('concurrent opposite unit grants cannot both become active', async () => {
  const { manageSaiAccess } = await import('../server/sai-access.js')
  const save = (canFill) =>
    manageSaiAccess(
      { phone: '9000000109', rights: ['users'] },
      {
        action: 'saveAccessRule',
        item: {
          name: 'Concurrent unit grant',
          scopeKind: 'unit',
          reviewOnly: true,
          assignments: [{ sourceType: 'designation', sourceId: 101 }],
          canFill,
          canView: !canFill,
          active: true,
        },
      },
    )
  const results = await Promise.allSettled([save(true), save(false)])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(results.find((r) => r.status === 'rejected').reason.status, 409)
})

test('older grants cannot authorize broad questionnaire entry or both permissions on one assignment', async () => {
  const { matchedScopes } = await import('../server/sai-access.js')
  const assignment = {
    sourceType: 'designation',
    sourceId: 41,
    key: 'test-node',
  }
  for (const kind of ['national', 'state', 'district', 'unit']) {
    const node = { kind, key: assignment.key }
    const rule = {
      active: true,
      scopeKind: kind,
      assignments: [assignment],
      canFill: true,
      canView: false,
    }
    const match = (rules) =>
      matchedScopes({ assignments: [assignment] }, rules, [node])
    assert.equal(match([rule]).respondent.length, kind === 'unit' ? 1 : 0)
    for (const rules of [
      [{ ...rule, canView: true }],
      [rule, { ...rule, canFill: false, canView: true }],
    ])
      assert.deepEqual(match(rules), { respondent: [], viewer: [node] })
  }
})

test('live catalogue uses provider level IDs and keeps designation and custom-role IDs distinct', async (t) => {
  const { manageSaiAccess, matchedScopes, accessRules } =
    await import('../server/sai-access.js')
  const { sourceFixture, useSource } = await import('./organisation-fixture.js')
  const { normaliseOrganisation } =
    await import('../server/organisation-source.js')
  const previousMode = process.env.SAICONNECT_ROLES_LIVE
  t.after(() => {
    if (previousMode === undefined) delete process.env.SAICONNECT_ROLES_LIVE
    else process.env.SAICONNECT_ROLES_LIVE = previousMode
  })
  process.env.SAICONNECT_ROLES_LIVE = 'true'
  const tree = sourceFixture()
  for (const row of tree.data) {
    if (row.AdminLevelName === 'District') row.AdminLevelID = 37
    if (row.ParentAdminLevelName === 'District') row.ParentAdminLevelID = 37
  }
  let level = 37
  useSource(t, async (url, options) => {
    if (url.pathname === '/api/v1/organisation/snapshot')
      return Response.json(tree)
    assert.equal(url.pathname, '/api/v1/access/roles')
    assert.equal(url.search, '?AdminLevelID=37')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.headers.Authorization, 'Bearer fixture-only')
    return Response.json({
      success: true,
      data: {
        AdminLevelID: level,
        AdminLevelName: 'District',
        Designations: [
          { DesignationID: 101, DesignationName: 'District President' },
        ],
        CustomRoles: [
          { CustomRoleID: 101, CustomRoleName: 'District coordinator' },
        ],
      },
    })
  })
  const admin = { phone: '9000000109', rights: ['users'] }
  const read = () =>
    manageSaiAccess(admin, {
      action: 'accessCatalogue',
      scopeKind: 'district',
      reviewOnly: false,
    })
  await assert.rejects(
    manageSaiAccess(admin, {
      action: 'accessCatalogue',
      scopeKind: 'district',
      reviewOnly: true,
    }),
    { status: 400 },
  )
  const { entries } = await read()
  assert.equal(entries.length, 2)
  const body = {
    name: 'District viewer',
    scopeKind: 'district',
    reviewOnly: false,
    canView: true,
    canFill: false,
    active: true,
    assignments: [{ ...entries[0], name: 'User-supplied name' }],
  }
  const result = await manageSaiAccess(admin, {
    action: 'saveAccessRule',
    item: body,
  })
  const rule = result.rules.find((r) => r.name === body.name)
  assert.equal(rule.assignments[0].name, 'District President')
  const rows = normaliseOrganisation(tree).rows
  const district = rows.find((r) => r.kind === 'district')
  const rules = await accessRules(false)
  assert.ok(rules.every((r) => !r.reviewOnly))
  const match = (a) =>
    matchedScopes({ assignments: [{ ...a, key: district.key }] }, rules, rows)
  assert.equal(match(entries[1]).viewer.length, 0)
  assert.equal(match(entries[0]).viewer[0].key, district.key)
  assert.equal(match(entries[0]).respondent.length, 0)
  level = 38
  await assert.rejects(read(), { status: 502 })
  await manageSaiAccess(admin, {
    action: 'deactivateAccessRule',
    item: { id: rule.id, revision: rule.revision, active: false },
  })
})

test('a delegated admin feature cannot grant access to unit submissions', async () => {
  const { manageSaiAccess } = await import('../server/sai-access.js')
  const admin = { phone: '9000000109', rights: ['users'] }
  const { roles } = await manageSaiAccess(admin, {
    action: 'saveAccessRole',
    item: { name: 'Reopen assessments', features: ['reopen', 'audit'] },
  })
  const role = roles.find((r) => r.name === 'Reopen assessments')
  const member = {
    saiId: 'SCTESTADMIN',
    phone: '9876543210',
    name: 'Review officer',
    memberId: '55',
    assignments: [],
  }
  await manageSaiAccess(admin, {
    action: 'saveAccessAdmin',
    item: {
      saiId: member.saiId,
      name: member.name,
      roleIds: [role.id],
      active: true,
    },
  })
  const cycleId = 'sai-access-review-2025'
  const request = (action, extra = {}) =>
    saiWorkspace(member, { action, accessMode: 'admin', cycleId, ...extra })
  const state = await request('state')
  assert.deepEqual(state.submissions, [])
  assert.ok(!('saiViewUnitIds' in state.profile))
  const [target] = await query(
    'SELECT a.id FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id WHERE c.source_code=? LIMIT 1',
    [cycleId],
  )
  await assert.rejects(
    request('reopenForm', {
      assessmentId: target.id,
      revision: 0,
      reason: 'Review',
    }),
    { status: 404 },
  )
  await assert.rejects(request('viewResponse', { phone: '9000000102' }), {
    status: 403,
  })
  await assert.rejects(request('exportReport'), { status: 403 })
  await assert.rejects(request('state', { accessMode: 'viewer' }), {
    status: 403,
  })
})
