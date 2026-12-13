import test from 'node:test'
import assert from 'node:assert/strict'
import { isolatedDatabase, seedPortal } from './mysql.js'
import { liveSourceFixture, sourceFixture, useSource } from './organisation-fixture.js'
import { coverageTree } from '../src/data/organisation-coverage.js'
import {
  normaliseOrganisation,
  retrieveOrganisation,
} from '../server/organisation-source.js'
import {
  generateOrganisationSnapshot,
  snapshotAction,
} from '../server/organisation-snapshot.js'
import { listCycles, saveCycle } from '../server/cycles.js'
import { workspace } from '../server/workspace.js'
import { query, connect } from '../server/database.js'
import { get, put } from '../server/store.js'
import { newForm, baseline } from '../server/fixtures.js'

await isolatedDatabase()
await seedPortal()
const actor = '9000000109',
  path = '/api/v1/organisation/orgsnapshot'
const fixture = sourceFixture()

test('retrieves complete same-origin pages and bounds retries without exposing credentials', async (t) => {
  let attempted = 0,
    mode = 'pages'
  useSource(t, async (url, options) => {
    attempted++
    assert.equal(url.origin, 'https://sai.example.test')
    assert.equal(options.headers.Authorization, 'Bearer fixture-only')
    if (mode === 'timeout') throw Error('Timeout')
    if (mode === 'denied') return new Response('', { status: 401 })
    if (url.pathname === '/next')
      return Response.json({ ...fixture, data: fixture.data.slice(2) })
    return Response.json(
      { ...fixture, data: fixture.data.slice(0, 2) },
      {
        headers: {
          Link:
            '<' +
            (mode === 'external' ? 'https://elsewhere.test/next' : '/next') +
            '>; rel="next"',
        },
      },
    )
  })
  assert.equal(
    normaliseOrganisation(await retrieveOrganisation(path)).rows.length,
    5,
  )
  mode = 'external'
  await assert.rejects(retrieveOrganisation(path), { status: 422 })
  mode = 'denied'
  attempted = 0
  await assert.rejects(retrieveOrganisation(path), { status: 503 })
  assert.equal(attempted, 1)
  mode = 'timeout'
  attempted = 0
  await assert.rejects(retrieveOrganisation(path), { status: 503 })
  assert.equal(attempted, 2)
})

