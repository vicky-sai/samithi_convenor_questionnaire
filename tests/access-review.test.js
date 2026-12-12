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
      reviewMember(String(id)),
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
  const trackerRequest = { action: 'cycleTracker', cycleId, accessMode: 'viewer' }
  for (const [id, root, levels, required] of [
    [104, 'Kolkata', ['district'], 2],
    [105, 'West Bengal', ['state', 'district'], 3],
    [106, 'India', ['national', 'state', 'district'], 4],
  ]) {
    const detailed = await review(id)
    const listing = await review(id, { masterWorkspace: true })
    assert.deepEqual(listing.cards, detailed.cards)
    assert.deepEqual((await review(id, { action: 'trackerCycles' })).cards, detailed.cards)
    assert.deepEqual((await review(id, { masterWorkspace: true, cycleId })).cards,
      detailed.cards.filter(c => c.id === cycleId))
    const tracker = await review(id, trackerRequest)
    assert.deepEqual(tracker.levels, levels)
    assert.deepEqual(tracker.tree.map(node => node.name), [root])
    assert.equal(tracker.tree[0].level, levels[0])
    assert.equal(tracker.tree[0].required, required)
  }
  // One state, a district within it, and another district outside it.
  const mixed = reviewMember('105')
  mixed.assignments.push(...reviewMember('104').assignments, ...reviewMember('102').assignments)
  const branches = (await saiWorkspace(mixed, trackerRequest, { review: true })).tree
  assert.deepEqual(branches.map(node => [node.level, node.name, node.required]), [
    ['state', 'West Bengal', 3], ['district', 'Bengaluru Urban', 1],
  ])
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
  // Above units each designation or role must fill, view or both.
  for (const scopeKind of ['national', 'state', 'district']) {
    const { entries } = await manage('accessCatalogue', {
      scopeKind,
      reviewOnly: true,
    })
    await assert.rejects(
      manage('saveAccessRule', {
        item: { ...base, scopeKind, assignments: entries, canFill: false, canView: false },
      }),
      { status: 400, message: /Mark each selected designation or role/ },
    )
    await assert.rejects(
      manage('saveAccessRule', {
        item: { ...base, scopeKind, canFill: true, canView: true,
          assignments: entries.map((a, i) => ({ ...a, canFill: i > 0, canView: false })) },
      }),
      { status: 400, message: /Mark each selected designation or role/ },
    )
  }
  // Each one keeps its own marks; the rule fills and views when any of them does.
  const { entries: districtEntries } = await manage('accessCatalogue', {
    scopeKind: 'district',
    reviewOnly: true,
  })
  const [first, second] = districtEntries
  const marked = (
    await manage('saveAccessRule', {
      item: { ...base, name: 'District marks', scopeKind: 'district', canFill: false, canView: false,
        assignments: [{ ...first, canFill: true, canView: false }, { ...second, canFill: false, canView: true }] },
    })
  ).rules.find((r) => r.name === 'District marks')
  assert.deepEqual([marked.canFill, marked.canView], [true, true])
  assert.deepEqual(
    marked.assignments.map((a) => [a.sourceType, a.sourceId, a.canFill, a.canView]),
    [[first.sourceType, first.sourceId, true, false], [second.sourceType, second.sourceId, false, true]],
  )
  await manage('deactivateAccessRule', {
    item: { id: marked.id, revision: marked.revision, active: false },
  })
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
    { status: 400 },
  )
  await manage('deactivateAccessRule', {
    item: { id: seed.id, revision: seed.revision, active: false },
  })
  let config = await manage('saveAccessRule', { item: unitRule })
  const rule = config.rules.find((r) => r.name === unitRule.name)
  const member = reviewMember('104')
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
  // Settings can withhold answers from viewers while the tracker keeps their status.
  const { saveSetting, readSettings } = await import('../server/portal-settings.js')
  const submitted = tracker.find((r) => r.submittedAt)
  const opened = await request('submissionDetail', { ...viewer, assessmentId: submitted.assessmentId })
  assert.equal(opened.canExport, true)
  // Downloading can be withheld while the answers still open.
  const hidden = { district: false, state: false, national: false }
  await saveSetting({ key: 'responseExport', value: hidden, revision: 0 }, '9000000109')
  await assert.rejects(saveSetting({ key: 'responseExport', value: { ...hidden, extra: true }, revision: 1 }, '9000000109'), { status: 400 })
  assert.equal((await request('submissionDetail', { ...viewer, assessmentId: submitted.assessmentId })).canExport, false)
  await assert.rejects(
    request('submissionDetail', { ...viewer, assessmentId: submitted.assessmentId, output: 'pdf' }),
    { status: 403 },
  )
  await saveSetting({ key: 'responseExport', value: { district: true, state: true, national: true }, revision: 1 }, '9000000109')
  await request('submissionDetail', { ...viewer, assessmentId: submitted.assessmentId, output: 'pdf' })
  // Pillar and overall grades stay hidden from viewers until switched on for their level.
  assert.equal(opened.canGrade, false)
  await saveSetting({ key: 'gradeVisibility', value: { district: true, state: true, national: true }, revision: 0 }, '9000000109')
  assert.equal((await request('submissionDetail', { ...viewer, assessmentId: submitted.assessmentId })).canGrade, true)
  await saveSetting({ key: 'responseVisibility', value: hidden, revision: 0 }, '9000000109')
  await assert.rejects(saveSetting({ key: 'responseVisibility', value: hidden, revision: 0 }, '9000000109'), { status: 409 })
  await assert.rejects(saveSetting({ key: 'responseVisibility', value: { district: false }, revision: 1 }, '9000000109'), { status: 400 })
  await assert.rejects(
    request('submissionDetail', { ...viewer, assessmentId: submitted.assessmentId }),
    { status: 403 },
  )
  const leaves = (nodes) => nodes.flatMap((n) => (n.children ? leaves(n.children) : [n]))
  const withheld = leaves((await request('cycleTracker', { ...viewer, filters: {} })).tree)
  assert.ok(withheld.length && withheld.every((n) => n.answersHidden === true))
  assert.equal((await request('submissionTracker', viewer)).tracker.length, 3)
  await saveSetting({ key: 'responseVisibility', value: { district: true, state: true, national: true }, revision: 1 }, '9000000109')
  assert.equal((await readSettings()).revisions.responseVisibility, 2)
  assert.ok(leaves((await request('cycleTracker', { ...viewer, filters: {} })).tree).every((n) => !n.answersHidden))
  await request('submissionDetail', { ...viewer, assessmentId: submitted.assessmentId })
  assert.equal(bengaluru.assessment.has_submitted, true)
  assert.equal(bengaluru.assessment.answers['MP-01'], 53)
  await assert.rejects(
    request('answer', {
      accessMode: 'sc:4:4912',
      cycleId,
      id: 'MP-01',
      value: 10,
      revision: bengaluru.assessment.revision,
    }),
    { status: 409 },
  )
  await assert.rejects(
    manage('saveAccessRule', {
      item: { ...rule, canFill: false, canView: true, active: true },
    }),
    { status: 400 },
  )
  config = await manage('deactivateAccessRule', {
    item: { id: rule.id, revision: rule.revision, active: false },
  })
  assert.deepEqual(
    config.ruleHistory
      .filter((r) => Number(r.ruleId) === rule.id)
      .map((e) => e.action),
    ['Deactivated', 'Created'],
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

test('above units, filling the body’s own questionnaire and viewing are granted separately', async () => {
  const { matchedScopes, memberRoleChoices } = await import('../server/sai-access.js')
  const { validRulePermission, assignmentPermission } = await import('../src/data/sai-access.js')
  // One rule marks each designation or role on its own.
  const mixed = { active: true, reviewOnly: 0, scopeKind: 'district', canFill: true, canView: true, assignments: [
    { sourceType: 'designation', sourceId: 51, name: 'Secretary', canFill: true, canView: false },
    { sourceType: 'customRole', sourceId: 52, name: 'Coordinator', canFill: false, canView: true },
    { sourceType: 'designation', sourceId: 53, name: 'President', canFill: true, canView: true },
  ] }
  const district = { kind: 'district', key: 'sc:2:9', level: 2 }
  for (const [sourceType, sourceId, scopes, choices] of [
    ['designation', 51, ['levelRespondent'], ['designation/51/sc:2:9/fill']],
    ['customRole', 52, ['viewer'], ['customRole/52/sc:2:9']],
    ['designation', 53, ['viewer', 'levelRespondent'], ['designation/53/sc:2:9', 'designation/53/sc:2:9/fill']],
    ['designation', 54, [], []],
  ]) {
    const member = { assignments: [{ sourceType, sourceId, key: district.key, level: 2, localeName: 'D' }] }
    const found = matchedScopes(member, [mixed], [district])
    assert.deepEqual(Object.keys(found).filter((k) => found[k].length), scopes)
    assert.deepEqual(memberRoleChoices(member, [mixed]).map((c) => c.id), choices)
  }
  // A rule saved before per-designation marks gives each entry the rule's; units ignore entry marks.
  assert.deepEqual(assignmentPermission({ scopeKind: 'state', canFill: false, canView: true }, { sourceId: 1 }),
    { canFill: false, canView: true })
  assert.deepEqual(assignmentPermission({ scopeKind: 'unit', canFill: true, canView: false }, { canFill: false, canView: true }),
    { canFill: true, canView: false })
  for (const scopeKind of ['national', 'state', 'district']) {
    for (const [canFill, canView] of [[true, false], [false, true], [true, true]])
      assert.equal(validRulePermission({ scopeKind, canFill, canView }), true)
    assert.equal(validRulePermission({ scopeKind, canFill: false, canView: false }), false)
  }
  assert.equal(validRulePermission({ scopeKind: 'unit', canFill: true, canView: true }), false)
  assert.equal(validRulePermission({ scopeKind: 'unit', canFill: false, canView: true }), false)
  // A member sees a choice for each permission the rule grants.
  const choiceIds = (canFill, canView) => memberRoleChoices(
    { assignments: [{ sourceType: 'designation', sourceId: 7, level: 2, key: 'sc:2:5', localeName: 'D' }] },
    [{ active: true, reviewOnly: 0, scopeKind: 'district', canFill, canView,
      assignments: [{ sourceType: 'designation', sourceId: 7, name: 'Secretary' }] }],
  ).map((c) => c.id)
  assert.deepEqual(choiceIds(true, false), ['designation/7/sc:2:5/fill'])
  assert.deepEqual(choiceIds(false, true), ['designation/7/sc:2:5'])
  assert.deepEqual(choiceIds(true, true), ['designation/7/sc:2:5', 'designation/7/sc:2:5/fill'])
  assert.deepEqual(choiceIds(false, false), [])
  const assignment = {
    sourceType: 'designation',
    sourceId: 41,
    key: 'test-node',
  }
  for (const kind of ['national', 'state', 'district', 'unit']) {
    const node = { kind, key: assignment.key, level: { national: 4, state: 3, district: 2, unit: 1 }[kind] }
    const rule = {
      active: true,
      scopeKind: kind,
      assignments: [assignment],
      canFill: true,
      canView: false,
    }
    const match = (rules) =>
      matchedScopes({ assignments: [assignment] }, rules, [node])
    // Filling: a unit's own questionnaire, or above units the body's own questionnaire without viewing.
    assert.deepEqual(match([rule]), {
      respondent: kind === 'unit' ? [node] : [],
      viewer: [],
      levelRespondent: kind === 'unit' ? [] : [node],
    })
    // An inactive body is never answered.
    assert.deepEqual(matchedScopes({ assignments: [assignment] }, [rule], [{ ...node, active: false }], true), {
      respondent: [],
      viewer: [],
      levelRespondent: [],
    })
    const viewOnly = { ...rule, canFill: false, canView: true }
    assert.deepEqual(match([viewOnly]), {
      respondent: [],
      viewer: kind === 'unit' ? [] : [node],
      levelRespondent: [],
    })
    // Viewing and filling: never for a unit; above units, the body's own questionnaire only.
    assert.deepEqual(match([{ ...rule, canView: true }]), {
      respondent: [],
      viewer: kind === 'unit' ? [] : [node],
      levelRespondent: kind === 'unit' ? [] : [node],
    })
    // Two rules, one filling and one viewing, give both.
    assert.deepEqual(match([rule, viewOnly]), {
      respondent: kind === 'unit' ? [node] : [],
      viewer: kind === 'unit' ? [] : [node],
      levelRespondent: kind === 'unit' ? [] : [node],
    })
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
  const levelNames = ['Samithi', 'District', 'State', 'National']
  for (const row of tree.data) {
    row.AdminLevelID = 5 - row.AdminLevelID
    row.AdminLevelName = levelNames[row.AdminLevelID - 1]
    if (row.ParentAdminLevelID !== null) row.ParentAdminLevelID = 5 - row.ParentAdminLevelID
  }
  let responseLevel
  const requested = []
  useSource(t, async (url, options) => {
    assert.equal(url.pathname, '/api/v1/access/roles')
    const level = Number(url.searchParams.get('adminLevelID'))
    assert.ok(level >= 1 && level <= 4)
    requested.push(level)
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.headers.Authorization, 'Bearer fixture-only')
    return Response.json({
      success: true,
      data: {
        AdminLevelID: responseLevel ?? level,
        AdminLevelName: levelNames[level - 1],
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
  const read = (scopeKind = 'district') =>
    manageSaiAccess(admin, {
      action: 'accessCatalogue',
      scopeKind,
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
  for (const scope of ['unit', 'district', 'state', 'national']) await read(scope)
  assert.deepEqual(requested, [1, 2, 3, 4])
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
  const edited = await manageSaiAccess(admin, {action: 'saveAccessRule', item: {
    ...rule, active: true, scopeKind: 'state', assignments: [entries[1]],
  }})
  const changed = edited.rules.find((row) => row.id === rule.id)
  assert.equal(requested.at(-1), 3)
  assert.equal(changed.assignments[0].sourceType, 'customRole')
  responseLevel = 4
  await assert.rejects(read(), { status: 502 })
  await manageSaiAccess(admin, {
    action: 'deactivateAccessRule',
    item: { id: changed.id, revision: changed.revision, active: false },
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
    saiId: '55001',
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
      mobile: member.phone,
      roleIds: [role.id],
      active: true,
    },
  })
  const cycleId = 'sai-access-review-2025'
  const request = (action, extra = {}) =>
    saiWorkspace(member, { action, accessMode: 'admin', cycleId, ...extra }, { reviewAdmin: true })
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

test('reopening selected submissions is atomic, scoped to the cycle and preserves frozen revisions', async () => {
  const { workspace } = await import('../server/workspace.js')
  const { get } = await import('../server/store.js')
  const admin = await get('account', '9000000109')
  const cycleId = 'sai-access-review-2025'
  const track = () => workspace(admin, { action:'cycleTracker', cycleId })
  const before = await track()
  const leaves = nodes => nodes.flatMap(n => n.children ? leaves(n.children) : [n])
  const submitted = leaves(before.tree).filter(n => n.status === 'Submitted')
  assert.ok(submitted.length >= 2)
  const selections = submitted.slice(0,2).map(({ assessmentId, revision }) => ({ assessmentId, revision }))
  const body = { action:'reopenSubmissions', cycleId, selections, reason:'Check the recorded unit totals' }
  await assert.rejects(workspace({...admin, rights:['responses']}, body), {status:403})
  const restricted = {...admin, role:'delegated', rights:['reopen'], saiViewUnitIds:new Set()}
  await assert.rejects(workspace(restricted, body), {status:404})
  const first = submitted.find(n => n.assessmentId === selections[0].assessmentId)
  const scopedAdmin = {...restricted, saiViewUnitIds:new Set([first.id])}
  const scopedTracker = await workspace(scopedAdmin, {action:'cycleTracker', cycleId})
  assert.deepEqual(leaves(scopedTracker.tree).map(n => n.id), [first.id])
  await workspace(scopedAdmin, {action:'submissionDetail', cycleId, assessmentId:first.assessmentId})
  await assert.rejects(workspace(scopedAdmin, body), {status:404})
  await assert.rejects(workspace(admin, {...body, reason:' '}), {status:400})
  await assert.rejects(workspace(admin, {...body, selections:selections.map((s,i)=>({...s,revision:s.revision+i}))}), {status:409})
  assert.deepEqual((await track()).summary, before.summary)
  assert.deepEqual(await workspace(admin, body), {reopened:2})
  const after = await track()
  assert.equal(after.summary.submitted, before.summary.submitted - 2)
  for (const item of selections) {
    assert.equal(leaves(after.tree).find(n => n.assessmentId === item.assessmentId).status, 'In Progress')
    const detail = await workspace(admin, {action:'submissionDetail', cycleId, assessmentId:item.assessmentId})
    assert.equal(detail.record.has_submitted, true)
    const [latest] = await query('SELECT reason FROM assessment_revision WHERE assessment_id=? ORDER BY revision_no DESC LIMIT 1', [item.assessmentId])
    assert.equal(latest.reason, body.reason)
  }
  await assert.rejects(workspace(admin, body), {status:409})
})