test('imports, reconciles, preserves history and freezes confirmed assessments transactionally', async (t) => {
  let body = sourceFixture(),
    calls = 0,
    wait
  useSource(t, async (url) => {
    assert.equal(url.pathname, path)
    assert.equal(url.searchParams.get('status'),'1')
    calls++
    if (wait) await wait
    return Response.json(body)
  })
  const yr = new Date().getFullYear() - 58
  const values = {
    name: 'First snapshot',
    status: 'draft',
    dateFrom: yr + '-01-01',
    dateTo: yr + '-03-01',
    bindings: { samithi: 1, 'bhajan-mandali': 1 },
  }
  const first = await saveCycle(values, actor)
  assert.equal(first.snapshotIssue, undefined)
  const act = (action, cycleId, rest = {}) =>
    snapshotAction({ action, cycleId, ...rest }, actor)
  let a = await act('organisationSnapshot', first.id)
  assert.equal(a.rows.length, 5)
  const unit = a.rows.find((r) => r.locale === '3912'),
    mandali = a.rows.find((r) => r.locale === '3913')
  assert.equal(unit.stateName, 'West Bengal')
  assert.equal(unit.parentName, 'District A')
  assert.equal(a.rows.filter((r) => r.selected).length, 0)
  await generateOrganisationSnapshot(first.id, actor)
  assert.equal(calls, 1)
  await assert.rejects(
    act('saveCoverage', first.id, {
      revision: a.cycle.revision,
      units: [unit.parentId],
    }),
    { status: 400 },
  )
  a = await act('saveCoverage', first.id, {
    revision: a.cycle.revision,
    units: [unit.unitId],
  })
  await assert.rejects(
    act('openCycle', first.id, { revision: a.cycle.revision }),
    { status: 409 },
  )
  a = await act('confirmCoverage', first.id, { revision: a.cycle.revision })
  const regen = () =>
    act('regenerateSnapshot', first.id, { revision: a.cycle.revision })
  let release
  wait = new Promise((resolve) => {
    release = resolve
  })
  const running = regen()
  while (calls === 1) await new Promise((r) => setTimeout(r, 5))
  await assert.rejects(regen(), /already in progress/)
  release()
  wait = null
  a = await running
  assert.equal(a.cycle.confirmed, null)
  assert.equal(a.rows.find((r) => r.unitId === unit.unitId).selected, 1)
  const generation = a.cycle.generation
  body.totalRecords++
  await assert.rejects(regen(), { status: 422 })
  body = sourceFixture()
  const ddl = await connect()
  t.after(() => ddl.end())
  await ddl.query(
    "CREATE TRIGGER fixture_reject BEFORE INSERT ON organisation_snapshot FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Fixture insertion failure'",
  )
  await assert.rejects(regen(), /failed unexpectedly\. Existing snapshots and cycle links are unchanged\. Please try again\./)
  await ddl.query('DROP TRIGGER fixture_reject')
  a = await act('organisationSnapshot', first.id)
  assert.equal(a.cycle.generation, generation)
  assert.equal(a.rows.length, 5)
  assert.equal(a.rows.find((r) => r.unitId === unit.unitId).selected, 1)
  assert.equal(a.history.filter((h) => h.outcome === 'Failed').length, 2)
  a = await regen()
  await act('validateSnapshot', first.id)
  a = await act('confirmCoverage', first.id, { revision: a.cycle.revision })
  a = await act('openCycle', first.id, { revision: a.cycle.revision })
  await act('openCycle', first.id, { revision: a.cycle.revision })
  assert.deepEqual(
    await query('SELECT unit_id,status FROM assessment WHERE cycle_id=?', [
      a.cycle.id,
    ]),
    [{ unit_id: unit.unitId, status: 'NOT_STARTED' }],
  )
  for (const action of [
    'regenerateSnapshot',
    'saveCoverage',
    'confirmCoverage',
  ])
    await assert.rejects(
      act(action, first.id, { revision: a.cycle.revision, units: [] }),
      /frozen/,
    )
  await assert.rejects(
    query('UPDATE organisation_snapshot SET name=? WHERE AssessmentCycleID=?', [
      'changed',
      a.cycle.id,
    ]),
    /frozen/,
  )
  await assert.rejects(
    query(
      'DELETE FROM organisation_snapshot WHERE AssessmentCycleID=? AND unit_id=?',
      [a.cycle.id, unit.unitId],
    ),
    /frozen/,
  )

  body.data[3].Name = 'Renamed unit'
  body.data[3].CategoryName = 'Bhajan Mandali'
  body.data[4].CategoryName = 'Samithi'
  body.data.push(
    { ...body.data[1], LocaleID: 20, Name: 'Other state' },
    {
      ...body.data[2],
      LocaleID: 380,
      Name: 'Other district',
      ParentLocaleID: 20,
    },
    { ...body.data[4], LocaleID: 4000, Name: 'New unit', IsActive: true },
  )
  body.data[3].ParentLocaleID = 380
  body.totalRecords += 3
  body.summary.states++
  body.summary.districts++
  body.summary.samithis++
  const next = await saveCycle(
    {
      ...values,
      name: 'Next snapshot',
      dateFrom: yr + '-04-01',
      dateTo: yr + '-04-30',
    },
    actor,
  )
  let b = await act('organisationSnapshot', next.id)
  assert.equal(b.comparison.name, values.name)
  assert.equal(b.rows.filter((r) => r.selected).length, 0)
  const changed = b.comparison.changes
  for (const attribute of ['Name', 'Parent', 'State', 'Category', 'Coverage'])
    assert.ok(
      changed.some(
        (r) => r.unitId === unit.unitId && r.attribute === attribute,
      ),
      attribute,
    )
  assert.ok(
    changed.some((r) => r.unitId === mandali.unitId && r.after === 'samithi'),
  )
  const filters = {
    name: '',
    state: '',
    district: '',
    category: '',
    included: '',
  }
  const tree = coverageTree(b.rows, filters, new Set())
  const transferred = b.rows.find((r) => r.unitId === unit.unitId)
  assert.deepEqual(tree.leaves.get(transferred.stateId), [unit.unitId])
  assert.deepEqual(tree.leaves.get(transferred.districtId), [unit.unitId])
  const included = coverageTree(
    b.rows,
    { ...filters, category: 'bhajan-mandali', included: 'yes' },
    new Set([unit.unitId]),
  )
  assert.ok(included.visible.has(unit.unitId))
  assert.ok(!included.visible.has(mandali.unitId))
  const national = b.rows.find((row) => row.kind === 'national')
  assert.deepEqual(tree.branchCounts.get(national.unitId), {
    state: 2,
    district: 2,
    samithi: 2,
    'bhajan-mandali': 1,
  })
  assert.deepEqual(tree.branchCounts.get(transferred.stateId), {
    state: 0,
    district: 1,
    samithi: 0,
    'bhajan-mandali': 1,
  })
  assert.deepEqual(tree.branchCounts.get(mandali.parentId), {
    state: 0,
    district: 0,
    samithi: 2,
    'bhajan-mandali': 0,
  })
  assert.deepEqual(included.branchCounts, tree.branchCounts)
  assert.equal(tree.branchCounts.has(unit.unitId), false)
  const laterRemoved = b.rows.find((r) => r.locale === '4000')
  assert.ok(changed.some(r => r.unitId === laterRemoved.unitId && r.attribute === 'Added'))
  body.data[4].IsActive = false
  await assert.rejects(act('regenerateSnapshot', next.id, { revision: b.cycle.revision }), /active-only snapshot/)
  body.data[4].IsActive = true
  body.data = body.data.filter((r) => r.LocaleID !== 4000)
  body.totalRecords--
  body.summary.samithis--
  b = await act('regenerateSnapshot', next.id, { revision: b.cycle.revision })
  assert.ok(
    b.changes.some(
      (r) =>
        r.unitId === laterRemoved.unitId && r.attribute === 'Absent from source',
    ),
  )
  assert.equal(
    (await act('organisationSnapshot', first.id)).rows.find(
      (r) => r.unitId === unit.unitId,
    ).category,
    'samithi',
  )
  const alias = {
    oldLevel: body.data[3].AdminLevelID,
    oldLocale: 3912,
    newLevel: body.data[3].AdminLevelID,
    newLocale: 5512,
    reason: 'Confirmed source identifier correction in fixture.',
  }
  b = await act('reconcileSourceIdentifier', next.id, {
    revision: b.cycle.revision,
    ...alias,
  })
  body.data[3].LocaleID = 5512
  b = await act('regenerateSnapshot', next.id, { revision: b.cycle.revision })
  assert.equal(b.rows.find((r) => r.locale === '5512').unitId, unit.unitId)
  body.data.push({ ...body.data[3], LocaleID: 3912 })
  body.totalRecords++
  body.summary.bhajanMandalis++
  await assert.rejects(
    act('regenerateSnapshot', next.id, { revision: b.cycle.revision }),
    /same permanent identity/,
  )
  const events = await query(
    'SELECT action_code,actor_id FROM audit_event WHERE object_id=?',
    [first.id],
  )
  for (const action of [
    'Created assessment cycle',
    'Generate snapshot',
    'Regenerate snapshot',
    'Reconcile organisation identities',
    'Update coverage',
    'Validate organisational snapshot',
    'Confirm assessment coverage',
    'Open assessment cycle',
    'Generate assessments',
  ])
    assert.ok(
      events.some((r) => r.actor_id && r.action_code === action),
      action,
    )
  for (const role of ['9000000104', '9000000101', '9000000106'])
    await assert.rejects(
      workspace(await get('account', role), {
        action: 'organisationSnapshot',
        cycleId: first.id,
      }),
      { status: 403 },
    )
  await assert.rejects(
    workspace(await get('account', '9000000107'), {
      action: 'openCycle',
      cycleId: next.id,
    }),
    { status: 403 },
  )
  const report = (
    await workspace(await get('account', actor), {
      action: 'state',
      cycleId: first.id,
    })
  ).report
  assert.equal(report.length, 1)
  assert.equal(report[0].samithi, unit.name)
  assert.equal(report[0].state, 'West Bengal')
  assert.equal(
    (
      await workspace(await get('account', '9000000104'), {
        action: 'state',
        cycleId: first.id,
      })
    ).report.length,
    0,
  )
})

test('review seed creates a usable draft without Sai Connect and isolates demo and live units', async (t) => {
  const { execFileSync } = await import('node:child_process')
  const code = 'organisation-snapshot-review'
  const seed = () =>
    execFileSync(process.execPath, ['scripts/seed-review-cycle.js'], {
      stdio: 'pipe',
    })
  useSource(t, () => {
    throw Error('Live service should not be called in sample mode')
  })
  try {
    seed()
    const act = (action, params = {}) =>
      snapshotAction({ action, cycleId: code, ...params }, actor)
    let view = await act('organisationSnapshot')
    assert.equal(view.sourceMode, 'sample')
    assert.equal(view.rows.length, 10)
    const units = view.rows.filter((r) => r.kind === 'unit')
    assert.deepEqual(units.map((r) => r.name).sort(), [
      'Ballygunge Samithi',
      'Lake Gardens Bhajan Mandali',
      'Malleswaram Samithi',
      'Shibpur Samithi',
    ])
    const unit = units.find((r) => r.name === 'Ballygunge Samithi')
    let rev = view.cycle.revision
    view = await act('saveCoverage', { revision: rev, units: [unit.unitId] })
    seed()
    assert.equal(
      (await act('organisationSnapshot')).cycle.revision,
      view.cycle.revision,
    )
    await query(
      "UPDATE organisation_service SET source_mode='live' WHERE service_code='hierarchy'",
    )
    view = await act('regenerateSnapshot', { revision: view.cycle.revision })
    assert.deepEqual(
      view.rows.filter((r) => r.selected).map((r) => r.unitId),
      [unit.unitId],
    )
    assert.equal(view.sourceMode, 'sample')
    view = await act('confirmCoverage', { revision: view.cycle.revision })
    await act('openCycle', { revision: view.cycle.revision })
    const {saiWorkspace,reviewMember}=await import('../server/sai-workspace.js')
    const review=(alias,action,params={})=>saiWorkspace(reviewMember(alias),{action,...params},{review:true})
    const started=await review('101','state',{cycleId:code})
    assert.equal(started.assessment.unit.samithi,'Ballygunge Samithi')
    await review('101','confirm',{cycleId:code,revision:started.assessment.revision,field:'state',value:true})
    assert.equal((await review('104','state')).submissions.length,0)
    await assert.rejects(review('103','state',{cycleId:code}),{status:404})
    const convenor = await get('account', '9000000101')
    const state = await workspace(convenor, { action: 'state', cycleId: code })
    assert.equal(state.assessment.unit.samithi, 'Ballygunge Samithi')
    const form = await get('form', '9000000101:' + code)
    const completed = newForm(
      { ...form.unit, phone: '9000000103' },
      1,
      baseline,
      true,
      form.source,
    )
    assert.equal(
      await put(
        'form',
        form.id,
        {
          ...form,
          answers: completed.answers,
          confirmations: completed.confirmations,
        },
        form.revision,
      ),
      true,
    )
    const submitted = await workspace(convenor, {
      action: 'submit',
      cycleId: code,
      revision: form.revision + 1,
    })
    assert.equal(submitted.assessment.has_submitted, true)
    assert.equal(submitted.assessment.captureId, view.cycle.captureId)
    const admin = await get('account', actor)
    await workspace(admin, {
      action: 'reopenForm',
      phone: convenor.phone,
      cycleId: code,
      revision: submitted.assessment.revision,
      reason: 'Check the snapshot on a reopened form',
    })
    for(const [alias,groups] of [['104',['unit']],['105',['district','unit']],['106',['state','district','unit']]]) {
      const history=await review(alias,'state')
      assert.deepEqual(history.groupLevels,groups)
      assert.equal(history.submissions.length,1)
      const row=history.submissions[0]
      assert.equal(row.originalDistrict,'Kolkata')
      const detail=await review(alias,'submissionDetail',{assessmentId:row.assessmentId})
      assert.equal(detail.record.has_submitted,true)
      assert.equal(detail.record.revision,submitted.assessment.revision)
    }
    const reader = {
      action: 'submissionDetail',
      cycleId: code,
      assessmentId: (await review('104', 'state')).submissions[0]
        .assessmentId,
    }
    const prior = await workspace(admin, {
      ...reader,
      revisionNo: 1,
      output: 'pdf',
    })
    const {revisions} = await workspace(admin,{action:'workbookRevisions',cycleId:code})
    assert.ok(revisions.some(r => r.assessmentId === reader.assessmentId && r.revisionNo === 1))
    assert.ok((await workspace(admin,{...reader, output:'workbook'})).canWorkbook)
    await assert.rejects(workspace({...admin,rights:['responses']},{...reader,output:'workbook'}),{status:403})
    await assert.rejects(review('104','submissionDetail',{assessmentId:reader.assessmentId,output:'workbook'}),{status:403})
    assert.equal(prior.header.revisionNo, 1)
    assert.equal(prior.record.has_submitted, true)
    assert.equal(prior.revisions.length, 1)
    assert.equal(prior.header.submittedBy, convenor.name)
    assert.ok(prior.locales.includes('hi'))
    const currentTracker = await workspace(admin, {
      action: 'cycleTracker',
      cycleId: code,
      filters: { search: prior.header.unitName },
    })
    assert.deepEqual(currentTracker.summary, {
      required: 1,
      submitted: 0,
      pending: 1,
      percent: 0,
    })
    assert.equal(
      currentTracker.tree[0].children[0].children[0].children[0].status,
      'In Progress',
    )
    await assert.rejects(workspace(admin, { ...reader, revisionNo: 2 }), {
      status: 404,
    })
    await assert.rejects(
      workspace(
        { ...admin, rights: ['responses'] },
        { ...reader, output: 'print' },
      ),
      { status: 403 },
    )
    const reopened = await get('form', form.id)
    assert.equal(reopened.captureId, view.cycle.captureId)
    assert.equal(reopened.history[0].captureId, view.cycle.captureId)
    await workspace(convenor, {
      action: 'submit',
      cycleId: code,
      revision: reopened.revision,
    })
    const second = await workspace(admin, reader)
    assert.equal(second.header.revisionNo, 2)
    assert.deepEqual(
      second.revisions.map((r) => r.number),
      [2, 1],
    )
    const firstAgain = await workspace(admin, { ...reader, revisionNo: 1 })
    assert.deepEqual(firstAgain.record, prior.record)
    const adminState = await workspace(admin, {
      action: 'state',
      cycleId: code,
    })
    assert.equal(
      adminState.submissions.find((f) => f.phone === convenor.phone).captureId,
      view.cycle.captureId,
    )
    const excluded = await get('account', '9000000110')
    await assert.rejects(
      workspace(excluded, { action: 'state', cycleId: code }),
      { status: 404 },
    )
    const [crossed] = await query(
      "SELECT COUNT(*) AS n FROM unit_crosswalk WHERE unit_id=? AND source_key LIKE 'sc%'",
      [unit.unitId],
    )
    assert.equal(crossed.n, 0)
  } finally {
    await query(
      "UPDATE organisation_service SET source_mode='live' WHERE service_code='hierarchy'",
    )
  }
})

test('reuses an independent capture across drafts with separate coverage and frozen history', async (t) => {
  let calls = 0
  const body = sourceFixture()
  // Use source IDs independent of the identity reconciliation exercised above.
  for (const row of body.data) {
    row.LocaleID += 10000
    if (row.ParentLocaleID !== null) row.ParentLocaleID += 10000
  }
  useSource(t, () => {
    calls++
    return Response.json(body)
  })
  const act = (action, params = {}) =>
    snapshotAction({ action, ...params }, actor)
  const admin = {phone:actor,role:'admin',rights:['configure']}
  const captureRequest = {action:'captureOrganisation',requestKey:'review-organisations'}
  const [review,duplicate] = await Promise.all([workspace(admin,captureRequest),workspace(admin,captureRequest)])
  assert.deepEqual(duplicate,review)
  const preview = await act('viewCaptureReview', review)
  const library = await act('captureLibrary')
  const draft = library.drafts.find((d) => d.id === review.reviewId)
  const totals = (row) => [
    row.states,
    row.districts,
    row.samithis,
    row.mandalis,
    row.units,
  ]
  assert.deepEqual(totals(draft), [1, 1, 1, 1, 2])
  assert.equal(Object.hasOwn(draft, 'sourcePath'), false)
  assert.equal(Object.hasOwn(preview.draft, 'sourcePath'), false)
  const discarded = await act('captureOrganisation')
  await assert.rejects(
    snapshotAction({ action: 'finalizeCapture', ...discarded }, '9000000107'),
    { status: 404 },
  )
  await act('discardCapture', discarded)
  await assert.rejects(act('finalizeCapture', discarded), { status: 404 })
  assert.equal(
    (await act('captureLibrary')).captures.length,
    library.captures.length,
  )
  body.data[1].Name = 'Later state name'
  await assert.rejects(
    act('finalizeCapture', { ...review, name: 'x'.repeat(121) }),
    { status: 400 },
  )
  const { captureId } = await act('finalizeCapture', {
    ...review,
    name: ' December review ',
    description: ' Coverage trial ',
  })
  assert.equal((await act('finalizeCapture', review)).captureId, captureId)
  await assert.rejects(act('discardCapture', review), { status: 409 })
  assert.deepEqual(
    (await act('viewCapture', { captureId })).rows.map((r) => r.name),
    preview.rows.map((r) => r.name),
  )
  const details = await act('updateCaptureDetails', {
    captureId,
    detailsRevision: 0,
    name: 'December final',
    description: 'Coverage trial',
  })
  assert.equal(details.detailsRevision, 1)
  await assert.rejects(
    act('updateCaptureDetails', {
      captureId,
      detailsRevision: 0,
      name: 'Stale edit',
    }),
    { status: 409 },
  )
  const saved = await act('viewCapture', { captureId })
  assert.equal(saved.capture.name, 'December final')
  assert.equal(saved.capture.description, 'Coverage trial')
  const disposable = await act('captureOrganisation')
  const unlinked = await act('finalizeCapture', disposable)
  await act('deleteCapture', unlinked)
  await assert.rejects(act('viewCapture', unlinked), { status: 404 })
  await assert.rejects(act('finalizeCapture', disposable), { status: 404 })
  assert.ok(
    (await act('captureLibrary')).captures.some((c) => c.id === captureId),
  )
  const samithi = saved.rows.find((r) => r.category === 'samithi')
  const mandali = saved.rows.find((r) => r.category === 'bhajan-mandali')
  body.data.find((r) => String(r.LocaleID) === String(13912)).Name =
    'New name after capture'
  const year = new Date().getFullYear() - 51
  const create = (name, bindings) =>
    saveCycle(
      {
        name,
        bindings,
        status: 'draft',
        dateFrom: year + '-01-01',
        dateTo: year + '-02-28',
      },
      actor,
    )
  const a = await create('Shared capture A', { samithi: 1 })
  const b = await create('Shared capture B', { 'bhajan-mandali': 1 })
  const before = calls
  const target = a.cycles.find((c) => c.id === a.id)
  const apply = (id, revision, units) =>
    act('applyCapture', { captureId, cycleId: id, revision, units })
  await assert.rejects(apply(a.id, target.revision, [mandali.unitId]), {
    status: 400,
  })
  await assert.rejects(apply(a.id, target.revision, []), { status: 400 })
  let first = await apply(a.id, target.revision, [samithi.unitId])
  await assert.rejects(act('deleteCapture', { captureId: target.captureId }), {
    status: 409,
  })
  await assert.rejects(act('deleteCapture', { captureId }), { status: 409 })
  // Archiving moves a linked snapshot to the Archive list, changes nothing else and keeps it linkable.
  const listedBefore = (await act('captureLibrary')).captures.find((c) => c.id === captureId)
  assert.equal(listedBefore.archivedAt, null)
  await assert.rejects(act('restoreCapture', { captureId }), { status: 409 })
  await assert.rejects(act('archiveCapture', { captureId: 0 }), { status: 400 })
  await assert.rejects(act('archiveCapture', { captureId: 999999 }), { status: 404 })
  assert.ok((await act('archiveCapture', { captureId })).archivedAt)
  await assert.rejects(act('archiveCapture', { captureId }), { status: 409 })
  const listedArchived = (await act('captureLibrary')).captures.find((c) => c.id === captureId)
  assert.ok(listedArchived.archivedAt)
  assert.deepEqual({ ...listedArchived, archivedAt: null }, listedBefore)
  const second = await apply(
    b.id,
    b.cycles.find((c) => c.id === b.id).revision,
    [mandali.unitId],
  )
  assert.equal(first.cycle.captureId, captureId)
  assert.equal(second.cycle.captureId, captureId)
  assert.equal((await act('restoreCapture', { captureId })).archivedAt, null)
  assert.equal((await act('captureLibrary')).captures.find((c) => c.id === captureId).archivedAt, null)
  const cards = await listCycles(true)
  assert.deepEqual(cards.find((c) => c.id === a.id).organisationCoverage, {
    captureName: 'December final',
    samithis: 1,
    mandalis: 0,
    states: 1,
    districts: 1,
  })
  assert.deepEqual(cards.find((c) => c.id === b.id).organisationCoverage, {
    captureName: 'December final',
    samithis: 0,
    mandalis: 1,
    states: 1,
    districts: 1,
  })
  assert.deepEqual(target.organisationCoverage, {
    captureName: null,
    samithis: 0,
    mandalis: 0,
    states: 0,
    districts: 0,
  })

  assert.deepEqual(
    first.rows.filter((r) => r.selected).map((r) => r.name),
    [samithi.name],
  )
  assert.deepEqual(
    second.rows.filter((r) => r.selected).map((r) => r.name),
    [mandali.name],
  )
  assert.equal(first.history[0].operation, 'Apply captured snapshot')
  await assert.rejects(apply(a.id, target.revision, []), { status: 409 })
  first = await act('confirmCoverage', {
    cycleId: a.id,
    revision: first.cycle.revision,
  })
  first = await act('openCycle', {
    cycleId: a.id,
    revision: first.cycle.revision,
  })
  await assert.rejects(apply(a.id, first.cycle.revision, []), /frozen/)
  const links = (await act('captureLibrary')).captures
  assert.deepEqual(
    totals(links.find((c) => c.id === captureId)),
    [1, 1, 1, 1, 2],
  )
  assert.equal(Object.hasOwn(first, 'endpoint'), false)
  assert.deepEqual(
    links
      .find((c) => c.id === captureId)
      .cycles.map((c) => [c.id, c.status, c.currentLink]),
    [
      [a.id, 'open', 1],
      [b.id, 'draft', 1],
    ],
  )
  assert.equal(
    links
      .find((c) => c.id === target.captureId)
      .cycles.find((c) => c.id === a.id).currentLink,
    0,
  )
  assert.deepEqual(
    await query(
      'SELECT organisation_capture_id AS pinned FROM assessment WHERE cycle_id=?',
      [first.cycle.id],
    ),
    [{ pinned: captureId }],
  )
  await assert.rejects(
    query(
      'UPDATE assessment SET organisation_capture_id=NULL WHERE cycle_id=?',
      [first.cycle.id],
    ),
    /snapshot is fixed/,
  )
  await assert.rejects(
    query(
      'UPDATE assessment_cycle SET snapshot_generation=NULL WHERE AssessmentCycleID=?',
      [first.cycle.id],
    ),
    /snapshot is frozen/,
  )
  assert.deepEqual(await act('viewCapture', { captureId }), saved)
  assert.equal(calls, before)
  const regeneration = await act('captureOrganisation', {
    targetCycleId: b.id,
    revision: second.cycle.revision,
  })
  const regenerated = await act('viewCaptureReview', regeneration)
  const checked = regenerated.rows.filter((row) => row.selected)
  assert.deepEqual(
    checked.map((row) => row.category),
    ['bhajan-mandali'],
  )
  await assert.rejects(
    act('finalizeCapture', { ...regeneration, unitKeys: [] }),
    { status: 400 },
  )
  await assert.rejects(
    act('finalizeCapture', { ...regeneration, unitKeys: ['wrong'] }),
    { status: 400 },
  )
  const replacement = await act('finalizeCapture', {
    ...regeneration,
    unitKeys: checked.map((row) => row.unitId),
  })
  assert.notEqual(replacement.captureId, captureId)
  const updated = await act('organisationSnapshot', { cycleId: b.id })
  assert.deepEqual(
    updated.rows.filter((row) => row.selected).map((row) => row.unitId),
    [mandali.unitId],
  )
  for (const action of [
    'viewCapture',
    'updateCaptureDetails',
    'deleteCapture',
    'archiveCapture',
    'restoreCapture',
    'captureLibrary',
    'captureOrganisation',
    'applyCapture',
  ])
    await assert.rejects(
      workspace(await get('account', '9000000101'), { action, captureId }),
      { status: 403 },
    )
})

test('only system administrators with configuration access can read and update the global hierarchy endpoint', async () => {
  const admin = await get('account', actor)
  const getPath = { action: 'getOrganisationEndpoint' }
  const edit = {
    action: 'saveOrganisationEndpoint',
    previousPath: path,
    path: '/api/v1/organisation/test-snapshot',
  }
  for (const profile of [
    await get('account', '9000000107'),
    await get('account', '9000000108'),
    { ...admin, rights: [] },
  ]) {
    for (const request of [getPath, edit])
      await assert.rejects(workspace(profile, request), { status: 403 })
  }
  assert.deepEqual(await workspace(admin, getPath), { path })
  assert.deepEqual(await workspace(admin, edit), { path: edit.path })
  await assert.rejects(workspace(admin, edit), { status: 409 })
  await workspace(admin, { ...edit, previousPath: edit.path, path })
})

test('the same administrators keep the Sai Connect choice lists, which are deactivated rather than removed', async (t) => {
  const { defaultChoiceLists } = await import('../src/data/choice-lists.js')
  const admin = await get('account', actor)
  for (const profile of [
    await get('account', '9000000107'),
    await get('account', '9000000108'),
    { ...admin, rights: [] },
  ])
    for (const action of ['getChoiceLists', 'saveChoiceLists', 'checkActivityMaster'])
      await assert.rejects(workspace(profile, { action }), { status: 403 })
  const first = await workspace(admin, { action: 'getChoiceLists' })
  assert.deepEqual(first, { ...defaultChoiceLists, revision: 0, ready: true })
  const save = (lists, revision, endpoint = first.endpoint) =>
    workspace(admin, { action: 'saveChoiceLists', endpoint, lists, revision })
  const lists = [...first.lists, { code: 'trainings', name: ' Trainings ', types: [4], active: true }]
  const saved = await save(lists, 0)
  assert.equal(saved.revision, 1)
  assert.deepEqual(saved.lists.at(-1), { code: 'trainings', name: 'Trainings', types: [4], active: true })
  await assert.rejects(save(lists, 0), { status: 409 })
  await assert.rejects(save(first.lists, 1), { status: 400, message: /Deactivate Trainings/ })
  await assert.rejects(save(lists, 1, 'https://elsewhere.example/'), { status: 400 })
  const off = saved.lists.map((l) => (l.code === 'trainings' ? { ...l, active: false } : l))
  assert.equal((await save(off, 1)).revision, 2)
  const [audit] = await query(
    "SELECT operation_detail AS detail FROM audit_event WHERE object_type='SAI_CONNECT_CHOICE_LISTS' ORDER BY id DESC LIMIT 1",
  )
  assert.equal(audit.detail, 'Deactivated Trainings (trainings, types 4)')

  const requested = []
  let offline = false
  useSource(t, async (url) => {
    requested.push(url.pathname + url.search)
    if (offline) return new Response('', { status: 500 })
    return Response.json({
      success: true,
      activityMaster: [{ activityTypeId: 4, activityTypeName: 'Trainings', activities: [
        { activityId: 40, activityName: 'Sevadal training', isActive: true },
      ] }],
    })
  })
  const checked = await workspace(admin, { action: 'checkActivityMaster', endpoint: '/api/v2/activities?scope=all' })
  assert.deepEqual(checked.types, [
    { id: 4, name: 'Trainings', activities: [{ id: '40', name: 'Sevadal training', active: true }] },
  ])
  assert.deepEqual(requested, ['/api/v2/activities?scope=all'])
  await assert.rejects(workspace(admin, { action: 'checkActivityMaster', endpoint: '//elsewhere.example/x' }), { status: 400 })

  // The question editor reads the lists, with the activities when Sai Connect answers.
  assert.equal(requested.length, 1)
  const options = await workspace(admin, { action: 'choiceListOptions' })
  assert.deepEqual(options.lists.map((l) => [l.code, l.active]),
    [['spiritual', true], ['education', true], ['service', true], ['others', true], ['trainings', false]])
  assert.deepEqual(options.types.map((type) => type.id), [4])
  assert.deepEqual(requested.at(-1), '/api/v1/masters/activities')
  await assert.rejects(workspace({ ...admin, rights: [] }, { action: 'choiceListOptions' }), { status: 403 })
  offline = true
  const unreachable = await workspace(admin, { action: 'choiceListOptions' })
  assert.equal(unreachable.types, null)
  assert.match(unreachable.error, /could not supply the activity master/)
  assert.equal(unreachable.lists.length, 5)
})

test('a transfer moves both cycles of submission history to the new district while preserving each frozen location',async t=>{
  const {saiWorkspace}=await import('../server/sai-workspace.js')
  const body=liveSourceFixture()
  // Use distinct identities from the earlier legacy-hierarchy imports in this database.
  for (const row of body.data) {
    row.LocaleID += 100000
    if (row.ParentLocaleID !== null) row.ParentLocaleID += 100000
  }
  const unit=body.data.find(r=>r.CategoryName==='Samithi')
  const district=body.data.find(r=>r.AdminLevelName==='District')
  const origin=district.LocaleID,destination=81001
  body.data.push({...district,LocaleID:destination,Name:'New district'})
  body.totalRecords++
  body.summary.districts++
  useSource(t,async()=>Response.json(body))
  await query("INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES ('District officer','district',JSON_ARRAY(JSON_OBJECT('sourceType','designation','sourceId',6701)),0,1,1,0)")
  const member=locale=>({saiId:String(locale),memberId:String(locale),name:'Officer',phone:'9876543210',assignments:[{sourceType:'designation',sourceId:6701,level:2,key:'sc:2:'+locale}]})
  const state=locale=>saiWorkspace(member(locale),{action:'state'})
  const cycles=[]
  for(const [idx,scope] of [origin,destination].entries()) {
    unit.ParentLocaleID=scope
    const year=new Date().getUTCFullYear()-35+idx
    const c=await saveCycle({name:'District transfer '+year,status:'draft',dateFrom:year+'-01-01',dateTo:year+'-02-01',bindings:{samithi:1}},actor)
    const action=(action,attrs={})=>snapshotAction({action,cycleId:c.id,...attrs},actor)
    let v=await action('organisationSnapshot')
    assert.equal(c.snapshotIssue,undefined)
    const selected=v.rows.find(r=>r.locale===String(unit.LocaleID))
    v=await action('saveCoverage',{revision:v.cycle.revision,units:[selected.unitId]})
    const tracker = () =>
      saiWorkspace(member(scope), { action: 'cycleTracker', cycleId: c.id })
    assert.equal((await tracker()).summary.required, 0)
    v = await action('confirmCoverage', { revision: v.cycle.revision })
    const covered = await tracker()
    assert.deepEqual(covered.summary, {
      required: 1,
      submitted: 0,
      pending: 1,
      percent: 0,
    })
    assert.equal(
      covered.tree[0].children[0].status,
      'Not Started',
    )
    assert.equal(
      covered.tree[0].children[0].assessmentId,
      null,
    )
    v=await action('openCycle',{revision:v.cycle.revision})
    await query(`INSERT INTO assessment_revision(assessment_id,revision_no,lock_version,status,created_by,submitted_at,portal_details)
      SELECT a.id,1,1,'FROZEN',u.id,UTC_TIMESTAMP(6),JSON_OBJECT() FROM assessment a JOIN app_user u ON u.external_subject=? WHERE a.cycle_id=? AND a.unit_id=?`,[actor,v.cycle.id,selected.unitId])
    cycles.unshift(c.id)
  }
  unit.IsActive=false // Prior submissions remain visible in the current viewer jurisdiction.
  const here=await state(destination)
  const history=here.submissions.filter(r=>cycles.includes(r.cycleId))
  assert.deepEqual(history.map(r=>r.cycleId),cycles)
  assert.deepEqual(history.map(r=>r.originalDistrict),['New district',district.Name])
  assert.equal(new Set(history.map(r=>r.unit.id)).size,1)
  assert.ok(history.every(r=>r.district.name==='New district'))
  const transferred = await saiWorkspace(member(destination), {
    action: 'cycleTracker',
    cycleId: cycles[1],
  })
  assert.equal(transferred.districts[0].name, district.Name)
  const legacy = await saiWorkspace(member(destination), {
    action: 'submissionDetail',
    assessmentId: history[1].assessmentId,
  })
  assert.equal(legacy.header.districtName, district.Name)
  assert.equal(legacy.header.submittedBy, null)
  assert.deepEqual(legacy.record.answers, {})
  assert.deepEqual(transferred.summary, {
    required: 1,
    submitted: 1,
    pending: 0,
    percent: 100,
  })
  const hidden = await saiWorkspace(member(origin), {
    action: 'cycleTracker',
    cycleId: cycles[1],
    filters: { district: transferred.districts[0].id },
  })
  assert.deepEqual([hidden.states, hidden.districts, hidden.tree], [[], [], []])
  assert.ok(!(await state(origin)).submissions.some(r=>cycles.includes(r.cycleId)))
  await assert.rejects(saiWorkspace(member(origin),{action:'submissionDetail',assessmentId:history[1].assessmentId}),{status:404})
})

test('a failed hierarchy import is recorded, leaves existing records unchanged and can be retried', async (t) => {
  const body = sourceFixture()
  // Use source IDs independent of the other suites in this file.
  for (const row of body.data) {
    row.LocaleID += 20000
    if (row.ParentLocaleID !== null) row.ParentLocaleID += 20000
  }
  let source = 'down'
  useSource(t, async () => {
    if (source === 'down') throw Error('Unavailable')
    if (source === 'incomplete')
      return Response.json({ ...body, totalRecords: body.totalRecords + 1 })
    return Response.json(body)
  })
  const admin = { phone: actor, role: 'admin', rights: ['configure'] }
  const library = () => workspace(admin, { action: 'captureLibrary' })
  const retry = /unchanged\. Please try again\.$/
  const latest = async () => {
    const [f] = (await library()).failures
    return [f.cycleName, f.explanation, f.actor]
  }

  // A capture outside any cycle.
  const before = await library()
  const capture = { action: 'captureOrganisation', requestKey: 'failed-import' }
  await assert.rejects(
    workspace(admin, capture),
    (e) => e.status === 503 && /could not be reached/.test(e.message) && retry.test(e.message),
  )
  const after = await library()
  assert.deepEqual([after.captures, after.drafts], [before.captures, before.drafts])
  assert.deepEqual(await latest(), [
    null,
    'Sai Connect timed out or could not be reached.',
    actor,
  ])
  // The failed attempt kept no receipt, so the same request can be retried.
  source = 'ok'
  const recovered = await workspace(admin, capture)
  assert.ok(recovered.reviewId)
  await snapshotAction({ action: 'discardCapture', ...recovered }, actor)

  // A cycle with a linked snapshot and confirmed coverage.
  const year = new Date().getFullYear() - 48
  const name = 'Failed import ' + year
  const { id: cycleId } = await saveCycle(
    {
      name,
      status: 'draft',
      dateFrom: year + '-01-01',
      dateTo: year + '-02-28',
      bindings: { samithi: 1 },
      deferSnapshot: true,
    },
    actor,
  )
  const act = (action, params = {}) =>
    snapshotAction({ action, cycleId, ...params }, actor)
  const targeted = async (key, revision) =>
    workspace(admin, {
      action: 'captureOrganisation',
      requestKey: key,
      targetCycleId: cycleId,
      revision,
    })
  let view = await act('organisationSnapshot')
  const link = await targeted('link-' + year, view.cycle.revision)
  const units = (await act('viewCaptureReview', link)).rows
    .filter((r) => r.kind === 'unit' && r.binding && r.active !== 0)
    .map((r) => r.unitId)
  assert.ok(units.length)
  await workspace(admin, {
    action: 'finalizeCapture',
    requestKey: 'link-final-' + year,
    ...link,
    unitKeys: units,
  })
  view = await act('organisationSnapshot')
  view = await act('confirmCoverage', { revision: view.cycle.revision })
  assert.ok(view.cycle.confirmed)
  const history = view.history.length

  // A refusal is reported but is not an import failure.
  await assert.rejects(targeted('stale-' + year, view.cycle.revision - 1), {
    status: 409,
  })
  // Sai Connect is unavailable for a new capture.
  source = 'down'
  await assert.rejects(targeted('retarget-' + year, view.cycle.revision), (e) =>
    retry.test(e.message),
  )
  // Sai Connect returns an incomplete hierarchy during regeneration.
  source = 'incomplete'
  await assert.rejects(
    workspace(admin, {
      action: 'regenerateSnapshot',
      requestKey: 'regenerate-' + year,
      cycleId,
      revision: view.cycle.revision,
    }),
    (e) => e.status === 422 && retry.test(e.message),
  )
  // Storing a reviewed capture fails. The review remains available.
  source = 'ok'
  const pending = await targeted('pending-' + year, view.cycle.revision)
  const ddl = await connect()
  t.after(() => ddl.end())
  await ddl.query(
    "CREATE TRIGGER fixture_reject_capture BEFORE INSERT ON organisation_capture_unit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Fixture insertion failure'",
  )
  try {
    await assert.rejects(
      workspace(admin, {
        action: 'finalizeCapture',
        requestKey: 'pending-final-' + year,
        ...pending,
        unitKeys: units,
      }),
      (e) => e.status === 500 && /failed unexpectedly/.test(e.message) && retry.test(e.message),
    )
  } finally {
    await ddl.query('DROP TRIGGER fixture_reject_capture')
  }
  assert.ok((await library()).drafts.some((d) => d.id === pending.reviewId))
  assert.deepEqual(await latest(), [
    name,
    'The hierarchy import failed unexpectedly.',
    actor,
  ])
  await act('discardCapture', pending)

  const unchanged = await act('organisationSnapshot')
  for (const field of ['generation', 'captureId', 'revision', 'confirmed'])
    assert.equal(unchanged.cycle[field], view.cycle[field], field)
  assert.deepEqual(unchanged.rows, view.rows)
  assert.deepEqual(
    unchanged.history
      .slice(0, unchanged.history.length - history)
      .map((h) => [h.operation, h.outcome, h.explanation]),
    [
      ['Regenerate snapshot', 'Failed', 'The hierarchy import failed unexpectedly.'],
      ['Regenerate snapshot', 'Failed', 'The reported record count does not match the complete dataset.'],
      ['Capture snapshot', 'Failed', 'Sai Connect timed out or could not be reached.'],
    ],
  )
  // A failed attempt does not stop the cycle from opening with its linked snapshot.
  assert.deepEqual(unchanged.readiness.errors, [])
  const opened = await act('openCycle', { revision: unchanged.cycle.revision })
  assert.equal(opened.cycle.status, 'OPEN')
  assert.equal(opened.cycle.generation, view.cycle.generation)
})

test('district office bearers answer the district questionnaire when their rule fills, and the state viewer tracks it', async (t) => {
  const { saiWorkspace } = await import('../server/sai-workspace.js')
  const admin = await get('account', actor)
  const approver = await get('account', '9000000108')
  // Start the District framework from the Samithi master and publish it.
  const copied = await workspace(admin, {
    action: 'manageMasterDraft', mode: 'copy', level: 'district', fromLevel: 'unit', fromVersion: 1, name: 'District from Samithi',
  })
  const view = await workspace(admin, { action: 'state', masterWorkspace: true, editionId: copied.editionId })
  const edition = view.masterEditions.find((v) => v.id === copied.editionId)
  await workspace(approver, { action: 'publishConfig', id: 'district', editionId: edition.id, revision: edition.revision })
  const body = liveSourceFixture()
  // Use distinct identities from the earlier imports in this database.
  for (const row of body.data) {
    row.LocaleID += 200000
    if (row.ParentLocaleID !== null) row.ParentLocaleID += 200000
  }
  useSource(t, async () => Response.json(body))
  const district = body.data.find((r) => r.AdminLevelName === 'District')
  const state = body.data.find((r) => r.AdminLevelName === 'State')
  const year = new Date().getUTCFullYear() - 33
  const c = await saveCycle({ name: 'District answers ' + year, status: 'draft', dateFrom: year + '-01-01', dateTo: year + '-02-01', bindings: { district: 1 } }, actor)
  assert.equal(c.snapshotIssue, undefined)
  const act = (action, attrs = {}) => snapshotAction({ action, cycleId: c.id, ...attrs }, actor)
  let v = await act('organisationSnapshot')
  const target = v.rows.find((r) => r.kind === 'district')
  v = await act('saveCoverage', { revision: v.cycle.revision, units: [target.unitId] })
  v = await act('confirmCoverage', { revision: v.cycle.revision })
  v = await act('openCycle', { revision: v.cycle.revision })
  assert.equal(v.cycle.status, 'OPEN')
  const rule = (name, kind, sourceId, fill, view) =>
    query('INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES (?,?,?,?,?,1,0)',
      [name, kind, JSON.stringify([{ sourceType: 'designation', sourceId, name }]), fill, view])
  await rule('District President', 'district', 6801, 1, 1)
  await rule('State President', 'state', 6802, 0, 1)
  // Filling and viewing are granted separately: this designation fills without viewing.
  await rule('District Secretary', 'district', 6803, 1, 0)
  const member = (sourceId, level, place) => ({
    saiId: String(6800 + sourceId), memberId: String(sourceId), name: 'Office bearer', phone: '9876543211',
    assignments: [{ sourceType: 'designation', sourceId, level, key: 'sc:' + level + ':' + place.LocaleID,
      locale: String(place.LocaleID), localeName: place.Name, name: 'President' }],
  })
  const president = member(6801, 2, district)
  const chooser = await saiWorkspace(president, { action: 'state' })
  assert.equal(chooser.profile.role, 'access')
  const fill = chooser.accessModes.find((m) => m.id.endsWith('/fill'))
  const watch = chooser.accessModes.find((m) => !m.id.endsWith('/fill'))
  assert.equal(fill.name, 'Fill questionnaire · President · District · ' + district.Name)
  // The fill choice opens the district's own questionnaire, without a Samithi above it.
  const opened = await saiWorkspace(president, { action: 'state', accessMode: fill.id })
  assert.equal(opened.profile.role, 'convenor')
  assert.deepEqual([opened.profile.category, opened.profile.samithi, opened.profile.district ?? null, opened.profile.state],
    ['district', district.Name, null, state.Name])
  assert.equal(opened.cycle.id, c.id)
  assert.equal(opened.designation, 'President')
  assert.equal(opened.assessment.source.status, 'unlinked')
  const step = (action, fields) => saiWorkspace(president, { action, accessMode: fill.id, ...fields })
  let revision = opened.assessment.revision
  await assert.rejects(step('answer', { id: 'no-such-question', value: 1, revision }), { status: 400, message: /Confirm Yes/ })
  for (const field of ['samithi', 'state'])
    revision = (await step('confirm', { field, value: true, revision })).assessment.revision
  // Its district detail is empty, so two confirmations are enough.
  await assert.rejects(step('answer', { id: 'no-such-question', value: 1, revision }), { status: 400, message: /unavailable/ })
  await assert.rejects(step('cycleTracker', { cycleId: c.id }), { status: 403 })
  // Viewers track the district: the state viewer under the state, the President on its own.
  const tracked = await saiWorkspace(member(6802, 3, state), { action: 'cycleTracker', cycleId: c.id })
  assert.deepEqual(tracked.tree.map((n) => [n.level, n.name]), [['state', state.Name]])
  assert.deepEqual(tracked.tree[0].children.map((n) => [n.name, n.category, n.status]), [[district.Name, 'district', 'In Progress']])
  const own = await saiWorkspace(president, { action: 'cycleTracker', accessMode: watch.id, cycleId: c.id })
  assert.deepEqual(own.tree.map((n) => [n.name, n.category]), [[district.Name, 'district']])
  // The view-only State President has no questionnaire to fill.
  const statePresident = await saiWorkspace(member(6802, 3, state), { action: 'state' })
  assert.deepEqual(statePresident.accessModes.map((m) => m.id.endsWith('/fill')), [false])
  // The fill-only District Secretary has only the questionnaire, and no tracker.
  const secretary = member(6803, 2, district)
  const answering = await saiWorkspace(secretary, { action: 'state' })
  assert.equal(answering.profile.role, 'convenor')
  assert.equal(answering.cycle.id, c.id)
  assert.deepEqual(answering.accessModes.map((m) => m.name), ['Fill questionnaire · President · District · ' + district.Name])
  await assert.rejects(saiWorkspace(secretary, { action: 'cycleTracker', cycleId: c.id }), { status: 403 })
  // One rule marks each designation on its own: the Coordinator only views, the Treasurer only fills.
  await query('INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES (?,?,?,1,1,1,0)',
    ['District marks', 'district', JSON.stringify([
      { sourceType: 'designation', sourceId: 6804, name: 'District Coordinator', canFill: false, canView: true },
      { sourceType: 'designation', sourceId: 6805, name: 'District Treasurer', canFill: true, canView: false },
    ])])
  const coordinator = await saiWorkspace(member(6804, 2, district), { action: 'state' })
  assert.deepEqual(coordinator.accessModes.map((m) => m.id.endsWith('/fill')), [false])
  const viewed = await saiWorkspace(member(6804, 2, district), { action: 'cycleTracker', cycleId: c.id })
  assert.deepEqual(viewed.tree.map((n) => [n.name, n.category]), [[district.Name, 'district']])
  const treasurer = await saiWorkspace(member(6805, 2, district), { action: 'state' })
  assert.equal(treasurer.profile.role, 'convenor')
  assert.deepEqual(treasurer.accessModes.map((m) => m.id.endsWith('/fill')), [true])
  await assert.rejects(saiWorkspace(member(6805, 2, district), { action: 'cycleTracker', cycleId: c.id }), { status: 403 })
})
