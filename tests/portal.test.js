import test from 'node:test'
import {
  mockParticipatingUnits,
  confirmedCoverage,
} from './organisation-fixture.js'
import { json, query } from '../server/database.js'
import { isolatedDatabase, seedPortal, selectUnit } from './mysql.js'
import assert from 'node:assert/strict'
import { firstFutureDate, cycleDateIssue } from '../src/data/cycle-dates.js'
import {
  indicatorOverrides,
  cycleSettings,
} from '../src/data/cycle-questionnaire.js'
import { mysqlConfig } from '../server/config.js'
import { baseline, grants } from '../server/fixtures.js'
import {
  questionLanguages,
  missingQuestionTranslation,
} from '../server/question-languages.js'
import { selectionInstruction } from '../src/data/selection-instruction.js'
import { limitSettings } from '../src/data/limit-settings.js'
import { label } from '../src/framework.js'
import { operatorCode } from '../server/access.js'
import { validateCatalog } from '../server/definitions.js'
import { materialize, issue, progress } from '../src/framework.js'
import { portal } from '../server/portal.js'
import { formCatalog } from '../server/presentation.js'

// A reporting period ends before its cycle opens, so test cycles cover distinct past years.
const pastYear = new Date().getUTCFullYear() - 40
await isolatedDatabase()
await seedPortal()
delete process.env.VERCEL
process.env.ADMIN_PASSWORD = '  MiXeD $ Demo 42  '
// Only listed system administrators use the password; the demo administrator is one of them.
process.env.SYSTEM_ADMIN_PHONES = '9000000109'
process.env.SESSION_SECRET = 'integration-test-only-secret-123456789'
async function call(action, params = {}, cookie = '') {
  const req = {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: { action, ...params },
  }
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v
    },
    end(raw) {
      this.body = JSON.parse(raw)
    },
  }
  await portal(req, res)
  return res
}
async function login(phone, operator = false) {
  const request = await call('requestOtp', { phone })
  assert.equal(request.statusCode, 200)
  const challenge = request.body.challenge
  if (operator)
    assert.equal(
      (await call('verifyOtp', { challenge, otp: '123456' })).statusCode,
      401,
    )
  const verified =
    request.body.method === 'password'
      ? await call('verifyPassword', {
          challenge,
          password: process.env.ADMIN_PASSWORD,
        })
      : await call('verifyOtp', {
          challenge,
          otp: operator
            ? operatorCode(phone, process.env.SESSION_SECRET)
            : '123456',
        })
  assert.equal(verified.statusCode, 200)
  const cookie = verified.headers['Set-Cookie'].split(';')[0]
  return async (action, params = {}) => call(action, params, cookie)
}
// Admin profiles and local admin accounts receive an SMS code. Points the OTP settings at a
// fixture gateway for one test; handle() answers its requests and ignores other addresses.
function useAdminSms(t) {
  const sent = []
  for (const [k, v] of Object.entries({ OTP_API_URL: 'https://sms.example.test/api_2.0/SendSMS.aspx',
    OTP_API_KEY: 'fixture-key', OTP_SENDER_ID: 'SSSSOI', OTP_TEMPLATE_ID: '1177000000000000000', OTP_SERVICE_NAME: 'TEMPLATE_BASED' })) {
    const prior = process.env[k]
    process.env[k] = v
    t.after(() => { if (prior === undefined) delete process.env[k]; else process.env[k] = prior })
  }
  return {
    sent,
    handle(address) {
      const url = new URL(address)
      if (url.hostname !== 'sms.example.test') return undefined
      const to = url.searchParams.get('MobileNo')
      sent.push({ to, code: url.searchParams.get('Message').match(/^Sairam\. (\d{6}) is your OTP/)[1] })
      return new Response('MsgID:a' + sent.length + ':' + to + ':' + sent.length + ':success<br>')
    },
  }
}
test('system administrator requires the configured password and a password sign-in challenge', async () => {
  const { body } = await call('requestOtp', { phone: '9000000109' })
  assert.equal(body.method, 'password')
  const challenge = body.challenge
  const password = process.env.ADMIN_PASSWORD
  for (const attempt of [
    '',
    password.trim(),
    password.toLowerCase(),
    '123456',
  ]) {
    assert.equal(
      (await call('verifyPassword', { challenge, password: attempt }))
        .statusCode,
      401,
    )
  }
  assert.equal(
    (
      await call('verifyOtp', {
        challenge,
        otp: operatorCode('9000000109', process.env.SESSION_SECRET),
      })
    ).statusCode,
    401,
  )
  const other = await call('requestOtp', { phone: '9000000107' })
  assert.equal(
    (
      await call('verifyPassword', {
        challenge: other.body.challenge,
        password,
      })
    ).statusCode,
    401,
  )
  try {
    delete process.env.ADMIN_PASSWORD
    assert.equal(
      (await call('requestOtp', { phone: '9000000109' })).statusCode,
      503,
    )
    assert.equal(
      (await call('verifyPassword', { challenge, password })).statusCode,
      401,
    )
  } finally {
    process.env.ADMIN_PASSWORD = password
  }
  // Removed from SYSTEM_ADMIN_PHONES, the number can no longer use the password or its password session.
  const signed = await call('verifyPassword', { challenge, password })
  assert.equal(signed.statusCode, 200, signed.body.error)
  const session = signed.headers['Set-Cookie'].split(';')[0]
  const listed = process.env.SYSTEM_ADMIN_PHONES
  try {
    process.env.SYSTEM_ADMIN_PHONES = ''
    assert.notEqual((await call('requestOtp', { phone: '9000000109' })).body.method, 'password')
    assert.equal((await call('verifyPassword', { challenge, password })).statusCode, 401)
    assert.equal((await call('state', {}, session)).statusCode, 401)
  } finally {
    process.env.SYSTEM_ADMIN_PHONES = listed
  }
  assert.equal((await call('state', {}, session)).statusCode, 200)
})

test('maintenance mode leaves the portal to the system administrator who switched it on', async () => {
  const admin = await login('9000000109')
  const convenor = await login('9000000101')
  const editor = await login('9000000107', true)
  const usual = (await convenor('state')).statusCode
  // Only system administrators can switch it.
  assert.equal((await convenor('maintenance', { mode: 'on' })).statusCode, 403)
  assert.equal((await editor('maintenance', { mode: 'on' })).statusCode, 403)
  assert.deepEqual((await admin('state')).body.maintenance, { on: false, mine: false, note: '', ready: true })
  assert.equal((await admin('maintenance', { mode: 'on', note: 'x'.repeat(201) })).statusCode, 400)
  const on = await admin('maintenance', { mode: 'on', note: ' Back by\n6 pm ' })
  assert.equal(on.statusCode, 200, on.body.error)
  assert.deepEqual(on.body, { on: true, mine: true, note: 'Back by 6 pm', ready: true })
  const listed = process.env.SYSTEM_ADMIN_PHONES
  try {
    const own = await admin('state')
    assert.equal(own.statusCode, 200, own.body.error)
    assert.equal(own.body.maintenance.mine, true)
    // Everyone else is refused at sign-in and on their next request, with the note.
    for (const refused of [
      await convenor('state'),
      await editor('state'),
      await call('requestOtp', { phone: '9000000101' }),
      await call('requestOtp', { phone: '123456' }),
      await call('verifyOtp', { challenge: 'none', otp: '123456' }),
    ]) {
      assert.equal(refused.statusCode, 503)
      assert.equal(refused.body.error, 'The portal is closed for maintenance. Back by 6 pm')
      assert.deepEqual(refused.body.maintenance, { note: 'Back by 6 pm' })
    }
    // Another system administrator can sign in, and is offered to take over or switch it off.
    process.env.SYSTEM_ADMIN_PHONES = listed + ',9000000107'
    const second = await login('9000000107')
    const offered = await second('state')
    assert.equal(offered.statusCode, 503)
    assert.equal(offered.body.maintenance.takeOver, true)
    assert.equal(typeof offered.body.maintenance.by, 'string')
    const request = await call('requestOtp', { phone: '9000000107' })
    const signed = await call('verifyPassword', {
      challenge: request.body.challenge, password: process.env.ADMIN_PASSWORD, includeWorkspace: true,
    })
    assert.equal(signed.statusCode, 200, signed.body.error)
    assert.equal(signed.body.workspace, undefined)
    assert.equal((await second('maintenance', { mode: 'note', note: 'Mine' })).statusCode, 409)
    assert.equal((await second('maintenance', { mode: 'on' })).statusCode, 409)
    const taken = await second('maintenance', { mode: 'takeOver' })
    assert.equal(taken.statusCode, 200, taken.body.error)
    assert.deepEqual(taken.body, { on: true, mine: true, note: 'Back by 6 pm', ready: true })
    assert.equal((await second('state')).statusCode, 200)
    const first = await admin('state')
    assert.equal(first.statusCode, 503)
    assert.equal(first.body.maintenance.takeOver, true)
    // Any system administrator can switch it off.
    const off = await admin('maintenance', { mode: 'off' })
    assert.equal(off.statusCode, 200, off.body.error)
    assert.deepEqual(off.body, { on: false, mine: false, note: '', ready: true })
  } finally {
    process.env.SYSTEM_ADMIN_PHONES = listed
    await admin('maintenance', { mode: 'off' })
  }
  assert.equal((await convenor('state')).statusCode, usual)
  assert.equal((await editor('state')).statusCode, 200)
  const { body } = await admin('portalSettings')
  assert.deepEqual(body.history.slice(0, 3).map((h) => h.detail), [
    'Maintenance mode switched off',
    'Maintenance mode taken over',
    'Maintenance mode switched on · Note: Back by 6 pm',
  ])
})

test('a language switched off is hidden from respondents and listed with its gaps before it returns', async () => {
  const admin = await login('9000000109')
  const convenor = await login('9000000101')
  const all = ['en', ...questionLanguages.map(({ id }) => id)]
  // The list is public: the first page shows it before sign-in.
  assert.deepEqual((await call('languages')).body.languages, all)
  assert.equal((await convenor('languageGaps', { locales: ['ne'] })).statusCode, 403)
  for (const locales of [undefined, [], ['en'], ['zz']])
    assert.equal((await admin('languageGaps', { locales })).statusCode, 400)
  const gaps = await admin('languageGaps', { locales: ['ne', 'ta'] })
  assert.equal(gaps.statusCode, 200, gaps.body.error)
  assert.deepEqual(Object.keys(gaps.body.gaps), ['ne', 'ta'])
  for (const g of [...gaps.body.gaps.ne, ...gaps.body.gaps.ta]) {
    assert.equal(typeof g.framework, 'string')
    assert.ok(g.draft === true || Number.isSafeInteger(g.version))
    assert.ok(g.missing + g.unapproved > 0)
  }
  const { body } = await admin('portalSettings')
  const value = { ...body.settings.respondentLanguages, ne: false }
  const saved = await admin('savePortalSettings', {
    key: 'respondentLanguages', value, revision: body.revisions.respondentLanguages,
  })
  assert.equal(saved.statusCode, 200, saved.body.error)
  try {
    assert.deepEqual((await call('languages')).body.languages, all.filter((id) => id !== 'ne'))
    assert.match(saved.body.history[0].detail, /· Not available: Nepali$/)
  } finally {
    const reset = await admin('savePortalSettings', {
      key: 'respondentLanguages', value: { ...value, ne: true }, revision: saved.body.revisions.respondentLanguages,
    })
    assert.equal(reset.statusCode, 200, reset.body.error)
  }
  assert.deepEqual((await call('languages')).body.languages, all)
})

test('the demo Sai Connect sign-in is no longer offered', async () => {
  // Three-digit review IDs are not member identifiers.
  assert.equal((await call('requestOtp', { phone: '102' })).statusCode, 400)
  // The former demo flag is ignored: a demo number gets the ordinary local sign-in.
  const local = await call('requestOtp', { phone: '9000000102', saiReview: true })
  assert.equal(local.statusCode, 200)
  assert.equal(local.body.method, undefined)
})

test('V1.3 structure, configuration constraints and input semantics', () => {
  assert.throws(() => mysqlConfig({}), /MYSQL_HOST/)
  assert.equal(
    mysqlConfig({
      MYSQL_HOST: 'localhost',
      MYSQL_DATABASE: 'test',
      MYSQL_USER: 'test',
    }).port,
    3306,
  )
  assert.equal(baseline.sections.filter((s) => s.kind === 'pillar').length, 9)
  assert.equal(baseline.questions.length, 128)
  const advanceNotice = baseline.questions.findIndex((q) => q.id === 'OD-06')
  assert.deepEqual(
    baseline.questions.slice(advanceNotice - 1, advanceNotice + 2).map((q) => q.id),
    ['OD-05', 'OD-06', 'OD-07'],
  )
  assert.deepEqual(
    baseline.questions[advanceNotice].options.map((o) => o.label.en),
    ['Seven days or more', 'Three to six days', 'One or two days', 'Same day'],
  )
  assert.ok(baseline.questions.some((q) => q.id === 'OD-13'))
  validateCatalog(baseline, null, true)
  const q = baseline.questions.find((q) => q.id === 'PR-MEMBERSHIP'),
    source = { data: { membership: { gentsSenior: 34 } } }
  const values = materialize(
    q,
    { gentsSeniorSai: 999, gentsSeniorActual: 3, gentsSeniorActive: 4 },
    source,
  )
  assert.equal(values.gentsSeniorSai, 34)
  assert.equal(values.totalActual, null)
  assert.match(issue(q, values, source, {}, false), /exceeds/)
  assert.equal(issue({ type: 'decimal', required: true }, 0, source), '')
  assert.equal(
    issue({ type: 'date' }, '2025-02-31', source),
    'Choose a valid date.',
  )
  assert.ok(
    issue(
      {
        type: 'multi',
        min: 2,
        options: [{ id: 'a' }, { id: 'b', exclusive: true }],
      },
      ['a', 'b'],
    ),
  )
  assert.equal(
    issue(
      {
        type: 'multi',
        min: 2,
        options: [{ id: 'a' }, { id: 'b', exclusive: true }],
      },
      ['b'],
    ),
    '',
  )
})
test('multi-select counts apply per question, with draft and exclusive-answer exceptions', () => {
  const options = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: { en: id } }))
  options.push({ id: 'none', label: { en: 'None' }, exclusive: true })
  const question = {
    id: 'count',
    section: baseline.sections[0].id,
    type: 'multi',
    label: { en: 'Choose' },
    options,
  }
  for (const [bounds, hint, lengths] of [
    [{ max: 2 }, 'Select up to 2.', [1, 2]],
    [{ min: 3, max: 3 }, 'Select exactly 3.', [3]],
    [{ min: 2 }, 'Select at least 2.', [2, 3, 4]],
    [{}, 'Select all applicable.', [1, 2, 3, 4]],
    [{ min: 2, max: 3 }, 'Select between 2 and 3.', [2, 3]],
  ]) {
    const q = { ...question, ...bounds, required: true }
    assert.equal(selectionInstruction(q), hint)
    for (let n = 1; n <= 4; n++) {
      const ids = options.slice(0, n).map((o) => o.id)
      assert.equal(issue(q, ids), lengths.includes(n) ? '' : hint)
    }
    assert.equal(issue(q, ['none']), '')
    assert.ok(issue(q, []))
    assert.equal(issue({ ...q, required: false }, []), '')
    assert.equal(issue(q, ['a'], undefined, {}, false), '')
  }
  const catalog = (limits) => ({
    ...baseline,
    questions: [...baseline.questions, { ...question, ...limits }],
  })
  for (const limits of [
    { min: -1 },
    { max: 0 },
    { min: 1.5 },
    { max: 2.5 },
    { min: 3, max: 2 },
  ]) {
    assert.throws(() => validateCatalog(catalog(limits)), /minimum|maximum/i)
  }
  assert.throws(
    () => validateCatalog(catalog({ min: 5 }), null, true),
    /more active choices/,
  )
})
test('role workflows, scope, versions, immutable submission and resume', async () => {
  assert.equal((await call('state')).statusCode, 401)
  assert.equal(
    (await call('requestOtp', { phone: '9000000100' })).statusCode,
    403,
  )
  const convenor = await login('9000000101'),
    dp = await login('9000000104'),
    admin = await login('9000000109', true),
    editor = await login('9000000107', true),
    approver = await login('9000000108', true)
  const fresh = (await convenor('state')).body
  assert.equal(fresh.assessment.version, 1)
  assert.equal(
    (await convenor('state', { unit: '9000000102' })).statusCode,
    403,
  )
  let revision = fresh.assessment.revision
  for (const field of ['state', 'district', 'samithi']) {
    const r = await convenor('confirm', {
      revision,
      field,
      value: field !== 'district',
    })
    assert.equal(r.statusCode, 200)
    revision++
  }
  const paused = (await (await login('9000000101'))('state')).body.assessment
  assert.equal(paused.confirmations.district, false)
  for (const action of ['answer', 'skip', 'clear', 'submit']) {
    const denied = await convenor(action, { id: 'PR-ESTABLISHED', value: 22, revision })
    assert.equal(denied.statusCode, 400)
    assert.match(denied.body.error, /Confirm Yes for all three/)
  }
  assert.equal((await convenor('confirm', {field:'district', value:true, revision})).statusCode, 200)
  revision++
  const at = await convenor('answer', {
    id: 'PR-ESTABLISHED',
    value: 22,
    revision,
  })
  assert.equal(at.statusCode, 200)
  assert.equal(
    (await convenor('answer', { id: 'PR-ESTABLISHED', value: 12, revision }))
      .statusCode,
    409,
  )
  const resumed = (await (await login('9000000101'))('state')).body.assessment
  assert.equal(resumed.answers['PR-ESTABLISHED'], 22)
  assert.equal(
    (await convenor('submit', { revision: resumed.revision })).statusCode,
    400,
  )
  assert.equal((await dp('saveConfig')).statusCode, 403)
  assert.equal((await dp('exportReport')).statusCode, 403)
  const result = (await dp('viewResponse', { phone: '9000000103' })).body
  assert.equal(
    progress(result.catalog, result.record.answers, result.record.source)
      .percent,
    100,
  )
  const submitter = await login('9000000103')
  assert.equal(
    (await submitter('answer', { id: 'FV-01a', value: 'x', revision: 0 }))
      .statusCode,
    409,
  )
  const f = (await editor('state')).body.frameworks.find(
    (f) => f.id === 'samithi',
  )
  const change = structuredClone(f.live)
  const established = change.questions.find((q) => q.id === 'PR-ESTABLISHED')
  established.indicatorNumber = '44'
  change.sections.push({
    id: 'LS',
    kind: 'pillar',
    label: { en: 'Reflections' },
  })
  change.questions.push({
    id: 'LS-01',
    section: 'LS',
    label: { en: 'Unit identity' },
    type: 'decimal',
    required: false,
  })
  assert.equal(
    (
      await editor('saveConfig', {
        id: f.id,
        revision: f.draftRevision,
        catalog: change,
      })
    ).statusCode,
    200,
  )
  assert.equal(
    (await editor('publishConfig', { id: f.id, revision: 1 })).statusCode,
    403,
  )
  assert.equal(
    (await approver('publishConfig', { id: f.id, revision: 1 })).statusCode,
    200,
  )
  assert.equal((await approver('publishConfig', {id:f.id, revision:1})).statusCode,200)
  assert.equal(
    (await convenor('state')).body.catalog.sections.length,
    f.live.sections.length,
  )
  const liveAfterRename = (await editor('state')).body.frameworks.find(
    (frame) => frame.id === f.id,
  ).live
  assert.equal(
    liveAfterRename.questions.find((q) => q.id === established.id)
      .indicatorNumber,
    '44',
  )
  const pinned = (await convenor('state')).body
  assert.equal(
    pinned.catalog.questions.find((q) => q.id === established.id)
      .indicatorNumber,
    undefined,
  )
  assert.equal(pinned.assessment.answers[established.id], 22)
  assert.equal(
    (await editor('restoreConfig', { id: f.id, revision: 2, version: 1 }))
      .statusCode,
    200,
  )
  const district = 'Another District',
    phone = '9999999901'
  const custom = {
    phone,
    role: 'convenor',
    active: true,
    name: 'Test User',
    state: 'Tamil Nadu',
    district,
    samithi: 'Test unit',
    category: 'samithi',
    rights: [],
  }
  assert.equal(
    (await admin('saveAccount', { account: custom })).statusCode,
    200,
  )
  await selectUnit(query, phone, 'initial')
  const managed = await login(phone, true)
  assert.equal((await managed('state')).body.assessment.version, 1)
  assert.equal((await dp('viewResponse', { phone })).statusCode, 404)
  assert.equal(
    (await dp('state')).body.report.some((r) => r.phone === phone),
    false,
  )
  assert.equal(
    (
      await admin('reopenForm', {
        phone: '9000000103',
        revision: 0,
        reason: 'Requested correction',
      })
    ).statusCode,
    200,
  )
  const history = await admin('viewResponse', {
    phone: '9000000103',
    versionRevision: 0,
  })
  assert.equal(history.body.record.submitted_at, result.record.submitted_at)
  const reopenedState = (await submitter('state')).body
  assert.deepEqual(reopenedState.previousSubmission.record.answers, history.body.record.answers)
  assert.equal(reopenedState.previousSubmission.record.has_submitted, true)
  const open = reopenedState.assessment
  assert.equal(open.has_submitted, false)
  assert.deepEqual(open.source, result.record.source)
  const skipped = await submitter('skip', { id: 'PR-ESTABLISHED', revision: open.revision })
  assert.equal(skipped.statusCode, 200, skipped.body.error)
  const resumedSkip = (await submitter('state')).body.assessment
  assert.deepEqual(resumedSkip.skipped, ['PR-ESTABLISHED'])
  assert.equal(resumedSkip.answers['PR-ESTABLISHED'], open.answers['PR-ESTABLISHED'])
  assert.equal((await submitter('submit', { revision: resumedSkip.revision })).statusCode, 400)
  const answered = await submitter('answer', {
    id: 'PR-ESTABLISHED', value: open.answers['PR-ESTABLISHED'], revision: resumedSkip.revision,
  })
  assert.deepEqual(answered.body.assessment.skipped, [])
  const optional = await submitter('skip', { id: 'REF-04', revision: answered.body.assessment.revision })
  assert.equal(optional.statusCode, 200, optional.body.error)
  const request = {revision:optional.body.assessment.revision, requestKey:'freeze-this-revision'}
  const submitted = await submitter('submit',request)
  assert.equal(submitted.statusCode,200,submitted.body.error)
  assert.deepEqual((await submitter('submit',request)).body,submitted.body)
  assert.equal((await submitter('submit',{...request,revision:request.revision+1})).statusCode,409)
  assert.equal(submitted.body.assessment.has_submitted, true)
  assert.deepEqual(submitted.body.assessment.skipped, ['REF-04'])
  assert.ok(
    (await approver('state')).body.audit.some(
      (e) => e.detail === 'Requested correction',
    ),
  )
  assert.equal(
    (
      await editor('cloneFramework', {
        id: f.id,
        newId: 'local-unit',
        label: 'Local unit',
      })
    ).statusCode,
    200,
  )
  assert.equal(
    (await approver('publishConfig', { id: 'local-unit', revision: 0 }))
      .statusCode,
    200,
  )
  assert.deepEqual((await admin('state')).body.rights, grants.admin)
})

test('nested visibility, dependent value cleanup, locked source fields and stale edits', async () => {
  const { matches, sourceLocked } = await import('../src/framework.js')
  const s = { data: { category: 'samithi', available: 0 } }
  assert.ok(
    matches(
      {
        all: [
          { id: 'source.category', values: ['samithi'] },
          {
            any: [
              { id: 'first', values: ['yes'] },
              { id: 'second', values: ['x'] },
            ],
          },
        ],
      },
      { first: 'yes' },
      s,
    ),
  )
  assert.ok(sourceLocked({ source: 'available', sourceMode: 'readOnly' }, s))
  for (const sourceMode of [undefined, 'manual']) {
    const respondent = { type: 'text', readOnly: true, required: true, sourceMode }
    assert.equal(sourceLocked(respondent, s), false)
    assert.equal(materialize(respondent, 'Entered value', s), 'Entered value')
    assert.ok(issue(respondent, '', s))
  }
  assert.ok(sourceLocked({ sourceMode: 'manual', totalOf: ['adults', 'youth'] }, s))
  assert.equal(
    sourceLocked(
      { source: 'missing', sourceMode: 'readOnly', fallback: 'manual' },
      s,
    ),
    false,
  )
  const unit = await login('9000000110')
  const state = (await unit('state')).body
  const parent = state.catalog.questions.find((q) => q.id === 'FV-05'),
    child = state.catalog.questions.find((q) => q.id === 'FV-06')
  let rev = state.assessment.revision
  for (const field of ['state', 'district', 'samithi'])
    assert.equal(
      (await unit('confirm', { revision: rev++, field, value: true }))
        .statusCode,
      200,
    )
  const save = async (id, value) => {
    const r = await unit('answer', { id, value, revision: rev++ })
    assert.equal(r.statusCode, 200, r.body.error)
    return r.body.assessment
  }
  await save(parent.id, child.when.values[0])
  await save(child.id, child.options[0].id)
  assert.equal((await unit('skip', { id: child.id, revision: rev++ })).statusCode, 200)
  const changed = await save(
    parent.id,
    parent.options.find((o) => !child.when.values.includes(o.id)).id,
  )
  assert.equal(changed.answers[child.id], undefined)
  assert.deepEqual(changed.skipped, [])
  const readonly = await save('PR-IDENTITY', { unitName: 'Different unit' })
  assert.equal(readonly.answers['PR-IDENTITY'].unitName, 'Whitefield')
  const before = readonly.revision
  const results = await Promise.all([
    unit('answer', { id: 'PR-ESTABLISHED', value: 1999, revision: before }),
    unit('answer', { id: 'PR-ESTABLISHED', value: 2000, revision: before }),
  ])
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409])
})
test('private source mappings stay on the server while source-based display works', async () => {
  const { formView, formCatalog } = await import('../server/presentation.js')
  const { visible } = await import('../src/framework.js')
  const catalog = {
    sections: [{ id: 's' }],
    questions: [
      { id: 'secret', section: 's', source: 'private', sourceMode: 'backend' },
      {
        id: 'regular',
        section: 's',
        type: 'text',
        when: { id: 'source.private', values: ['yes'] },
      },
    ],
  }
  const f = formView(
    {
      source: { data: { private: 'yes' } },
      answers: { secret: 'hidden', regular: 'visible' },
    },
    catalog,
  )
  assert.deepEqual(f.source.data, {})
  assert.deepEqual(f.answers, { regular: 'visible' })
  assert.equal(
    visible(formCatalog(catalog), f.answers, f.source)[0].id,
    'regular',
  )
})

test('category drafts, independent indicator inputs and published question history', async () => {
  const admin = await login('9000000109', true)
  const dp = await login('9000000104')
  const id = 'samithi'
  const categories = [id, 'bhajan-mandali']
  const item = {
    id: 'FV-07',
    section: 'FV',
    type: 'choice',
    source: 'weeklyFrequency',
    sourceMode: 'prefill',
    choiceDisplay: 'dropdown',
    indicator: {
      classification: 'E',
      critical: true,
      questions: [],
      responseInput: { source: 'manual', active: true },
      requiredFrequency: 'Weekly',
      findingsIncluded: true,
    },
    options: [{ id: 'weekly', label: { en: 'Weekly' } }],
    label: { en: 'Weekly' },
  }
  const frames = async () => (await admin('state')).body.frameworks
  const revisions = (fs) =>
    Object.fromEntries(fs.map((f) => [f.id, f.draftRevision]))
  const frame = async () => (await frames()).find((f) => f.id === id)
  const save = async (action, data) => {
    const r = await admin(action, data)
    assert.equal(r.statusCode, 200, r.body.error)
  }
  const dbRows = query
  const args = {
    id,
    kind: 'question',
    item,
    isNew: true,
    categories,
    revisions: revisions(await frames()),
  }
  assert.equal((await dp('saveDefinition', args)).statusCode, 403)
  await save('saveDefinition', args)
  const draftRows = await dbRows(
    `SELECT f.code AS framework_id FROM framework f JOIN framework_version v ON v.framework_id=f.id
      JOIN version_definition d ON d.version_id=v.id JOIN master_entity m ON m.id=d.entity_id
      WHERE v.version_no=0 AND m.entity_type='QUESTION' AND m.code=? AND d.applicable ORDER BY f.code`,
    [item.id],
  )
  assert.deepEqual(
    draftRows.map((r) => r.framework_id),
    [...categories].sort(),
  )
  const stale = await admin('saveDefinition', {
    ...args,
    isNew: false,
    categories: [id],
  })
  assert.equal(stale.statusCode, 409)
  const first = await frame()
  const { sectionTitle, bindSources } = await import('../src/framework.js')
  const fv = first.draft.sections.find((s) => s.id === 'FV')
  assert.equal(sectionTitle(fv), 'P1: Functional Vibrancy')
  assert.equal(
    sectionTitle(first.draft.sections.find((s) => s.id === 'MP')),
    'P2: Member Participation and Engagement',
  )
  const mapped = {
    id: 'qa-participation',
    requiredFrequency: 'Weekly',
    pillarIncluded: true,
    findingsIncluded: true,
    section: 'FV',
    label: { en: 'Participation' },
    description: { en: 'Participation across activities' },
    classification: 'D',
    critical: true,
    active: true,
    applicability: 'All registered units',
    dataPoints: [first.draft.dataPoints[0].id],
    formula: 'Compare confirmed and source counts',
    outcomeRules: 'Discuss a significant change',
    evaluationEnabled: false,
    inclusionEnabled: true,
    findings: 'For discussion',
    responsibility: 'District office',
    questions: [item.id, 'FV-01a'],
    inputLinks: {
      [item.id]: { active: false, source: 'manual' },
      'FV-01a': { active: true, source: 'confirmed' },
    },
  }
  const second = {
    ...mapped,
    id: 'qa-vibrancy',
    overallIncluded: false,
    classification: 'E',
    critical: false,
    inclusionEnabled: false,
    questions: [item.id],
    inputLinks: { [item.id]: { active: true, source: 'original' } },
  }
  const derived = {
    ...mapped,
    id: 'qa-source-only',
    questions: [],
    inputLinks: {},
    evaluationEnabled: true,
  }
  await save('saveConfig', {
    id,
    revision: first.draftRevision,
    catalog: {
      ...first.draft,
      indicators: [...first.draft.indicators, mapped, second, derived],
    },
  })
  const otherFrame = (await frames()).find((f) => f.id === 'bhajan-mandali')
  const otherCatalog = otherFrame.draft || otherFrame.live
  await save('saveConfig', {
    id: otherFrame.id,
    revision: otherFrame.draftRevision,
    catalog: {
      ...otherCatalog,
      indicators: [
        ...otherCatalog.indicators,
        {
          ...mapped,
          active: false,
          requiredFrequency: 'Monthly',
          pillarIncluded: false,
          overallIncluded: false,
        },
      ],
    },
  })
  const otherIndicator = (await frames())
    .find((f) => f.id === otherFrame.id)
    .draft.indicators.find((i) => i.id === mapped.id)
  assert.equal(otherIndicator.active, false)
  assert.equal(otherIndicator.requiredFrequency, 'Monthly')
  assert.equal(otherIndicator.overallIncluded, false)
  const before = await frame()
  const edition = before.published + 1
  await save('publishConfig', { id, revision: before.draftRevision })
  const live = (await frame()).live
  const indicator = live.indicators.find((i) => i.id === mapped.id)
  assert.equal(indicator.requiredFrequency, 'Weekly')
  assert.equal(indicator.pillarIncluded, true)
  assert.equal(indicator.overallIncluded, true)
  assert.equal(indicator.findingsIncluded, true)
  assert.equal(
    live.indicators.find((i) => i.id === second.id).overallIncluded,
    false,
  )
  assert.equal(
    live.questions.find((q) => q.id === item.id).choiceDisplay,
    'dropdown',
  )
  const unified = live.questions.find((q) => q.id === item.id)
  assert.equal(unified.indicator.classification, 'E')
  assert.equal(unified.indicator.responseInput.source, 'manual')
  assert.equal(unified.indicator.requiredFrequency, 'Weekly')
  assert.equal(unified.indicator.findingsIncluded, true)
  assert.equal(
    live.indicators.some((i) => i.id === item.id),
    false,
  )
  assert.equal(
    formCatalog(live).questions.find((q) => q.id === item.id).indicator,
    undefined,
  )
  assert.equal(indicator.critical, true)
  assert.equal(indicator.evaluationEnabled, false)
  assert.equal(indicator.inclusionEnabled, true)
  assert.equal(indicator.outcomeRules, mapped.outcomeRules)
  assert.deepEqual(
    live.indicators.find((i) => i.id === derived.id).questions,
    [],
  )
  assert.deepEqual(
    live.indicators.find((i) => i.id === derived.id).dataPoints,
    derived.dataPoints,
  )
  assert.deepEqual(
    live.indicatorClasses.map((c) => c.code),
    ['E', 'C', 'EN', 'D'],
  )
  const links = await dbRows(
    `SELECT i.code AS indicator_id,l.active AS is_active,LOWER(l.source_selection) AS source_selection
    FROM indicator_input l JOIN master_entity i ON i.id=l.indicator_id JOIN master_entity m ON m.id=l.input_entity_id
    JOIN framework_version v ON v.id=l.version_id JOIN framework f ON f.id=v.framework_id
    WHERE f.code=? AND v.version_no=? AND m.code=? ORDER BY i.code`,
    [id, edition, item.id],
  )
  assert.deepEqual(links, [
    { indicator_id: item.id, is_active: 1, source_selection: 'manual' },
    { indicator_id: mapped.id, is_active: 0, source_selection: 'manual' },
    { indicator_id: second.id, is_active: 1, source_selection: 'original' },
  ])
  const remove = async () =>
    admin('deleteQuestion', {
      id,
      kind: 'question',
      item: { id: item.id },
      revisions: revisions(await frames()),
    })
  assert.equal((await remove()).statusCode, 400)
  const f = await frame()
  await save('saveConfig', {
    id,
    revision: f.draftRevision,
    catalog: {
      ...live,
      indicators: live.indicators.map((i) => ({
        ...i,
        questions: i.questions.filter((q) => q !== item.id),
      })),
    },
  })
  assert.equal((await remove()).statusCode, 200)
  await save('publishConfig', { id, revision: (await frame()).draftRevision })
  assert.equal(
    (await frame()).live.questions.some((q) => q.id === item.id),
    false,
  )
  assert.equal(
    (
      await dbRows(
        `SELECT d.entity_id FROM version_definition d JOIN master_entity m ON m.id=d.entity_id
        JOIN framework_version v ON v.id=d.version_id JOIN framework f ON f.id=v.framework_id
        WHERE f.code=? AND v.version_no=? AND m.entity_type='QUESTION' AND m.code=?`,
        [id, edition, item.id],
      )
    ).length,
    1,
  )
  await save('saveDefinition', {
    id,
    kind: 'section',
    item: fv,
    isNew: false,
    categories: [id],
    revisions: revisions(await frames()),
  })
  const mandali = (await frames()).find((f) => f.id === categories[1])
  assert.equal(
    bindSources(mandali.draft).questions.some((q) => q.section === 'FV'),
    false,
  )
  await save('publishConfig', {
    id: mandali.id,
    revision: mandali.draftRevision,
  })
})

test('named assessment cycles isolate forms, dates, pinned versions, history and office reports', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true),
    unit = await login('9000000103'),
    dp = await login('9000000104'),
    mandali = await login('9000000110')
  const legacy = (await unit('state')).body
  assert.equal(legacy.cycle.id, 'initial')
  assert.equal(legacy.assessment.has_submitted, true)
  const values = {
    name: 'National cycle 2027',
    dateFrom: `${pastYear}-01-01`,
    dateTo: `${pastYear}-03-31`,
    status: 'draft',
    bindings: { samithi: 1 },
  }
  assert.equal((await dp('saveCycle', { cycle: values })).statusCode, 403)
  for (const patch of [
    { dateTo: '2026-02-30' },
    { dateTo: firstFutureDate() },
    { bindings: { samithi: 999 } },
    { opensOn: '2027-03-01', closesOn: '2027-02-01' },
  ]) {
    assert.equal(
      (await admin('saveCycle', { cycle: { ...values, ...patch } })).statusCode,
      400,
    )
  }
  const created = await admin('saveCycle', { cycle: values })
  assert.equal(created.statusCode, 200, created.body.error)
  const cycleId = created.body.id
  const savedCycle = created.body.cycles.find((cycle) => cycle.id === cycleId)
  assert.deepEqual(savedCycle, (await admin('state', { cycleId })).body.cycle)
  assert.equal(created.body.auditEvent.action, 'Created assessment cycle')

  assert.equal((await unit('state', { cycleId })).statusCode, 404)
  const edit = async (patch) => {
    const state = (await admin('state', { cycleId })).body
    return admin('saveCycle', { cycle: { ...state.cycle, ...patch } })
  }
  assert.equal((await edit({ status: 'open' })).statusCode, 400)
  assert.equal((await edit({ opensOn: '2999-01-01' })).statusCode, 200)
  const ready = await confirmedCoverage(admin, cycleId, [3912])
  assert.equal(
    (await admin('openCycle', { cycleId, revision: ready.cycle.revision }))
      .statusCode,
    200,
  )
  const pending = (await unit('state', { cycleId })).body
  assert.equal(pending.assessment, null)
  assert.equal(
    (
      await unit('confirm', {
        cycleId,
        field: 'state',
        value: true,
        revision: 0,
      })
    ).statusCode,
    409,
  )
  assert.equal((await edit({ opensOn: null })).statusCode, 200)
  assert.equal((await mandali('state', { cycleId })).statusCode, 404)
  const fresh = (await unit('state')).body
  assert.equal(fresh.cycle.id, cycleId)
  assert.equal(fresh.assessment.has_submitted, false)
  assert.equal(fresh.assessment.version, 1)
  assert.deepEqual(fresh.assessment.source.period, {
    from: values.dateFrom,
    to: values.dateTo,
  })
  assert.equal((await edit({ bindings: { samithi: 2 } })).statusCode, 400)
  assert.equal(
    (await unit('confirm', { field: 'state', value: true, revision: 0 }))
      .statusCode,
    409,
  )
  assert.equal(
    (
      await unit('confirm', {
        cycleId,
        field: 'state',
        value: true,
        revision: 0,
      })
    ).statusCode,
    200,
  )
  const report = (await dp('state', { cycleId })).body.report
  assert.equal(
    report.find((a) => a.phone === '9000000103').has_submitted,
    false,
  )
  assert.equal(
    report.some((a) => a.category === 'bhajan-mandali'),
    false,
  )
  const exported = (await admin('exportReport', { cycleId })).body.records
  assert.equal(exported.length, 1)
  assert.equal(exported[0].cycleName, values.name)
  assert.equal(
    (await dp('viewResponse', { cycleId, phone: '9000000103' })).body.record
      .confirmations.state,
    true,
  )
  assert.equal((await edit({ status: 'closed' })).statusCode, 200)
  const closed = (await unit('state', { cycleId })).body
  assert.equal(closed.cycle.writable, false)
  assert.equal(closed.assessment.confirmations.state, true)
  assert.equal(
    (
      await unit('confirm', {
        cycleId,
        field: 'district',
        value: true,
        revision: 1,
      })
    ).statusCode,
    409,
  )
  const old = (await unit('state', { cycleId: 'initial' })).body
  assert.deepEqual(old.assessment, legacy.assessment)
  assert.ok(
    (await admin('state', { cycleId })).body.audit.some(
      (e) => e.action === 'Created assessment cycle',
    ),
  )
})

test('every published V1.3 field and answer has text in each supported question language', async () => {
  const user = await login('9000000101')
  const dictionaries = {}
  for (const { id } of questionLanguages) {
    const result = await user('questionLanguage', { locale: id })
    assert.equal(result.statusCode, 200)
    dictionaries[id] = result.body.entries
    assert.ok(dictionaries[id]['Unit identity']?.trim())
    assert.notEqual(dictionaries[id]['Unit identity'], 'Unit identity')
    for (const [english, translated] of Object.entries(dictionaries[id])) {
      assert.ok(translated.trim(), id + ': ' + english)
      if (/[a-z]/i.test(english))
        assert.match(
          translated,
          /[^\u0000-\u02ff\u2000-\u206f]/u,
          id + ': ' + english,
        )
    }
  }
  assert.deepEqual(
    questionLanguages.map((l) => l.id),
    ['hi', 'ta', 'te', 'kn', 'ml', 'or', 'mr', 'gu', 'bn', 'pa', 'ne'],
  )
  const withUnsupportedLabel = structuredClone(baseline)
  withUnsupportedLabel.questions[0].label.zz = 'Unsupported translation'
  assert.throws(
    () => validateCatalog(withUnsupportedLabel),
    /supported language/,
  )
  assert.equal(missingQuestionTranslation(baseline, dictionaries), undefined)
  assert.equal(
    (await user('questionLanguage', { locale: 'bogus' })).statusCode,
    400,
  )
  const question = structuredClone(
    baseline.questions.find((q) => q.fields?.length),
  )
  const section = baseline.sections.find((s) => s.id === question.section)
  question.fields[0].label = { en: 'A new question field' }
  const catalog = { sections: [section], questions: [question] }
  assert.match(
    missingQuestionTranslation(catalog, dictionaries),
    /needs translations/,
  )
  assert.equal(
    label({ en: 'Unit identity', ta: 'திருத்தப்பட்ட உரை' }, 'ta', dictionaries.ta),
    'திருத்தப்பட்ட உரை',
  )
  assert.equal(
    label({ en: 'Unit identity' }, 'ta', dictionaries.ta),
    dictionaries.ta['Unit identity'],
  )
})

test('publish reports a missing translation on an active answer choice and keeps the draft editable', async () => {
  const admin = await login('9000000109', true)
  const id = 'language-review'
  assert.equal(
    (
      await admin('cloneFramework', {
        id: 'samithi',
        newId: id,
        label: 'Language review',
      })
    ).statusCode,
    200,
  )
  const getFrame = async () =>
    (await admin('state')).body.frameworks.find((f) => f.id === id)
  const f = await getFrame()
  const sectionRequest = {
    id,
    kind: 'section',
    isNew: true,
    categories: [id],
    revisions: { [id]: f.draftRevision },
    item: { id: 'NEW-SECTION', label: { en: 'Outreach', ta: 'சேவை' } },
  }
  assert.equal((await admin('saveDefinition', sectionRequest)).statusCode, 403)
  const q = f.draft.questions.find((q) => q.id === 'PR-GEOGRAPHY')
  const option = q.options[0]
  option.label = {
    ...option.label,
    en: 'New test option awaiting review',
    ta: 'சோதனை',
  }
  assert.equal(
    (
      await admin('saveConfig', {
        id,
        revision: f.draftRevision,
        catalog: f.draft,
      })
    ).statusCode,
    403,
  )
  delete option.label.ta
  assert.equal(
    (
      await admin('saveConfig', {
        id,
        revision: f.draftRevision,
        catalog: f.draft,
      })
    ).statusCode,
    200,
  )
  const phone = '9000000117'
  const account = {
    phone,
    name: 'Language reviewer',
    role: 'translator',
    active: true,
    rights: ['translate'],
  }
  for (const assignment of [undefined, [], ['en'], ['unknown']]) {
    assert.equal(
      (
        await admin('saveAccount', {
          account: { ...account, translationLanguages: assignment },
        })
      ).statusCode,
      400,
    )
  }
  assert.equal(
    (
      await admin('saveAccount', {
        account: { ...account, translationLanguages: ['ta', 'hi'] },
      })
    ).statusCode,
    200,
  )
  // A translator outside SYSTEM_ADMIN_PHONES cannot use the shared password; the isolated review
  // gives local accounts an operator code instead of an SMS.
  const offered = await call('requestOtp', { phone })
  assert.equal(offered.body.operator, true)
  assert.notEqual(offered.body.method, 'password')
  assert.equal(
    (await call('verifyPassword', { challenge: offered.body.challenge, password: process.env.ADMIN_PASSWORD })).statusCode,
    401,
  )
  const translator = await login(phone, true)
  assert.equal(
    (await translator('saveDefinition', sectionRequest)).statusCode,
    403,
  )
  const { body: workspace } = await translator('state')
  assert.equal(workspace.accounts, undefined)
  assert.equal(workspace.submissions, undefined)
  assert.equal(workspace.audit, undefined)
  assert.deepEqual(Object.keys(workspace.frameworks[0]).sort(), ['id', 'label'])
  assert.deepEqual(workspace.profile.translationLanguages, ['ta', 'hi'])
  assert.equal(
    (await translator('translationList', { id, locale: 'hi' })).statusCode,
    200,
  )
  assert.equal(
    (await translator('translationList', { id, locale: 'te' })).statusCode,
    403,
  )
  const translations = await translator('translationList', { id, locale: 'ta' })
  assert.equal(translations.statusCode, 200)
  const row = translations.body.items.find(
    (i) => i.group === 'questions' && i.id === q.id,
  )
  assert.equal(row.section, q.section)
  assert.ok(translations.body.sections.find((s) => s.id === row.section)?.name)
  const field = row.fields.find((x) => x.english === option.label.en)
  assert.equal(field.status, 'changed')
  assert.ok(field.previousEnglish)
  assert.equal(row.fields.filter((f) => f.status === 'changed').length, 1)
  const args = {
    id,
    locale: 'ta',
    group: row.group,
    itemId: row.id,
    revision: translations.body.revision,
    changes: [{ key: field.key, text: 'சோதனை' }],
    status: 'draft',
  }
  assert.equal(
    (await translator('saveTranslation', { ...args, locale: 'te' })).statusCode,
    403,
  )
  const editor = await login('9000000107', true)
  const approver = await login('9000000108', true)
  assert.equal((await editor('saveTranslation', args)).statusCode, 403)
  assert.equal((await approver('saveTranslation', args)).statusCode, 403)
  assert.equal(
    (await translator('saveTranslation', { ...args, locale: 'en' })).statusCode,
    400,
  )
  assert.equal(
    (
      await translator('saveTranslation', {
        ...args,
        changes: [{ key: 'active', text: 'false' }],
      })
    ).statusCode,
    400,
  )
  assert.equal(
    (await translator('publishConfig', { id, revision: args.revision }))
      .statusCode,
    403,
  )
  assert.equal((await translator('saveAccount', {})).statusCode, 403)
  assert.equal(
    (
      await translator('saveConfig', {
        id,
        revision: args.revision,
        catalog: f.draft,
      })
    ).statusCode,
    403,
  )
  assert.equal((await translator('saveTranslation', args)).statusCode, 200)
  // The editor recognises an out-of-date revision and keeps the translator's work.
  const repeated = await translator('saveTranslation', args)
  assert.equal(repeated.statusCode, 409)
  assert.equal(repeated.body.stale, true)
  const saved = await getFrame()
  const translated = saved.draft.questions
    .find((i) => i.id === row.id)
    .options.find((i) => i.id === option.id)
  assert.equal(translated.label.ta, 'சோதனை')
  assert.equal(translated.label.en, option.label.en)
  const r = await admin('publishConfig', { id, revision: saved.draftRevision })
  assert.equal(r.statusCode, 400)
  assert.ok(r.body.error.includes(q.id + ' / ' + option.id))
  assert.match(r.body.error, /Hindi/)
  assert.doesNotMatch(r.body.error, /Tamil/)
  assert.equal((await getFrame()).published, 0)

  async function review(actor, status) {
    return actor('saveTranslation', {
      ...args,
      revision: (await getFrame()).draftRevision,
      status: undefined,
      changes: [],
      reviews: [{ key: field.key, status }],
    })
  }
  assert.equal((await review(admin, 'approved')).statusCode, 400)
  assert.equal((await review(translator, 'reviewed')).statusCode, 200)
  assert.equal((await review(translator, 'approved')).statusCode, 403)
  assert.equal((await review(admin, 'approved')).statusCode, 200)
  const current = await getFrame()
  const target = current.draft.questions.find((i) => i.id === row.id)
  assert.equal(target.reviewByPhrase[field.key].ta, 'approved')
  assert.equal(target.reviewByPhrase[field.key].hi, 'changed')
  const currentAccount = (await admin('state')).body.accounts.find(
    (a) => a.phone === phone,
  )
  assert.equal(
    (
      await admin('saveAccount', {
        account: { ...currentAccount, translationLanguages: ['hi'] },
      })
    ).statusCode,
    200,
  )
  assert.equal(
    (await translator('translationList', { id, locale: 'ta' })).statusCode,
    403,
  )
  assert.equal((await translator('saveTranslation', args)).statusCode, 403)
  delete target.reviewByPhrase
  assert.equal(
    (
      await admin('saveConfig', {
        id,
        revision: current.draftRevision,
        catalog: current.draft,
      })
    ).statusCode,
    403,
  )
  const hindiEdit = {
    ...args,
    revision: current.draftRevision,
    locale: 'hi',
    changes: [{ key: field.key, text: 'नई हिंदी प्रतिक्रिया' }],
    status: undefined,
    reviews: [],
  }
  assert.equal((await admin('saveTranslation', hindiEdit)).statusCode, 200)
  const hindiList = await admin('translationList', { id, locale: 'hi' })
  const phrase = hindiList.body.items.find((i) => i.group === row.group && i.id === row.id)
    .fields.find((f) => f.key === field.key)
  assert.equal(phrase.text, 'नई हिंदी प्रतिक्रिया')
  assert.equal(phrase.status, 'draft')
  assert.equal((await admin('saveTranslation', {
    ...hindiEdit,
    revision: hindiList.body.revision,
    changes: [],
    reviews: [{ key: field.key, status: 'reviewed' }],
  })).statusCode, 200)
})

test('a changed phrase with complete regional wording needs approval before publication', async () => {
  const {
    missingQuestionTranslation,
    trackEnglishChanges,
    questionLanguages,
    setPhraseStatus,
  } = await import('../server/question-languages.js')
  const regional = Object.fromEntries(
    questionLanguages.map(({ id }) => [id, 'Existing wording']),
  )
  const section = { id: 'p', label: { en: 'Section', ...regional } }
  const prior = {
    id: 'q',
    section: 'p',
    label: { en: 'Old wording', ...regional },
  }
  const item = structuredClone(prior)
  item.label.en = 'New wording'
  const catalog = { sections: [section], questions: [item] }
  trackEnglishChanges(item, prior)
  assert.match(
    missingQuestionTranslation(catalog, {}),
    /needs translation approval/,
  )
  for (const { id } of questionLanguages)
    setPhraseStatus(item, '["label"]', id, 'reviewed')
  assert.match(
    missingQuestionTranslation(catalog, {}),
    /needs translation approval/,
  )
  for (const { id } of questionLanguages)
    setPhraseStatus(item, '["label"]', id, 'approved')
  assert.equal(missingQuestionTranslation(catalog, {}), undefined)
  const approved = structuredClone(item)
  item.label.en = 'Revised again'
  trackEnglishChanges(item, approved)
  assert.equal(item.reviewByPhrase['["label"]'].ta, 'changed')
  assert.equal(approved.reviewByPhrase['["label"]'].ta, 'approved')
})

test('an approver approves the reviewed phrases of one language together', async () => {
  const admin = await login('9000000109', true)
  const id = 'bulk-approval'
  assert.equal(
    (await admin('cloneFramework', { id: 'samithi', newId: id, label: 'Bulk approval' })).statusCode,
    200,
  )
  const list = async (locale) => (await admin('translationList', { id, locale })).body
  const status = async (locale, phrase) =>
    (await list(locale)).items
      .find((i) => i.group === phrase.group && i.id === phrase.itemId)
      .fields.find((f) => f.key === phrase.key).status
  // Two reviewed phrases in different items, and one left as a draft.
  const wording = await list('ta')
  const [first, second, third] = wording.items
    .flatMap((i) => {
      const f = i.fields.find((f) => f.text.trim() && f.status === 'draft')
      return f ? [{ group: i.group, itemId: i.id, key: f.key }] : []
    })
  assert.ok(third)
  for (const phrase of [first, second]) {
    const r = await admin('saveTranslation', {
      id, locale: 'ta', group: phrase.group, itemId: phrase.itemId,
      revision: (await list('ta')).revision, changes: [],
      reviews: [{ key: phrase.key, status: 'reviewed' }],
    })
    assert.equal(r.statusCode, 200, r.body.error)
  }
  const approver = await login('9000000108', true)
  const editor = await login('9000000107', true)
  const { revision } = await list('ta')
  const approve = (actor, params) =>
    actor('approveTranslations', { id, locale: 'ta', revision, phrases: [first, second], ...params })
  assert.equal((await approve(editor)).statusCode, 403)
  assert.equal((await approve(approver, { locale: 'en' })).statusCode, 400)
  assert.equal((await approve(approver, { phrases: [] })).statusCode, 400)
  assert.equal((await approve(approver, { phrases: [first, first] })).statusCode, 400)
  assert.equal((await approve(approver, { phrases: [first, { ...second, key: 'missing' }] })).statusCode, 400)
  // A draft phrase refuses the whole request, so nothing is approved.
  const unreviewed = await approve(approver, { phrases: [first, second, third] })
  assert.equal(unreviewed.statusCode, 400)
  assert.match(unreviewed.body.error, /Only reviewed translations/)
  assert.equal(await status('ta', first), 'reviewed')
  const stale = await approve(approver, { revision: revision - 1 })
  assert.equal(stale.statusCode, 409)
  assert.equal(stale.body.stale, true)
  const done = await approve(approver)
  assert.equal(done.statusCode, 200, done.body.error)
  assert.equal(done.body.approved, 2)
  assert.equal(await status('ta', first), 'approved')
  assert.equal(await status('ta', second), 'approved')
  assert.equal(await status('ta', third), 'draft')
  assert.equal(await status('hi', first), 'draft')
  const again = await approve(approver, { revision: (await list('ta')).revision })
  assert.equal(again.statusCode, 400)
  const audit = (await admin('state')).body.audit.find((e) => e.action === 'approveTranslations')
  assert.equal(audit.actor, '9000000108')
  assert.equal(audit.detail, id + ' · ta · 2 approved')
})

test('a translator marks the draft phrases of one language reviewed together', async () => {
  const admin = await login('9000000109', true)
  const id = 'bulk-review'
  assert.equal(
    (await admin('cloneFramework', { id: 'samithi', newId: id, label: 'Bulk review' })).statusCode,
    200,
  )
  const list = async (locale) => (await admin('translationList', { id, locale })).body
  const status = async (locale, phrase) =>
    (await list(locale)).items
      .find((i) => i.group === phrase.group && i.id === phrase.itemId)
      .fields.find((f) => f.key === phrase.key).status
  // Draft phrases with wording in different items, as the screen sends them.
  const wording = await list('ta')
  const [first, second, third] = wording.items.flatMap((i) => {
    const f = i.fields.find((f) => f.text.trim() && f.status === 'draft')
    return f
      ? [{ group: i.group, itemId: i.id, key: f.key, base: { english: f.english, text: f.text, status: f.status } }]
      : []
  })
  assert.ok(third)
  const { revision } = wording
  const review = (actor, params) =>
    actor('reviewTranslations', { id, locale: 'ta', revision, phrases: [first, second], ...params })
  // A translator reviews only the languages assigned to them.
  const phone = '9000000127'
  assert.equal(
    (
      await admin('saveAccount', {
        account: {
          phone, name: 'Hindi reviewer', role: 'translator', active: true,
          rights: ['translate'], translationLanguages: ['hi'],
        },
      })
    ).statusCode,
    200,
  )
  const hindi = await login(phone, true)
  assert.equal((await review(hindi)).statusCode, 403)
  assert.equal((await review(admin, { locale: 'en' })).statusCode, 400)
  assert.equal((await review(admin, { phrases: [] })).statusCode, 400)
  assert.equal((await review(admin, { phrases: [first, first] })).statusCode, 400)
  assert.equal((await review(admin, { phrases: [first, { ...second, key: 'missing' }] })).statusCode, 400)
  // A phrase that is no longer a draft refuses the whole request, so nothing is marked.
  const saved = await admin('saveTranslation', {
    id, locale: 'ta', group: third.group, itemId: third.itemId,
    revision, changes: [], reviews: [{ key: third.key, status: 'reviewed' }],
  })
  assert.equal(saved.statusCode, 200, saved.body.error)
  const latest = (await list('ta')).revision
  const notDraft = await review(admin, { revision: latest, phrases: [first, third] })
  assert.equal(notDraft.statusCode, 400)
  assert.match(notDraft.body.error, /Only draft translations/)
  assert.equal(await status('ta', first), 'draft')
  // After another save, a phrase that changed since it was shown conflicts.
  const stale = await review(admin, { phrases: [first, third] })
  assert.equal(stale.statusCode, 409)
  assert.equal(stale.body.stale, true)
  // Phrases left unchanged by the other save are still marked.
  const done = await review(admin)
  assert.equal(done.statusCode, 200, done.body.error)
  assert.equal(done.body.reviewed, 2)
  assert.equal(await status('ta', first), 'reviewed')
  assert.equal(await status('ta', second), 'reviewed')
  assert.equal(await status('hi', first), 'draft')
  const again = await review(admin, { revision: (await list('ta')).revision })
  assert.equal(again.statusCode, 400)
  const audit = (await admin('state')).body.audit.find((e) => e.action === 'reviewTranslations')
  assert.equal(audit.actor, '9000000109')
  assert.equal(audit.detail, id + ' · ta · 2 marked reviewed')
})

test('shared questions keep one item code, independent mappings and category-specific drafts', async () => {
  const admin = await login('9000000109', true)
  const categories = ['shared-test-a', 'shared-test-b']
  for (const newId of categories) {
    assert.equal(
      (await admin('cloneFramework', { id: 'samithi', newId, label: newId }))
        .statusCode,
      200,
    )
  }
  const frames = async () =>
    (await admin('state')).body.frameworks.filter((f) =>
      categories.includes(f.id),
    )
  const question = {
    id: 'FV-08',
    section: 'FV',
    type: 'text',
    label: { en: 'Shared wording' },
  }
  const edit = (id, item, scope, list, isNew = false) =>
    admin('saveDefinition', {
      id,
      kind: 'question',
      item,
      scope,
      isNew,
      categories,
      revisions: Object.fromEntries(list.map((f) => [f.id, f.draftRevision])),
    })
  const get = (list, index) =>
    list
      .find((f) => f.id === categories[index])
      .draft.questions.find((q) => q.id === question.id)
  let list = await frames()
  assert.equal(
    (await edit(categories[0], question, 'shared', list, true)).statusCode,
    200,
  )
  list = await frames()
  assert.equal(get(list, 1).label.en, question.label.en)
  assert.equal(
    (await edit(categories[0], question, 'shared', list, true)).statusCode,
    409,
  )
  assert.equal(
    (
      await edit(
        categories[0],
        { ...get(list, 0), indicatorNumber: '01a' },
        'shared',
        list,
      )
    ).statusCode,
    409,
  )
  assert.equal(
    (
      await edit(
        categories[0],
        { ...get(list, 0), section: 'MP' },
        'category',
        list,
      )
    ).statusCode,
    400,
  )
  assert.equal(
    (
      await edit(
        categories[0],
        { ...get(list, 0), indicatorNumber: '09' },
        'shared',
        list,
      )
    ).statusCode,
    200,
  )
  list = await frames()
  assert.equal(get(list, 0).indicatorNumber, '09')
  assert.equal(get(list, 1).indicatorNumber, '09')
  assert.equal(get(list, 0).id, question.id)
  assert.equal(
    (
      await edit(
        categories[0],
        { ...question, id: 'FV-09' },
        'shared',
        list,
        true,
      )
    ).statusCode,
    409,
  )
  assert.equal(
    (
      await edit(
        categories[0],
        { ...get(list, 0), indicatorNumber: '10' },
        'shared',
        list,
      )
    ).statusCode,
    200,
  )
  list = await frames()
  assert.equal(
    (
      await edit(
        categories[0],
        { ...question, id: 'FV-09' },
        'shared',
        list,
        true,
      )
    ).statusCode,
    409,
  )
  const shared = {
    ...get(list, 0),
    label: { en: 'Shared revision' },
    required: true,
  }
  assert.equal(
    (await edit(categories[0], shared, 'shared', list)).statusCode,
    200,
  )
  assert.equal(
    (await edit(categories[0], shared, 'shared', list)).statusCode,
    409,
  )
  list = await frames()
  assert.equal(get(list, 1).label.en, 'Shared revision')
  assert.equal(Boolean(get(list, 1).required), false)
  assert.equal(get(list, 1).reviewByPhrase['["label"]'].ta, 'changed')
  assert.equal(
    (
      await edit(
        categories[1],
        { ...get(list, 1), label: { en: 'Category wording' } },
        'category',
        list,
      )
    ).statusCode,
    200,
  )
  list = await frames()
  const result = await edit(
    categories[0],
    { ...get(list, 0), label: { en: 'Shared revision two' } },
    'shared',
    list,
  )
  assert.equal(result.statusCode, 200)
  assert.deepEqual(result.body.keptVariants, [categories[1]])
  list = await frames()
  assert.equal(get(list, 0).label.en, 'Shared revision two')
  assert.equal(get(list, 1).label.en, 'Category wording')
  assert.ok(list.every((f) => f.published === 0))
})

test('section abbreviations and indicator numbers use a stable namespace across drafts', async () => {
  const { sectionAbbreviation, indicatorNumber, questionId, suggestedNumber } =
    await import('../src/data/definition-codes.js')
  assert.equal(sectionAbbreviation('profile'), 'PR')
  assert.equal(sectionAbbreviation('reflections'), 'REF')
  assert.equal(questionId('FV', '1A'), 'FV-01a')
  assert.equal(questionId('OD', '04'), 'OD-04')
  assert.equal(questionId('OD', '0'), '')
  assert.equal(indicatorNumber({ section: 'FV', id: 'FV-01a' }), '01a')
  assert.equal(
    suggestedNumber('FV', ['FV-01a', 'FV-02', 'MP-10', 'FV-04b']),
    '05',
  )
  const admin = await login('9000000109', true)
  const id = 'samithi'
  async function request(kind, item, action = 'saveDefinition') {
    const { body } = await admin('state')
    return admin(action, {
      id,
      kind,
      item,
      isNew: action === 'saveDefinition',
      categories: [id],
      revisions: Object.fromEntries(
        body.frameworks.map((f) => [f.id, f.draftRevision]),
      ),
    })
  }
  const section = {
    id: 'QA',
    kind: 'pillar',
    label: { en: 'Quality assurance' },
  }
  for (const code of ['PR', 'REF'])
    assert.equal(
      (await request('section', { ...section, id: code })).statusCode,
      409,
    )
  assert.equal((await request('section', section)).statusCode, 200)
  const question = {
    id: 'QA-01a',
    section: 'QA',
    type: 'text',
    label: { en: 'Details' },
  }
  assert.equal(
    (await request('question', { ...question, id: 'FV-999' })).statusCode,
    400,
  )
  assert.equal((await request('question', question)).statusCode, 200)
  assert.equal(
    (await request('question', question, 'deleteQuestion')).statusCode,
    200,
  )
  const { body } = await admin('state')
  assert.ok(body.indicatorCodes.includes(question.id))
  const reused = await request('question', question)
  assert.equal(reused.statusCode, 409)
  // A number in use is corrected in the open editor, not by reloading the draft.
  assert.equal(reused.body.stale, undefined)
})

test('a question moves to another section of a draft with a number under that section', async () => {
  const admin = await login('9000000109', true)
  const state = async (editionId) => (await admin('state', { masterWorkspace: true, editionId })).body
  const live = (await state()).masterEditions.find((v) => v.status === 'PUBLISHED')
  const created = await admin('manageMasterDraft', {
    mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Move test',
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const editionId = created.body.editionId
  const edition = async () => (await state(editionId)).masterEditions.find((v) => v.id === editionId)
  const load = async (id) => (await state(id)).frameworks.find((f) => f.id === 'samithi')
  const original = (await load(editionId)).draft.questions.find((q) => q.id === 'OD-02')
  const save = async (item) => admin('saveMasterDefinition', {
    editionId, kind: 'question', item, revisions: { samithi: (await edition()).revision },
  })
  assert.equal((await save({ ...original, section: 'FV' })).statusCode, 400)
  const taken = await save({ ...original, section: 'FV', indicatorNumber: '01a' })
  assert.equal(taken.statusCode, 409)
  assert.match(taken.body.error, /FV-01a is already assigned/)
  const moved = await save({ ...original, section: 'FV', indicatorNumber: '90' })
  assert.equal(moved.statusCode, 200, moved.body.error)
  assert.equal(moved.body.edit.moved, true)
  assert.deepEqual(moved.body.edit.codes, ['FV-90'])
  const draft = (await load(editionId)).draft
  const pillar = draft.questions.filter((q) => q.section === 'FV')
  assert.equal(pillar.at(-1).id, 'OD-02')
  assert.equal(pillar.at(-1).indicatorNumber, '90')
  assert.ok((await state(editionId)).indicatorCodes.includes('FV-90'))
  // The published version keeps the question in its section, under its code.
  const published = (await load(live.id)).inspection.questions.find((q) => q.id === 'OD-02')
  assert.equal(published.section, 'OD')
  assert.equal(published.indicatorNumber, undefined)
  const { revision } = await edition()
  const removed = await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: revision })
  assert.equal(removed.statusCode, 200, removed.body.error)
})

test('a saved answer choice can be removed only while no published version has it', async () => {
  const admin = await login('9000000109', true)
  const state = async (editionId) => (await admin('state', { masterWorkspace: true, editionId })).body
  const live = (await state()).masterEditions.find((v) => v.status === 'PUBLISHED')
  const created = await admin('manageMasterDraft', {
    mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Choice removal test',
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const editionId = created.body.editionId
  const edition = async () => (await state(editionId)).masterEditions.find((v) => v.id === editionId)
  const current = async () =>
    (await state(editionId)).frameworks.find((f) => f.id === 'samithi').draft.questions.find((q) => q.id === 'OD-02')
  const save = async (item) => admin('saveMasterDefinition', {
    editionId, kind: 'question', item, revisions: { samithi: (await edition()).revision },
  })
  const question = await current()
  const publishedChoice = question.options.at(-1)
  const refused = await save({ ...question, options: question.options.slice(0, -1) })
  assert.equal(refused.statusCode, 400)
  assert.match(refused.body.error, /is in a published version, so it cannot be removed/)
  // A choice added in the draft is saved, and can then be removed again.
  const added = { id: 'draft-only', label: { en: 'Added in the draft' } }
  assert.equal((await save({ ...question, options: [...question.options, added] })).statusCode, 200)
  const withChoice = await current()
  assert.ok(withChoice.options.some((o) => o.id === added.id))
  const dropped = await save({ ...withChoice, options: withChoice.options.filter((o) => o.id !== added.id) })
  assert.equal(dropped.statusCode, 200, dropped.body.error)
  const after = await current()
  assert.deepEqual(after.options.map((o) => o.id), question.options.map((o) => o.id))
  assert.ok(after.options.some((o) => o.id === publishedChoice.id))
  const { revision } = await edition()
  assert.equal(
    (await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: revision })).statusCode,
    200,
  )
})

test('cycle questionnaires link published questions and enforce category-specific options', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true),
    samithi = await login('9000000101'),
    mandali = await login('9000000110')
  const master = (await admin('cycleMaster', { id: 'samithi', version: 1 }))
    .body.catalog
  const question = master.questions.find((q) => q.id === 'PA-04')
  const disabled = question.options[0].id
  const rules = {
    'PA-01': { excluded: true },
    'PA-04': {
      choices: [{ path: [], disabled: [disabled] }],
      answerOptions: {unknown:true,applicable:true},
      settings: { classification: 'C', critical: true, pillarIncluded: false },
    },
  }
  const cycle = {
    name: 'Tailored questionnaire',
    dateFrom: `${pastYear}-07-01`,
    dateTo: `${pastYear}-12-31`,
    status: 'draft',
    bindings: { samithi: 1, 'bhajan-mandali': 1 },
    questionnaire: { samithi: rules },
  }
  assert.equal(
    (await samithi('cycleMaster', { id: 'samithi', version: 1 })).statusCode,
    403,
  )
  for (const bad of [
    { 'new-question': { excluded: true } },
    { 'PA-04': { settings: { label: 'changed' } } },
    { 'PA-04': { choices: [{ path: [], disabled: ['not-in-master'] }] } },
  ]) {
    assert.equal(
      (
        await admin('saveCycle', {
          cycle: { ...cycle, questionnaire: { samithi: bad } },
        })
      ).statusCode,
      400,
    )
  }
  const created = await admin('saveCycle', { cycle })
  assert.equal(created.statusCode, 200, created.body.error)
  const cycleId = created.body.id
  const saved = created.body.cycles.find((c) => c.id === cycleId)
  assert.deepEqual(saved.questionnaire, cycle.questionnaire)
  const included = (category) =>
    saved.coverage[category].reduce((n, section) => n + section.included, 0)
  assert.equal(included('bhajan-mandali') - included('samithi'), 1)
  assert.ok(
    saved.coverage.samithi.every((s) => s.section && s.total >= s.included),
  )

  const impossible = {
    'PA-04': {
      choices: [{ path: [], disabled: question.options.map((o) => o.id) }],
    },
  }
  assert.equal(
    (
      await admin('saveCycle', {
        cycle: {
          ...saved,
          status: 'open',
          questionnaire: { samithi: impossible },
        },
      })
    ).statusCode,
    400,
  )
  const confirmed = await confirmedCoverage(admin, cycleId, [3913, 3914])
  const opened = await admin('openCycle', {
    cycleId,
    revision: confirmed.cycle.revision,
  })
  assert.equal(opened.statusCode, 200, opened.body.error)
  const locked = (await admin('state', { cycleId })).body.cycle
  assert.equal(
    (await admin('saveCycle', { cycle: { ...locked, questionnaire: { samithi: impossible } } }))
      .statusCode,
    400,
  )
  const getState = async (user) => {
    const r = await user('state', { cycleId })
    assert.equal(r.statusCode, 200, r.body.error)
    return r.body
  }
  const [a, b] = await Promise.all([getState(samithi), getState(mandali)])
  const find = (state, id) => state.catalog.questions.find((q) => q.id === id)
  assert.equal(a.cycle.questionnaire, undefined)
  assert.equal(find(a,'PA-04').unknown,true)
  assert.equal(find(a,'PA-04').applicable,true)
  assert.equal(find(a, 'PA-01'), undefined)
  assert.ok(find(b, 'PA-01'))
  assert.equal(
    find(a, 'PA-04').options.find((o) => o.id === disabled).active,
    false,
  )
  assert.notEqual(
    find(b, 'PA-04').options.find((o) => o.id === disabled).active,
    false,
  )
  let revision = a.assessment.revision
  for (const field of ['state', 'district', 'samithi']) {
    const r = await samithi('confirm', {
      cycleId,
      field,
      value: true,
      revision,
    })
    assert.equal(r.statusCode, 200, r.body.error)
    revision = r.body.assessment.revision
  }
  for (const [id, value] of [
    ['PA-01', 'invalid'],
    ['PA-04', [disabled]],
  ]) {
    assert.equal(
      (await samithi('answer', { id, value, revision, cycleId })).statusCode,
      400,
    )
  }
  const allowed = question.options[1].id
  assert.equal(
    (
      await samithi('answer', {
        id: 'PA-04',
        value: [allowed],
        revision,
        cycleId,
      })
    ).statusCode,
    200,
  )
  const review = await admin('viewResponse', { phone: '9000000101', cycleId })
  assert.equal(review.statusCode, 200, review.body.error)
  assert.equal(find(review.body, 'PA-01'), undefined)
  assert.deepEqual(review.body.record.answers['PA-04'], [allowed])
  const { applyCycleQuestions } =
    await import('../server/cycle-questionnaire.js')
  assert.equal(
    applyCycleQuestions(master, saved.questionnaire.samithi).questions.find(
      (q) => q.id === 'PA-04',
    ).indicator.critical,
    true,
  )
  assert.deepEqual(
    (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog,
    master,
  )
})

test('cycle rules preserve eligible master choices on version changes and validate conditional links', async () => {
  const { compatibleCycleRules } =
    await import('../src/data/cycle-questionnaire.js')
  const { validateCycleQuestions, applyCycleQuestions } =
    await import('../server/cycle-questionnaire.js')
  const choices = [{ id: 'yes' }, { id: 'no' }]
  const nested = { id: 'answer', type: 'choice', options: choices }
  const master = {
    sections: [{ id: 'profile' }],
    indicators: [],
    questions: [
      { id: 'first', section: 'profile', type: 'choice', options: choices },
      {
        id: 'second',
        section: 'profile',
        type: 'records',
        fields: [nested],
        when: {
          any: [
            { id: 'first', values: ['yes'] },
            { id: 'source.allow', values: ['yes'] },
          ],
        },
      },
    ],
  }
  const rules = {
    first: { excluded: true },
    second: { choices: [{ path: ['answer'], disabled: ['no'] }] },
  }
  validateCycleQuestions(master, rules, true)
  const catalog = applyCycleQuestions(master, rules)
  assert.deepEqual(
    catalog.questions.map((q) => q.id),
    ['second'],
  )
  assert.equal(
    issue(catalog.questions[0], [{ answer: 'no' }]),
    'Record 1 ·  — Choose an available option.',
  )
  assert.equal(issue(catalog.questions[0], [{ answer: 'yes' }]), '')
  const next = {
    ...master,
    questions: [
      {
        ...master.questions[1],
        fields: [{ ...nested, options: [{ id: 'yes' }] }],
      },
    ],
  }
  assert.deepEqual(compatibleCycleRules(rules, next), {})
  assert.deepEqual(compatibleCycleRules(rules, master), rules)
  const dependent = {
    ...master,
    questions: [
      master.questions[0],
      { ...master.questions[1], when: { id: 'first', values: ['yes'] } },
    ],
  }
  assert.throws(
    () => validateCycleQuestions(dependent, rules, true),
    /second depends on first/,
  )
  assert.throws(
    () =>
      validateCycleQuestions(
        dependent,
        { first: { choices: [{ path: [], disabled: ['yes'] }] } },
        true,
      ),
    /depends on first/,
  )
  assert.throws(
    () =>
      validateCycleQuestions(
        master,
        { first: { excluded: true }, second: { excluded: true } },
        true,
      ),
    /at least one question/,
  )
})

test('a cycle can change the evidence its rules use, within its version', async () => {
  const { validateCycleQuestions, applyCycleQuestions } =
    await import('../server/cycle-questionnaire.js')
  const { cycleQuestionNeeds } = await import('../server/permission-changes.js')
  const master = {
    sections: [{ id: 'profile' }],
    indicators: [],
    indicatorClasses: [{ code: 'C' }],
    dataPoints: [{ id: 'members', label: 'Members', path: 'members', dataType: 'integer' }],
    questions: [
      { id: 'count', section: 'profile', type: 'number', indicator: { classification: 'C', evaluationEnabled: true, questions: [] } },
      { id: 'other', section: 'profile', type: 'number' },
    ],
  }
  const relinked = {
    count: { settings: { questions: ['other'], inputLinks: { other: { source: 'confirmed' } }, dataPoints: ['members'] } },
  }
  validateCycleQuestions(master, relinked, true)
  const { indicator } = applyCycleQuestions(master, relinked).questions[0]
  assert.deepEqual([indicator.questions, indicator.dataPoints], [['other'], ['members']])
  for (const settings of [
    { questions: ['count'] },
    { questions: ['missing'] },
    { questions: ['other', 'other'] },
    { dataPoints: ['missing'] },
    { responseInput: { source: 'elsewhere' } },
    { questions: ['other'], inputLinks: { other: { field: 'missing' } } },
  ])
    assert.throws(
      () => validateCycleQuestions(master, { count: { settings } }, true),
      /Check the evidence/,
      JSON.stringify(settings),
    )
  // Evidence is an assessment criterion, so emptying it needs that permission.
  const linked = { samithi: { count: { settings: { questions: ['other'] } } } }
  const emptied = { samithi: { count: { settings: { questions: [] } } } }
  assert.deepEqual([...cycleQuestionNeeds(linked, emptied)], ['assessment'])
})

test('published question edits preserve submitted choices, wording, sequence and translation release', async () => {
  const admin = await login('9000000109', true)
  const id = 'samithi'
  const history = async () =>
    (
      await admin('viewResponse', {
        cycleId: 'initial',
        phone: '9000000103',
        versionRevision: 0,
      })
    ).body
  const before = await history()
  const choiceId = 'PA-04'
  const question = before.catalog.questions.find((q) => q.id === choiceId)
  const submittedOption = before.record.answers[choiceId][0]
  assert.ok(question.options.find((o) => o.id === submittedOption))
  const frame = async () =>
    (await admin('state', { cycleId: 'initial' })).body.frameworks.find(
      (f) => f.id === id,
    )
  const save = async (action, data) => {
    const f = await frame()
    const r = await admin(action, { id, revision: f.draftRevision, ...data })
    assert.equal(r.statusCode, 200, r.body.error)
  }
  await save('restoreConfig', { version: 1 })
  const catalog = (await frame()).draft
  const hidden = catalog.questions.find((q) => q.id === 'PA-01')
  hidden.active = false
  hidden.label.en = 'Retired wording'
  hidden.help = { en: 'Notes for the retired question.' }
  const q = catalog.questions.find((q) => q.id === choiceId)
  const retired = q.options.find((o) => o.id === submittedOption)
  retired.active = false
  retired.label.en = 'Retired choice'
  q.required = false
  q.instructions = { en: 'Unit identity' }
  q.min = 2
  q.max = 2
  q.options.unshift({
    id: 'another-choice',
    label: { en: 'Unit identity' },
    active: true,
  })
  q.options.reverse()
  const newOrder = q.options.map((o) => o.id)
  catalog.questions.splice(catalog.questions.indexOf(q), 1)
  catalog.questions.splice(catalog.questions.indexOf(hidden), 0, q)
  await save('saveConfig', { catalog })
  await save('publishConfig', {})
  const published = (await frame()).live
  const current = formCatalog(published)
  assert.ok(!current.questions.some((q) => q.id === hidden.id))
  const edited = current.questions.find((item) => item.id === choiceId)
  assert.deepEqual(
    edited.options.map((o) => o.id),
    newOrder,
  )
  assert.equal(edited.required, false)
  assert.equal(edited.instructions.en, 'Unit identity')
  assert.equal(
    published.questions.filter((item) => item.section === q.section)[0].id,
    choiceId,
  )
  assert.equal(issue(edited, []), '')
  assert.match(issue(edited, [submittedOption]), /available option/)
  assert.match(issue(edited, ['another-choice']), /exactly 2/)
  assert.deepEqual(await history(), before)
  const release = before.catalog.translationReleaseId
  assert.ok(Number.isSafeInteger(release))
  const word = 'Unit identity'
  const getPack = async (params = {}) =>
    (await admin('questionLanguage', { locale: 'ta', ...params })).body.entries
  const original = (await getPack({ release }))[word]
  const newer = (
    await query("INSERT INTO translation_release(status) VALUES ('PUBLISHED')")
  ).insertId
  await query(
    "INSERT INTO translation_release_locale(release_id,locale_code) VALUES (?,'en'),(?,'ta')",
    [newer, newer],
  )
  await query(
    `INSERT INTO translation_entry(release_id,key_id,locale_code,content,source_hash,status)
    SELECT ?,t.key_id,t.locale_code,CASE WHEN t.locale_code='ta' THEN 'புதிய சொற்றொடர்' ELSE t.content END,t.source_hash,t.status
    FROM translation_entry t JOIN translation_entry en ON en.key_id=t.key_id AND en.release_id=t.release_id
    WHERE en.locale_code='en' AND en.content=? AND t.release_id=? AND t.locale_code IN ('en','ta')`,
    [newer, word, release],
  )
  assert.notEqual((await getPack())[word], original)
  assert.equal((await getPack({ release }))[word], original)
  // A release with no shared wording in a language, as in a database set up without the
  // seed: the language still opens, with the questions' own translations or English.
  const bare = (
    await query("INSERT INTO translation_release(status) VALUES ('ARCHIVED')")
  ).insertId
  const empty = await admin('questionLanguage', { locale: 'ta', release: bare })
  assert.equal(empty.statusCode, 200)
  assert.deepEqual(empty.body.entries, {})
})

test('record permissions preserve single groups, validate repeated groups and limit fixed lists', () => {
  const group = { type: 'group', required: true, fields: [{ id: 'n', type: 'number', required: true }] }
  const first = { n: 0 }, second = { n: 2 }
  const repeating = { ...group, allowAddRecords: true }
  assert.deepEqual(materialize(group, first), first)
  assert.ok(issue(group, materialize(group, [first, second])))
  assert.deepEqual(materialize(repeating, [first, { ...second, hidden: 1 }]), [first, second])
  assert.equal(issue(repeating, [first, second]), '')
  assert.match(issue(repeating, [first, {}]), /Record 2/)
  assert.equal(issue(repeating, [first, {}], undefined, {}, false), '')

  const fixed = { ...group, type: 'records', allowAddRecords: false, initialRows: [first] }
  assert.deepEqual(materialize(fixed, undefined), [first])
  assert.equal(issue(fixed, [second]), '')
  assert.ok(issue(fixed, [first, second], undefined, {}, false))
  assert.ok(issue(fixed, []))
  const prefilled = { ...fixed, source: 'members', sourceMode: 'prefill' }
  const source = { data: { members: [first, second] } }
  assert.deepEqual(materialize(prefilled, undefined, source), [first, second])
  assert.equal(issue(prefilled, [second, first], source), '')
  const blank = { ...fixed, initialRows: [], minRows: 2 }
  assert.deepEqual(materialize(blank, undefined), [{}, {}])
  assert.ok(issue(blank, [{}, {}]))
  assert.equal(issue({ ...blank, required: false }, [{}, {}]), '')
  assert.equal(issue({ ...fixed, allowAddRecords: undefined }, [first, second]), '')
})

test('optional groups can be skipped and inactive options cannot return through source defaults', () => {
  const group = {
    type: 'group',
    fields: [{ id: 'n', type: 'number', required: true }],
  }
  assert.equal(issue(group, {}), '')
  assert.ok(issue({ ...group, required: true }, {}))
  assert.equal(issue({ ...group, required: true }, { n: 0 }), '')
  assert.equal(
    issue(
      {
        type: 'group',
        required: true,
        fields: [{ id: 'source', type: 'text', source: 'registration', sourceMode: 'readOnly', fallback: 'unavailable' }],
      },
      {},
    ),
    '',
  )
  assert.equal(issue({ type: 'records', minRows: 2, required: false }, []), '')
  const choice = {
    type: 'multi',
    source: 'answer',
    options: [{ id: 'old', active: false }, { id: 'new' }],
  }
  assert.deepEqual(
    materialize(choice, undefined, { data: { answer: ['old', 'new'] } }),
    ['new'],
  )
})

test('both categories can use different versions of the master and keep their own settings', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109')
  const state = async () => {
    const result = await admin('state', { masterWorkspace: true })
    assert.equal(result.statusCode, 200)
    return result.body.frameworks.find((f) => f.id === 'samithi')
  }
  let frame = await state()
  const restore = await admin('restoreConfig', {
    id: frame.id,
    version: 1,
    revision: frame.draftRevision,
  })
  assert.equal(restore.statusCode, 200, restore.body.error)
  frame = await state()
  const question = frame.draft.questions.find((q) => q.id === 'PR-ESTABLISHED')
  const params = {
    kind: 'question',
    item: { ...question, required: !question.required },
    revisions: { samithi: frame.draftRevision },
  }
  const edit = await admin('saveMasterDefinition', params)
  assert.equal(edit.statusCode, 200, edit.body.error)
  const repeated = await admin('saveMasterDefinition', params)
  assert.equal(repeated.statusCode, 409)
  assert.equal(repeated.body.stale, true)
  const saved = await state()
  assert.equal(
    saved.draft.questions.find((q) => q.id === question.id).required,
    !question.required,
  )
  const publish = await admin('publishConfig', {
    id: frame.id,
    revision: saved.draftRevision,
  })
  assert.equal(publish.statusCode, 200, publish.body.error)
  const version = (await state()).published
  assert.ok(version > 1)
  const summary = await admin('masterVersions')
  assert.equal(summary.statusCode, 200, summary.body.error)
  assert.ok(
    summary.body.versions.some(
      (v) => v.version === version && v.questions >= 127,
    ),
  )
  const result = await admin('saveCycle', {
    cycle: {
      name: 'Split master versions',
      dateFrom: `${pastYear + 1}-01-01`,
      dateTo: `${pastYear + 1}-06-30`,
      status: 'draft',
      bindings: { samithi: 1, 'bhajan-mandali': version },
      questionnaire: { 'bhajan-mandali': { 'PA-01': { excluded: true } } },
    },
  })
  assert.equal(result.statusCode, 200, result.body.error)
  const id = result.body.id
  const cycle = result.body.cycles.find((c) => c.id === id)
  assert.deepEqual(cycle.bindingSources, {
    samithi: 'samithi',
    'bhajan-mandali': 'samithi',
  })
  const confirmed = await confirmedCoverage(admin, id, [3913, 3914])
  assert.equal(
    (
      await admin('openCycle', {
        cycleId: id,
        revision: confirmed.cycle.revision,
      })
    ).statusCode,
    200,
  )
  for (const [phone, pinned, required] of [
    ['9000000101', 1, question.required],
    ['9000000110', version, !question.required],
  ]) {
    const user = await login(phone)
    const view = await user('state', { cycleId: id })
    assert.equal(view.statusCode, 200, view.body.error)
    assert.equal(view.body.assessment.version, pinned)
    assert.equal(
      view.body.catalog.questions.find((q) => q.id === question.id).required,
      required,
    )
    assert.equal(
      view.body.catalog.questions.some((q) => q.id === 'PA-01'),
      pinned === 1,
    )
    assert.deepEqual(view.body.assessment.source.period, {
      from: cycle.dateFrom,
      to: cycle.dateTo,
    })
  }
})

// Uses the cycle the test above opens, which leaves PA-01 out for Bhajan Mandalis.
test('framework admins read a questionnaire for a document, as stored or as a cycle shows it', async () => {
  const admin = await login('9000000109')
  const read = (body) => admin('questionnaireDocument', body)
  const versions = (await admin('masterVersions')).body.versions
  const live = versions.find((v) => v.status === 'PUBLISHED')
  const stored = await read({ documentView: 'version', documentVersion: live.id })
  assert.equal(stored.statusCode, 200, stored.body.error)
  assert.equal(stored.body.view, 'version')
  assert.equal(stored.body.framework.code, 'samithi')
  assert.deepEqual([stored.body.version.status, stored.body.version.number], ['PUBLISHED', live.version])
  assert.ok(stored.body.catalog.questions.some((q) => q.id === 'PA-01'))
  assert.equal(typeof stored.body.listNames, 'object')
  const draft = versions.find((v) => v.status === 'DRAFT')
  if (draft) {
    const working = await read({ documentView: 'version', documentVersion: draft.id })
    assert.equal(working.statusCode, 200, working.body.error)
    assert.equal(working.body.version.status, 'DRAFT')
  }
  const cycle = (await admin('state')).body.cycles.find((c) => c.name === 'Split master versions')
  for (const [category, listed] of [['samithi', true], ['bhajan-mandali', false]]) {
    const shown = await read({ documentView: 'cycle', documentCycle: cycle.id, documentCategory: category })
    assert.equal(shown.statusCode, 200, shown.body.error)
    assert.equal(shown.body.cycle.name, 'Split master versions')
    assert.equal(shown.body.category.code, category)
    assert.equal(shown.body.version.number, cycle.bindings[category])
    assert.equal(shown.body.catalog.questions.some((q) => q.id === 'PA-01'), listed)
  }
  assert.equal((await read({ documentView: 'version', documentVersion: 2 ** 40 })).statusCode, 404)
  assert.equal((await read({ documentView: 'version', documentVersion: 'x' })).statusCode, 400)
  assert.equal((await read({ documentView: 'cycle', documentCycle: cycle.id, documentCategory: 'district' })).statusCode, 404)
  const convenor = await login('9000000101')
  assert.equal((await convenor('questionnaireDocument', { documentView: 'version', documentVersion: live.id })).statusCode, 403)
})

test('calendar validations use India dates and allow overlapping reporting periods with a warning', async (t) => {
  await mockParticipatingUnits(t)
  assert.equal(firstFutureDate(new Date('2026-12-31T18:30:00Z')), '2027-01-02')
  const admin = await login('9000000109')
  const year = pastYear + 3
  const draft = {
    name: 'Calendar check',
    dateFrom: year + '-03-01',
    dateTo: year + '-03-31',
    opensOn: null,
    closesOn: null,
    status: 'draft',
    bindings: { samithi: 1 },
  }
  const save = (cycle) => admin('saveCycle', { cycle })
  for (const patch of [
    { opensOn: '2000-01-01' },
    { closesOn: '2000-01-01' },
    { dateFrom: year + '-04-01' },
    { dateTo: firstFutureDate() },
    { dateFrom: '2099-01-01', dateTo: '2099-01-31', opensOn: '2099-01-31' },
  ]) {
    assert.equal(
      (await save({ ...draft, ...patch })).statusCode,
      400,
      JSON.stringify(patch),
    )
  }
  assert.match(
    cycleDateIssue({ ...draft, opensOn: '2026-12-31' }, null, [], '2027-01-02'),
    /later/,
  )
  // The submission window may open today; the reporting period must end before it opens.
  assert.equal(cycleDateIssue({ ...draft, opensOn: '2027-01-01' }, null, [], '2027-01-02'), '')
  assert.match(
    cycleDateIssue({ ...draft, dateFrom: '2026-12-01', dateTo: '2027-01-01' }, null, [], '2027-01-02'),
    /must end before the cycle opens/,
  )
  const historical = {
    ...draft,
    dateFrom: '2000-01-01',
    dateTo: '2000-02-01',
    status: 'open',
  }
  assert.equal(
    cycleDateIssue({ ...historical, status: 'closed' }, historical, []),
    '',
  )
  const drafts = []
  for (const name of ['March A', 'March B']) {
    const result = await save({ ...draft, name })
    assert.equal(result.statusCode, 200, result.body.error)
    drafts.push(result.body.cycles.find((c) => c.id === result.body.id))
  }
  const prepared = await Promise.all(
    drafts.map((c) => confirmedCoverage(admin, c.id, [3912])),
  )
  // Overlapping periods of the same level are allowed: Open cycle warns and opens both.
  assert.deepEqual(prepared.map((s) => s.readiness.overlaps), [[], []])
  const first = await admin('openCycle', { cycleId: prepared[0].cycle.code, revision: prepared[0].cycle.revision })
  assert.equal(first.statusCode, 200, first.body.error)
  const second = (await admin('organisationSnapshot', { cycleId: prepared[1].cycle.code })).body
  assert.deepEqual(second.readiness.overlaps, ['March A'])
  assert.deepEqual(second.readiness.errors, [])
  const opened = await admin('openCycle', { cycleId: prepared[1].cycle.code, revision: second.cycle.revision })
  assert.equal(opened.statusCode, 200, opened.body.error)
  const ongoing = first.body
  const cycle = (await admin('state', { cycleId: ongoing.cycle.code })).body
    .cycle
  assert.equal((await save({ ...cycle, status: 'closed' })).statusCode, 200)
  // The second is completed too, so no other test finds an extra open cycle for this unit.
  const twin = (await admin('state', { cycleId: opened.body.cycle.code })).body.cycle
  assert.equal((await save({ ...twin, status: 'closed' })).statusCode, 200)
  const touching = await save({
    ...draft,
    dateFrom: draft.dateTo,
    dateTo: year + '-04-01',
    bindings: { 'bhajan-mandali': 1 },
  })
  assert.equal(touching.statusCode, 200, touching.body.error)
  assert.equal(
    (
      await save({
        ...draft,
        dateFrom: year + '-04-01',
        dateTo: year + '-04-30',
      })
    ).statusCode,
    200,
  )
})

test('only one master edition can be published at once, including direct database writes', async () => {
  await assert.rejects(
    query(
      "INSERT INTO framework_version(framework_id,version_no,status,translation_release_id) SELECT v.framework_id,9999,'PUBLISHED',v.translation_release_id FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE f.code='samithi' AND v.status='PUBLISHED'",
    ),
    (err) => err.code === 'ER_DUP_ENTRY',
  )
})

test('cycle overrides track individual indicator changes and revert to inherited settings', () => {
  const question = { indicator: { classification: 'C', critical: true } }
  const defaults = cycleSettings(question)
  assert.deepEqual(
    indicatorOverrides(question, { ...defaults, critical: false }),
    { critical: false },
  )
  assert.deepEqual(
    indicatorOverrides(question, { ...defaults, requiredFrequency: 'Monthly' }),
    { requiredFrequency: 'Monthly' },
  )
  assert.equal(indicatorOverrides(question, defaults), null)
  const linked = { indicator: { classification: 'C', questions: ['A'] } }
  const base = cycleSettings(linked)
  assert.deepEqual(indicatorOverrides(linked, { ...base, questions: ['A', 'B'] }), { questions: ['A', 'B'] })
  assert.deepEqual(indicatorOverrides(linked, { ...base, questions: [] }), { questions: [] })
  assert.equal(indicatorOverrides(linked, { ...base, dataPoints: [], inputLinks: {} }), null)
})

test('Sai Connect preview and managed forms use scoped, frozen read-only values', async (t) => {
  const admin = await login('9000000109')
  const demo = await login('9000000101')
  const originalBase = process.env.SAICONNECT_BASE_URL
  const originalKey = process.env.SAICONNECT_API_KEY
  Object.assign(process.env, {
    SAICONNECT_BASE_URL: 'https://sai.example',
    SAICONNECT_API_KEY: 'fixture-token',
  })
  t.after(() => {
    for (const [key, value] of [
      ['SAICONNECT_BASE_URL', originalBase],
      ['SAICONNECT_API_KEY', originalKey],
    ]) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  let requested = [],
    wrongUnit = false
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer fixture-token')
    assert.equal(options.redirect, 'error')
    requested.push(url.pathname)
    if (url.pathname.endsWith('/masters/activities'))
      return Response.json({
        success: true,
        activityMaster: [
          {
            activityTypeId: 1,
            activityTypeName: 'Spiritual Activity',
            activities: [
              { activityId: 10, activityName: 'Active choice', isActive: true },
            ],
          },
        ],
      })
    if (url.pathname.endsWith('/validate-user'))
      return url.searchParams.get('userId') === '654321'
        ? Response.json({
            Success: true,
            Data: {
              MemberID: 5,
              SaiConnectID: '654321',
              RegisteredMobile: '9000000177',
              MemberName: 'Unit convenor',
              Designations: [
                { DesignationID: 7, DesignationName: 'Convenor', Scope: { AdminLevelID: 1, LocaleID: 3912, LocaleName: 'Mapped unit' } },
                { DesignationID: 9, DesignationName: 'District President', Scope: { AdminLevelID: 2, LocaleID: 77, LocaleName: 'Test district' } },
              ],
              CustomRoles: [],
            },
          })
        : new Response('{}', { status: 404 })
    const id = url.pathname.split('/')[4]
    const fromDate = url.searchParams.get('fromDate'),
      toDate = url.searchParams.get('toDate')
    assert.ok(fromDate && toDate)
    return Response.json({
      success: true,
      schemaVersion: '1.0',
      referencePeriod: { fromDate, toDate },
      samithiProfile: {
        samithiId: wrongUnit ? 123 : Number(id),
        samithiName: 'Mapped unit',
      },
      membershipProfile: { gentsSenior: 0 },
      officeBearers: [{ memberName: 'Office holder', memberId: 88222 }],
    })
  })
  assert.equal((await demo('previewSaiConnect')).statusCode, 403)
  // The preview needs a chosen Samithi and a confirmed period, not a cycle.
  assert.equal((await admin('previewSaiConnect', { cycleId: 'initial' })).statusCode, 400)
  assert.equal(
    (await admin('previewSaiConnect', { samithiId: '3912', from: '2026-03-31', to: '2025-04-01' })).statusCode,
    400,
  )
  // The Samithi is searched by name in the latest live organisation snapshot...
  assert.equal((await demo('previewUnits', { search: 'Mapped' })).statusCode, 403)
  assert.equal((await admin('previewUnits', { search: 'a' })).statusCode, 400)
  const units = await admin('previewUnits', { search: 'Mapped' })
  assert.equal(units.statusCode, 200, units.body.error)
  assert.ok(Array.isArray(units.body.units))
  // ...or found from a convenor's Sai Connect ID or mobile number.
  assert.equal((await demo('previewConvenor', { identifier: '654321' })).statusCode, 403)
  assert.equal((await admin('previewConvenor', { identifier: '12' })).statusCode, 400)
  assert.equal((await admin('previewConvenor', { identifier: '111111' })).statusCode, 403)
  const found = await admin('previewConvenor', { identifier: '654321' })
  assert.equal(found.statusCode, 200, found.body.error)
  assert.deepEqual(found.body.units, [{ id: '3912', name: 'Mapped unit', designations: ['Convenor'] }])
  assert.ok(!JSON.stringify(found.body).includes('9000000177'), 'the member\'s mobile stays on the server')
  const preview = await admin('previewSaiConnect', { samithiId: '3912', from: '2025-04-01', to: '2026-03-31' })
  assert.equal(preview.statusCode, 200, preview.body.error)
  assert.ok(requested.includes('/api/v1/samithis/3912/profile'))
  assert.equal(preview.body.unit.samithi, 'Mapped unit')
  assert.equal(preview.body.unit.category, 'samithi')
  assert.equal(preview.body.source.period.from, '2025-04-01')
  assert.equal(preview.body.source.data.membership.gentsSenior, 0)
  assert.equal(preview.body.source.data.activityMasters.spiritual[0].id, '10')
  assert.ok(!JSON.stringify(preview.body).includes('88222'))
  const phone = '9000000198'
  const account = {
    phone,
    role: 'convenor',
    rights: [],
    name: 'Managed convenor',
    district: 'Test',
    state: 'Test',
    samithi: 'Mapped unit',
    category: 'samithi',
  }
  assert.equal((await admin('saveAccount', { account })).statusCode, 200)
  await selectUnit(query, phone, 'initial')
  const convenor = await login(phone, true)
  const state = () => convenor('state', { cycleId: 'initial' })
  const unlinked = await state()
  assert.equal(unlinked.body.assessment.source.status, 'unlinked')
  const listed = (
    await admin('state', { cycleId: 'initial' })
  ).body.accounts.find((a) => a.phone === phone)
  assert.equal(
    (
      await admin('saveAccount', {
        account: { ...listed, saiConnectSamithiId: '7821' },
      })
    ).statusCode,
    200,
  )
  wrongUnit = true
  assert.equal((await state()).statusCode, 503)
  wrongUnit = false
  const ready = await state()
  assert.equal(ready.statusCode, 200, ready.body.error)
  assert.equal(ready.body.assessment.source.provider, 'Sai Connect')
  assert.ok(requested.includes('/api/v1/samithis/7821/profile'))
  const before = requested.length
  let form = ready.body.assessment
  for (const field of ['state', 'district', 'samithi']) {
    form = (
      await convenor('confirm', {
        cycleId: 'initial',
        field,
        value: true,
        revision: form.revision,
      })
    ).body.assessment
  }
  const res = await convenor('answer', {
    cycleId: 'initial',
    id: 'PR-MEMBERSHIP',
    revision: form.revision,
    value: { gentsSeniorSai: 77, gentsSeniorActual: 8, ladiesYouthSai: 22 },
  })
  assert.equal(res.statusCode, 200, res.body.error)
  const answer = res.body.assessment.answers['PR-MEMBERSHIP']
  assert.equal(answer.gentsSeniorSai, 0)
  assert.equal(answer.gentsSeniorActual, 8)
  assert.equal(answer.ladiesYouthSai, null)
  assert.equal((await state()).body.assessment.source.status, 'available')
  assert.equal(requested.length, before)
})

test('profile catalogue import updates only the master draft and preserves existing links', async () => {
  const { execFileSync } = await import('node:child_process')
  const { get, versionCatalog } = await import('../server/store.js')
  const { saiConnectProfilePoints } =
    await import('../server/sai-connect-catalog.js')
  const { pathValue, projectSourceValue, bindSources } =
    await import('../src/framework.js')
  const { formView } = await import('../server/presentation.js')
  const before = await get('framework', 'samithi')
  const published = await versionCatalog(before.id, before.published)
  const original = before.draft || published
  const point = original.dataPoints.find(
    (p) => p.path === 'membership.gentsSenior',
  )
  execFileSync(process.execPath, ['scripts/map-sai-connect.js'])
  const saved = await get('framework', 'samithi')
  const points = saved.draft.dataPoints
  assert.equal(
    points.find((p) => p.id === point.id).path,
    'membershipProfile.gentsSenior',
  )
  assert.equal(
    saved.draft.questions
      .find((q) => q.id === 'PR-MEMBERSHIP')
      .fields.find((f) => f.dataPoint === point.id).source,
    'membershipProfile.gentsSenior',
  )
  assert.deepEqual(
    points.map((p) => p.path).sort(),
    saiConnectProfilePoints.map((p) => p.path).sort(),
  )
  assert.equal(points.length, 121)
  // Activities are grouped by activity type, and Seva Kendras report ownership only as
  // isOwnedByLocalTrust, as the live response does.
  for (const path of ['activityProfile[].activityTypeId', 'activityProfile[].activityTypeName', 'sevaKendras[].isOwnedByLocalTrust'])
    assert.ok(points.some((point) => point.path === path), path)
  for (const path of [
    'activityProfile[].wingId',
    'activityProfile[].wingName',
    'sevaKendras[].isRegistered',
    'sevaKendras[].ownershipType',
    'success',
    'schemaVersion',
    'referencePeriod',
    'referencePeriod.fromDate',
    'referencePeriod.toDate',
  ])
    assert.ok(!points.some((point) => point.path === path), path)
  const sevadal = saved.draft.questions.find((q) => q.id === 'PR-SEVADAL')
  const external = sevadal.fields.find((f) => f.id === 'trainedSai')
  assert.equal(external.source, undefined)
  assert.equal(external.dataPoint, undefined)
  assert.equal(external.sourceMode, 'readOnly')
  assert.equal(external.fallback, 'unavailable')
  const occasional = saved.draft.questions.find((q) => q.id === 'PR-OCC-SP')
  assert.equal(occasional.source, undefined)
  assert.equal(occasional.dataPoint, undefined)
  assert.equal(
    occasional.fields.find((f) => f.id === 'activity').optionsSource,
    'activityMasters.spiritual',
  )
  assert.deepEqual(await versionCatalog(before.id, before.published), published)
  execFileSync(process.execPath, ['scripts/map-sai-connect.js'])
  assert.equal((await get('framework', 'samithi')).revision, saved.revision)

  const path = 'activityProfile[].activities[].occurrences[].totalParticipants'
  const occurrences = [
    { totalParticipants: 0, privateField: 'hidden' },
    { totalParticipants: 8 },
  ]
  const data = {
    activityProfile: [{ activities: [{ occurrences }] }, { activities: [] }],
  }
  assert.deepEqual(pathValue(data, path), [0, 8])
  assert.equal(pathValue({}, path), undefined)
  assert.deepEqual(pathValue({ activityProfile: [] }, path), [])
  const q = {
    id: 'sample',
    section: 'profile',
    label: { en: 'Attendance' },
    type: 'text',
    dataPoint: points.find((p) => p.path === path).id,
  }
  const source = { data, provider: 'Sai Connect' }
  const catalog = bindSources({ ...saved.draft, questions: [q] }, source)
  validateCatalog({ ...catalog, indicators: [] }, null)
  const view = formView({ source, answers: {} }, catalog)
  assert.equal(pathValue(view.source.data, path), '0, 8')
  assert.equal(
    projectSourceValue(catalog.questions[0], pathValue(data, path)),
    '0, 8',
  )
  assert.ok(!JSON.stringify(view.source.data).includes('hidden'))
})

test('deleting a master data point unlinks its draft answer and survives a catalogue import', async () => {
  const { get, versionCatalog } = await import('../server/store.js')
  const { syncProfileCatalog } =
    await import('../server/sai-connect-catalog.js')
  const admin = await login('9000000109')
  const reviewer = await login('9000000104')
  const frame = await get('framework', 'samithi')
  const live = await versionCatalog(frame.id, frame.published)
  const point = frame.draft.dataPoints.find(
    (p) => p.path === 'membershipProfile.gentsSenior',
  )
  const request = { pointId: point.id, revision: frame.revision }
  assert.equal(
    (await reviewer('deleteMasterDataPoint', request)).statusCode,
    403,
  )
  assert.equal(
    (
      await admin('deleteMasterDataPoint', {
        ...request,
        revision: frame.revision - 1,
      })
    ).statusCode,
    409,
  )
  assert.equal((await admin('deleteMasterDataPoint', request)).statusCode, 200)
  const next = await get('framework', 'samithi')
  assert.equal(next.draft.dataPoints.length, frame.draft.dataPoints.length - 1)
  const field = next.draft.questions
    .find((q) => q.id === 'PR-MEMBERSHIP')
    .fields.find((f) => f.id === 'gentsSeniorSai')
  assert.equal(field.source, undefined)
  assert.equal(field.dataPoint, undefined)
  assert.equal(field.fallback, 'unavailable')
  assert.ok(
    !syncProfileCatalog(next.draft).draft.dataPoints.some(
      (p) => p.path === point.path,
    ),
  )
  assert.deepEqual(await versionCatalog(frame.id, frame.published), live)
})

test('named master drafts isolate edits, replacement, translations and publication', async () => {
  const admin = await login('9000000109', true)
  const state = async (editionId) => {
    const response = await admin('state', { masterWorkspace: true, editionId })
    assert.equal(response.statusCode, 200, response.body.error)
    return response.body
  }
  const initial = await state()
  const live = initial.masterEditions.find((v) => v.status === 'PUBLISHED')
  const create = (name) => admin('manageMasterDraft', {
    mode: 'create', sourceId: live.id, sourceRevision: live.revision, name,
  })
  const [first, second] = await Promise.all([create('Outreach'), create('Pilot')])
  for (const r of [first, second]) assert.equal(r.statusCode, 200, r.body.error)
  const a = first.body.editionId, b = second.body.editionId
  const duplicateName = await create('pilot')
  assert.equal(duplicateName.statusCode, 409)
  assert.equal(duplicateName.body.stale, undefined)
  const load = async (id) => (await state(id)).frameworks.find((f) => f.id === 'samithi')
  const frame = await load(a)
  const original = frame.draft.questions.find((q) => q.id === 'PR-ESTABLISHED')
  const changed = { ...original, required: !original.required }
  const edit = (editionId, revision) => admin('saveMasterDefinition', {
    editionId, kind: 'question', item: changed, revisions: { samithi: revision },
  })
  const [update, rename] = await Promise.all([
    edit(a, 0),
    admin('manageMasterDraft', { mode: 'rename', sourceId: b, sourceRevision: 0, name: 'Field pilot' }),
  ])
  assert.equal(update.statusCode, 200, update.body.error)
  assert.equal(rename.statusCode, 200, rename.body.error)
  for (const stale of [await edit(a, 0), await edit(live.id, live.revision)]) {
    assert.equal(stale.statusCode, 409)
    assert.equal(stale.body.stale, true)
  }
  const value = async (id) => (await load(id)).draft.questions.find((q) => q.id === changed.id).required
  assert.equal(await value(a), changed.required)
  assert.equal(await value(b), original.required)
  const replace = (revision) => admin('manageMasterDraft', {
    mode: 'replace', sourceId: a, sourceRevision: 1, targetId: b, targetRevision: revision,
  })
  const staleTarget = await replace(0)
  assert.equal(staleTarget.statusCode, 409)
  assert.equal(staleTarget.body.stale, true)
  const copied = await replace(1)
  assert.equal(copied.statusCode, 200, copied.body.error)
  assert.equal(copied.body.editionId, b)
  assert.equal(await value(b), changed.required)
  const read = async (editionId) => (await admin('translationList', { id: 'samithi', editionId, locale: 'hi' })).body
  const wording = await read(b)
  const section = wording.items.find((i) => i.group === 'sections')
  const phrase = section.fields[0]
  const translation = {
    id: 'samithi', locale: 'hi', group: section.group, itemId: section.id,
    changes: [{ key: phrase.key, text: 'परीक्षण संस्करण' }], reviews: [],
  }
  assert.equal((await admin('saveTranslation', { ...translation, editionId: live.id, revision: live.revision })).statusCode, 409)
  assert.equal((await admin('saveTranslation', { ...translation, editionId: b, revision: wording.revision })).statusCode, 200)
  const regional = async (id) => (await read(id)).items.find((i) => i.group === section.group && i.id === section.id).fields[0].text
  assert.equal(await regional(b), 'परीक्षण संस्करण')
  assert.equal(await regional(a), phrase.text)
  const published = await admin('publishConfig', { id: 'samithi', editionId: a, revision: 1 })
  assert.equal(published.statusCode, 200, published.body.error)
  const latest = await state(a)
  assert.deepEqual(latest.masterEditions.filter((v) => v.status === 'PUBLISHED').map((v) => v.id), [a])
  assert.equal(latest.masterEditions.find((v) => v.id === a).name, 'Outreach')
  assert.equal(latest.masterEditions.find((v) => v.id === b).name, 'Field pilot')
  assert.equal((await load(live.id)).inspection.questions.find((q) => q.id === changed.id).required, original.required)
  assert.equal(await regional(b), 'परीक्षण संस्करण')
  assert.deepEqual(latest.cycles.map((c) => c.bindings), initial.cycles.map((c) => c.bindings))
})

test('discard removes only the selected working draft and rejects stale requests', async () => {
  const admin = await login('9000000109', true)
  const approver = await login('9000000108', true)
  const editions = async () => (await admin('masterVersions')).body.versions
  const before = await editions()
  const live = before.find((v) => v.status === 'PUBLISHED')
  const discard = (user, edition) => user('manageMasterDraft', {
    mode: 'discard', sourceId: edition.id, sourceRevision: edition.revision,
  })
  const created = await admin('manageMasterDraft', {
    mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Discard test',
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const draft = (await editions()).find((v) => v.id === created.body.editionId)
  assert.equal((await discard(approver, draft)).statusCode, 403)
  assert.equal((await discard(admin, live)).statusCode, 409)
  const archived = before.find((v) => v.status === 'ARCHIVED')
  if (archived) assert.equal((await discard(admin, archived)).statusCode, 409)
  const renamed = await admin('manageMasterDraft', {
    mode: 'rename', sourceId: draft.id, sourceRevision: draft.revision, name: 'Renamed test',
  })
  assert.equal(renamed.statusCode, 200, renamed.body.error)
  assert.equal((await discard(admin, draft)).statusCode, 409)
  const current = (await editions()).find((v) => v.id === draft.id)
  const removed = await discard(admin, current)
  assert.equal(removed.statusCode, 200, removed.body.error)
  assert.equal(removed.body.editionId, live.id)
  assert.deepEqual(await editions(), before)
  assert.equal((await discard(admin, current)).statusCode, 404)
  const [event] = await query("SELECT details FROM audit_event WHERE action_code='discardMasterDraft' ORDER BY id DESC LIMIT 1")
  assert.deepEqual(json(event.details).detail, { name: 'Renamed test', draftId: draft.id, sourceId: draft.id })
})

test('an open cycle close date can only be extended to a later date', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109')
  const approver = await login('9000000108', true)
  const year = new Date().getUTCFullYear() + 8 // a future period, opening after it ends
  const created = await admin('saveCycle', {
    cycle: {
      name: 'Extension check', dateFrom: year + '-05-01', dateTo: year + '-05-31',
      opensOn: year + '-06-01', closesOn: year + '-06-30', status: 'draft', bindings: { samithi: 1 },
    },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const extend = (user, closesOn, revision) => user('extendCycleClose', { id, revision, closesOn })
  const ready = await confirmedCoverage(admin, id, [3912])
  assert.equal((await extend(admin, year + '-07-15', ready.cycle.revision)).statusCode, 409)
  const opened = await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })
  assert.equal(opened.statusCode, 200, opened.body.error)
  const cycle = (await admin('state', { cycleId: id })).body.cycle
  assert.equal(cycle.closesOn, year + '-06-30')
  assert.equal((await extend(approver, year + '-07-15', cycle.revision)).statusCode, 403)
  for (const date of [year + '-06-30', year + '-06-10', '2000-01-01', 'soon', ''])
    assert.equal((await extend(admin, date, cycle.revision)).statusCode, 400, date)
  assert.equal((await extend(admin, year + '-07-15', cycle.revision - 1)).statusCode, 409)
  const done = await extend(admin, year + '-07-15', cycle.revision)
  assert.equal(done.statusCode, 200, done.body.error)
  const after = done.body.cycles.find((c) => c.id === id)
  assert.equal(after.closesOn, year + '-07-15')
  for (const key of ['name', 'dateFrom', 'dateTo', 'opensOn', 'status', 'bindings', 'captureId'])
    assert.deepEqual(after[key], cycle[key], key)
  assert.equal(after.revision, cycle.revision + 1)
  assert.equal(done.body.auditEvent.action, 'Extended close date')
  assert.equal(done.body.auditEvent.detail, 'Extension check · ' + year + '-06-30 → ' + year + '-07-15')
  assert.equal((await extend(admin, year + '-08-01', cycle.revision)).statusCode, 409)
  const latest = (await admin('state', { cycleId: id })).body.cycle
  assert.equal((await admin('saveCycle', { cycle: { ...latest, status: 'closed' } })).statusCode, 200)
  const completed = (await admin('state', { cycleId: id })).body.cycle
  assert.equal((await extend(admin, year + '-08-01', completed.revision)).statusCode, 409)
})

test('an in-progress cycle can add units from its linked snapshot without touching existing ones', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109')
  const convenor = await login('9000000103')
  const year = pastYear + 8
  const created = await admin('saveCycle', {
    cycle: { name: 'Coverage extension', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3912])
  const unitAt = (rows, locale) => rows.find((r) => r.kind === 'unit' && Number(r.locale) === locale).unitId
  const extra = unitAt(ready.rows, 3914), covered = unitAt(ready.rows, 3912)
  const extend = (user, units, revision) => user('extendCoverage', { cycleId: id, revision, units })
  assert.equal((await extend(admin, [extra], ready.cycle.revision)).statusCode, 409)
  const opened = await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })
  assert.equal(opened.statusCode, 200, opened.body.error)
  const [cycleRow] = await query('SELECT AssessmentCycleID AS id FROM assessment_cycle WHERE source_code=?', [id])
  const assessments = () => query('SELECT id,unit_id,status,version_id FROM assessment WHERE cycle_id=? ORDER BY unit_id', [cycleRow.id])
  const before = await assessments()
  assert.deepEqual(before.map((a) => a.unit_id), [covered])
  const view = (await admin('organisationSnapshot', { cycleId: id })).body
  assert.equal((await extend(convenor, [extra], view.cycle.revision)).statusCode, 403)
  for (const units of [[], [covered], [extra, covered], [999999]])
    assert.equal((await extend(admin, units, view.cycle.revision)).statusCode, 400, JSON.stringify(units))
  assert.equal((await extend(admin, [extra], view.cycle.revision - 1)).statusCode, 409)
  const added = await extend(admin, [extra], view.cycle.revision)
  assert.equal(added.statusCode, 200, added.body.error)
  assert.equal(added.body.cycle.revision, view.cycle.revision + 1)
  assert.equal(added.body.cycle.status, 'OPEN')
  assert.deepEqual(added.body.rows.filter((r) => r.selected).map((r) => r.unitId).sort(), [covered, extra].sort())
  const after = await assessments()
  assert.deepEqual(after.find((a) => a.unit_id === covered), before[0])
  const fresh = after.find((a) => a.unit_id === extra)
  assert.equal(fresh.status, 'NOT_STARTED')
  assert.equal(fresh.version_id, before[0].version_id)
  assert.equal((await extend(admin, [extra], added.body.cycle.revision)).statusCode, 400)
  const [change] = await query(
    "SELECT c.before_value,c.after_value,i.operation FROM snapshot_change c JOIN snapshot_import i ON i.id=c.import_id WHERE i.cycle_id=? AND c.unit_id=? AND c.attribute='Coverage' ORDER BY c.import_id DESC LIMIT 1",
    [cycleRow.id, extra],
  )
  assert.deepEqual({ ...change }, { before_value: '0', after_value: '1', operation: 'Extend coverage' })
  for (const sql of [
    "UPDATE organisation_snapshot SET selected=0,name='Renamed' WHERE AssessmentCycleID=? AND unit_id=?",
    "UPDATE organisation_snapshot SET name='Renamed' WHERE AssessmentCycleID=? AND unit_id=?",
    'DELETE FROM organisation_snapshot WHERE AssessmentCycleID=? AND unit_id=?',
  ])
    await assert.rejects(query(sql, [cycleRow.id, extra]), /frozen/, sql)
  await assert.rejects(
    query("UPDATE organisation_snapshot SET selected=1,name='Renamed' WHERE AssessmentCycleID=? AND selected=0 LIMIT 1", [cycleRow.id]),
    /frozen/,
  )
  // A covered unit can leave the cycle with a reason, and come back with the same questionnaire.
  const remove = (user, units, revision, reason = 'The unit asked to be excluded') =>
    user('removeCoverage', { cycleId: id, revision, units, reason })
  const revision = added.body.cycle.revision
  assert.equal((await remove(convenor, [extra], revision)).statusCode, 403)
  for (const [units, reason] of [[[], 'Excluded'], [[999999], 'Excluded'], [[extra], '  '], [[extra], 'x'.repeat(301)], [[covered, extra], 'Excluded']])
    assert.equal((await remove(admin, units, revision, reason)).statusCode, 400, JSON.stringify([units, reason.length]))
  assert.equal((await remove(admin, [extra], revision - 1)).statusCode, 409)
  const removed = await remove(admin, [extra], revision)
  assert.equal(removed.statusCode, 200, removed.body.error)
  assert.equal(removed.body.cycle.revision, revision + 1)
  assert.deepEqual(removed.body.rows.filter((r) => r.selected).map((r) => r.unitId), [covered])
  assert.deepEqual(await assessments(), after)
  const [left] = await query(
    "SELECT c.before_value,c.after_value,i.operation,i.explanation FROM snapshot_change c JOIN snapshot_import i ON i.id=c.import_id WHERE i.cycle_id=? AND c.unit_id=? AND c.attribute='Coverage' ORDER BY c.import_id DESC LIMIT 1",
    [cycleRow.id, extra],
  )
  assert.deepEqual({ ...left }, {
    before_value: '1', after_value: '0', operation: 'Remove units',
    explanation: '1 units removed from the in-progress cycle. Their answers are kept. Reason: The unit asked to be excluded',
  })
  const [participant] = await query('SELECT COUNT(*) AS n FROM cycle_participant WHERE cycle_code=? AND unitId=?', [id, extra])
  assert.equal(Number(participant.n), 0)
  const back = await extend(admin, [extra], removed.body.cycle.revision)
  assert.equal(back.statusCode, 200, back.body.error)
  assert.deepEqual(await assessments(), after)
})

test('an opened cycle can change its questions, reopening affected submissions and replacing results after confirmation', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109')
  const convenor = await login('9000000103')
  const { get, put } = await import('../server/store.js')
  const { newForm } = await import('../server/fixtures.js')
  const year = pastYear + 10
  const created = await admin('saveCycle', {
    cycle: {
      name: 'Live questions', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null,
      status: 'draft', bindings: { samithi: 1 }, questionnaire: { samithi: { 'PA-01': { excluded: true } } },
    },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3912])
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  const first = await convenor('state', { cycleId: id })
  assert.equal(first.statusCode, 200, first.body.error)
  assert.equal(first.body.catalog.questions.some((q) => q.id === 'PA-01'), false)
  const form = await get('form', '9000000103:' + id)
  const completed = newForm({ ...form.unit }, 1, baseline, true, form.source)
  const answers = { ...completed.answers }
  delete answers['PA-01']
  assert.equal(await put('form', form.id, { ...form, answers, confirmations: completed.confirmations }, form.revision), true)
  const submitted = await convenor('submit', { cycleId: id, revision: form.revision + 1 })
  assert.equal(submitted.statusCode, 200, submitted.body.error)
  const cycleOf = async () => (await admin('state', { cycleId: id })).body.cycles.find((c) => c.id === id)
  let cycle = await cycleOf()
  assert.equal(cycle.assessmentStarted, false)
  // With automatic reopening switched off, the submission stays submitted and is listed.
  const { saveSetting } = await import('../server/portal-settings.js')
  assert.equal((await admin('state', { cycleId: id })).body.reopenAutomatically, true)
  await saveSetting({ key: 'reopenOnNewQuestions', value: { automatic: false }, revision: 0 }, '9000000109')
  assert.equal((await admin('state', { cycleId: id })).body.reopenAutomatically, false)
  const held = await admin('saveCycle', { cycle: { ...cycle, questionnaire: { samithi: {} } } })
  assert.equal(held.statusCode, 200, held.body.error)
  assert.equal(held.body.questionChange.reopened, 0)
  assert.equal(held.body.questionChange.held.length, 1)
  assert.equal((await convenor('state', { cycleId: id })).body.assessment.has_submitted, true)
  const excludedAgain = await admin('saveCycle', { cycle: { ...(await cycleOf()), questionnaire: { samithi: { 'PA-01': { excluded: true } } } } })
  assert.equal(excludedAgain.statusCode, 200, excludedAgain.body.error)
  await saveSetting({ key: 'reopenOnNewQuestions', value: { automatic: true }, revision: 1 }, '9000000109')
  cycle = await cycleOf()
  const included = await admin('saveCycle', { cycle: { ...cycle, questionnaire: { samithi: {} } } })
  assert.equal(included.statusCode, 200, included.body.error)
  assert.deepEqual(included.body.questionChange, { superseded: 0, reopened: 1, waiting: 0, held: [] })
  const reopened = (await convenor('state', { cycleId: id })).body
  assert.equal(reopened.assessment.has_submitted, false)
  assert.ok(reopened.catalog.questions.some((q) => q.id === 'PA-01'))
  assert.equal(reopened.previousSubmission.record.has_submitted, true)
  const [event] = await query(
    "SELECT operation_detail FROM audit_event WHERE object_type='CYCLE' AND object_id=? AND action_code='Changed questions and settings' ORDER BY id DESC LIMIT 1",
    [id],
  )
  assert.equal(event.operation_detail, 'Assessment not started · 1 submissions reopened')
  const [frozen] = await query(
    `SELECT r.id,a.version_id FROM assessment a JOIN assessment_revision r ON r.assessment_id=a.id
    JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id WHERE c.source_code=? AND r.status='FROZEN'`,
    [id],
  )
  await query(
    "INSERT INTO evaluation_run(revision_id,version_id,engine_version,status,authoritative,reason) VALUES (?,?,'question-assessment-v1','COMPLETE',1,'Test run')",
    [frozen.id, frozen.version_id],
  )
  cycle = await cycleOf()
  assert.equal(cycle.assessmentStarted, true)
  const change = {
    ...cycle,
    questionnaire: { samithi: { 'PA-01': { excluded: true }, 'PA-04': { answerOptions: { unknown: true } } } },
  }
  const refused = await admin('saveCycle', { cycle: change })
  assert.equal(refused.statusCode, 409)
  assert.equal(refused.body.rerunRequired, true)
  const [kept] = await query('SELECT engine_version FROM evaluation_run WHERE revision_id=?', [frozen.id])
  assert.equal(kept.engine_version, 'question-assessment-v1')
  const confirmed = await admin('saveCycle', { cycle: { ...change, confirmRerun: true } })
  assert.equal(confirmed.statusCode, 200, confirmed.body.error)
  assert.deepEqual(confirmed.body.questionChange, { superseded: 1, reopened: 0, waiting: 0, held: [] })
  const [run] = await query('SELECT engine_version,authoritative FROM evaluation_run WHERE revision_id=?', [frozen.id])
  assert.deepEqual({ ...run }, { engine_version: 'question-assessment-v1:superseded', authoritative: 0 })
  assert.equal((await cycleOf()).assessmentStarted, false)
  const [options] = await query(
    'SELECT COUNT(*) AS n FROM cycle_answer_options o JOIN assessment_cycle c ON c.AssessmentCycleID=o.cycle_id WHERE c.source_code=?',
    [id],
  )
  assert.equal(Number(options.n), 1)
  const { writeQuestionRule, replaceQuestionRule } = await import('../server/question-assessment-store.js')
  const { transaction } = await import('../server/database.js')
  const [binding] = await query(
    'SELECT b.cycle_id,b.version_id,b.category_id FROM cycle_framework b JOIN assessment_cycle c ON c.AssessmentCycleID=b.cycle_id WHERE c.source_code=?',
    [id],
  )
  const [entity] = await query(
    "SELECT m.id FROM version_definition d JOIN master_entity m ON m.id=d.entity_id WHERE d.version_id=? AND m.entity_type='QUESTION' ORDER BY m.id LIMIT 1",
    [binding.version_id],
  )
  const full = { rows: [{ input: 'self', op: 'ge', values: ['8'], count: 1 }], join: 'all', min: 1 }
  const criteria = (gateFailure, groups) => ({
    primary: 'self', method: 'value', gateFailure, mapping: [], groups,
    findings: [{ outcome: 'NF', text: 'Finding', action: 'Act', owner: 'Owner' }],
  })
  await transaction((q) => writeQuestionRule(q, binding.version_id, entity.id, criteria('NF', { full }), binding.cycle_id, binding.category_id))
  const [stored] = await query('SELECT id FROM question_assessment_rule WHERE cycle_id=? AND question_id=?', [binding.cycle_id, entity.id])
  await transaction((q) =>
    replaceQuestionRule(q, stored.id, criteria('PF', { full, partial: { ...full, rows: [{ ...full.rows[0], values: ['3'] }] } })))
  const rules = await query('SELECT id,gate_failure FROM question_assessment_rule WHERE cycle_id=? AND question_id=?', [binding.cycle_id, entity.id])
  assert.deepEqual(rules.map((r) => ({ ...r })), [{ id: stored.id, gate_failure: 'PF' }])
  const [groups] = await query('SELECT COUNT(*) AS n FROM question_assessment_group WHERE rule_id=?', [stored.id])
  assert.equal(Number(groups.n), 2)
  const [guidance] = await query('SELECT COUNT(*) AS n FROM question_assessment_guidance WHERE rule_id=?', [stored.id])
  assert.equal(Number(guidance.n), 1)
  // A completed cycle can change settings but cannot gain questions.
  const done = await admin('saveCycle', { cycle: { ...(await cycleOf()), status: 'closed' } })
  assert.equal(done.statusCode, 200, done.body.error)
  const finished = await cycleOf()
  const base = finished.questionnaire.samithi
  const { excluded, ...restored } = base['PA-01']
  assert.equal(excluded, true)
  const adding = await admin('saveCycle', { cycle: { ...finished, questionnaire: { samithi: { ...base, 'PA-01': restored } } } })
  assert.equal(adding.statusCode, 400)
  assert.match(adding.body.error, /cannot be added to a completed/)
  const settings = await admin('saveCycle', {
    cycle: { ...finished, questionnaire: { samithi: { ...base, 'PA-04': { ...base['PA-04'], answerOptions: { unknown: true, applicable: true } } } } },
  })
  assert.equal(settings.statusCode, 200, settings.body.error)
  // A later cycle can show these answers to the convenor, read-only, once the settings allow it.
  const later = await admin('saveCycle', {
    cycle: { name: 'Later questions', dateFrom: year + '-06-01', dateTo: year + '-06-30', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 } },
  })
  assert.equal(later.statusCode, 200, later.body.error)
  const laterReady = await confirmedCoverage(admin, later.body.id, [3912])
  assert.equal((await admin('openCycle', { cycleId: later.body.id, revision: laterReady.cycle.revision })).statusCode, 200)
  assert.equal((await convenor('state', { cycleId: later.body.id })).body.previousCycle, null)
  await saveSetting({ key: 'previousCycleAnswers', value: { convenors: true }, revision: 0 }, '9000000109')
  const reference = (await convenor('state', { cycleId: later.body.id })).body
  assert.equal(reference.previousCycle.cycleName, 'Live questions')
  assert.equal(reference.previousCycle.record.has_submitted, true)
  assert.ok(reference.previousCycle.catalog.questions.length)
  assert.equal(reference.assessment.has_submitted, false)
  await saveSetting({ key: 'previousCycleAnswers', value: { convenors: false }, revision: 1 }, '9000000109')
})

test('an in-progress cycle takes new questions and options from a draft into its own version', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true)
  const convenor = await login('9000000103')
  const year = pastYear + 13
  const created = await admin('saveCycle', {
    cycle: { name: 'Draft additions', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3912])
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  const cycleOf = async () => (await admin('state', { cycleId: id })).body.cycles.find((c) => c.id === id)
  const before = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const [{ n: definitionsBefore }] = await query(
    "SELECT COUNT(*) AS n FROM version_definition d JOIN framework_version v ON v.id=d.version_id JOIN framework f ON f.id=v.framework_id WHERE f.code='samithi' AND v.version_no=1",
  )
  // Write a new question and a new option in a named draft.
  const live = (await admin('masterVersions')).body.versions.find((v) => v.status === 'PUBLISHED')
  const made = await admin('manageMasterDraft', { mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Additions' })
  assert.equal(made.statusCode, 200, made.body.error)
  const editionId = made.body.editionId
  const frame = async () => {
    const { body } = await admin('state', { masterWorkspace: true, editionId })
    return { ...body.frameworks.find((f) => f.id === 'samithi'), draftRevision: body.masterEditions.find((v) => v.id === editionId).revision }
  }
  let draft = await frame()
  // The draft may come from a later version, so pick a question the cycle's version has as it is.
  const sameOptions = (a, b) => JSON.stringify(a.options.map((o) => o.id)) === JSON.stringify(b.options.map((o) => o.id))
  const plain = draft.draft.questions.find((q) => {
    const old = before.questions.find((x) => x.id === q.id)
    return q.type === 'choice' && !q.indicator && !q.when && q.options?.length && q.active !== false && old?.options && sameOptions(q, old)
  })
  assert.ok(plain)
  const { indicatorNumber, ...copy } = structuredClone(plain)
  const fresh = { ...copy, id: plain.id + 'x', label: { en: 'Added question' } }
  const extended = { ...plain, options: [...plain.options, { id: 'added', label: { en: 'Added option' } }] }
  const saved = await admin('saveConfig', {
    id: 'samithi', editionId, revision: draft.draftRevision,
    catalog: { ...draft.draft, questions: [...draft.draft.questions.map((q) => (q.id === plain.id ? extended : q)), fresh] },
  })
  assert.equal(saved.statusCode, 200, saved.body.error)
  // The cycle lists what the draft has that its version lacks.
  assert.equal((await convenor('draftAdditions', { cycleId: id })).statusCode, 403)
  const offer = await admin('draftAdditions', { cycleId: id, draftId: editionId })
  assert.equal(offer.statusCode, 200, offer.body.error)
  assert.equal(offer.body.questions.find((q) => q.id === fresh.id)?.blocked, '')
  assert.ok(offer.body.options.some((o) => o.question === plain.id && !o.path.length && o.option === 'added'))
  const add = (fields) => admin('addFromDraft', { cycleId: id, draftId: editionId, questions: [fresh.id], options: [{ question: plain.id, path: [], option: 'added' }], ...fields })
  assert.equal((await add({ revision: offer.body.revision - 1 })).statusCode, 409)
  assert.equal((await add({ revision: offer.body.revision, questions: ['missing'] })).statusCode, 400)
  const done = await add({ revision: offer.body.revision })
  assert.equal(done.statusCode, 200, done.body.error)
  assert.ok(done.body.cycles >= 1)
  // The version gained them; nothing it had changed.
  const after = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  assert.deepEqual(after.questions.filter((q) => q.id !== fresh.id).map((q) => q.id), before.questions.map((q) => q.id))
  assert.equal(after.questions.find((q) => q.id === fresh.id).label.en, 'Added question')
  assert.deepEqual(after.questions.find((q) => q.id === plain.id).options.map((o) => o.id), [...before.questions.find((q) => q.id === plain.id).options.map((o) => o.id), 'added'])
  for (const q of before.questions)
    if (q.id !== plain.id) assert.deepEqual(after.questions.find((x) => x.id === q.id), q, q.id)
  const [{ n: definitionsAfter }] = await query(
    "SELECT COUNT(*) AS n FROM version_definition d JOIN framework_version v ON v.id=d.version_id JOIN framework f ON f.id=v.framework_id WHERE f.code='samithi' AND v.version_no=1",
  )
  assert.ok(Number(definitionsAfter) > Number(definitionsBefore))
  // They arrive switched off in the cycle, which can then switch them on.
  let cycle = await cycleOf()
  assert.equal(cycle.questionnaire.samithi[fresh.id].excluded, true)
  assert.deepEqual(cycle.questionnaire.samithi[plain.id].choices, [{ path: [], disabled: ['added'] }])
  const again = (await admin('draftAdditions', { cycleId: id, draftId: editionId })).body
  assert.ok(!again.questions.some((q) => q.id === fresh.id) && !again.options.some((o) => o.option === 'added' && o.question === plain.id))
  const { [fresh.id]: off, [plain.id]: limited, ...rest } = cycle.questionnaire.samithi
  const { choices, ...unlimited } = limited
  const switched = await admin('saveCycle', { cycle: { ...cycle, questionnaire: { samithi: { ...rest, ...(Object.keys(unlimited).length && { [plain.id]: unlimited }) } } } })
  assert.equal(switched.statusCode, 200, switched.body.error)
  cycle = await cycleOf()
  assert.equal(cycle.questionnaire.samithi?.[fresh.id], undefined)
  const history = (await admin('state', { cycleId: id })).body.audit || []
  assert.ok(history.some((e) => e.action === 'amendPublishedVersion'))
  const edition = (await admin('masterVersions')).body.versions.find((v) => v.id === editionId)
  assert.equal((await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: edition.revision })).statusCode, 200)
})

test('an in-progress cycle takes approved translation fixes from a draft, and can clear the answers', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true)
  const convenor = await login('9000000103')
  const { get, put } = await import('../server/store.js')
  const { newForm } = await import('../server/fixtures.js')
  const year = pastYear + 17
  const created = await admin('saveCycle', {
    cycle: { name: 'Translation fixes', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3912])
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  // The convenor answers and submits.
  const form = await get('form', '9000000103:' + id)
  const completed = newForm({ ...form.unit }, 1, baseline, true, form.source)
  assert.equal(await put('form', form.id, { ...form, answers: completed.answers, confirmations: completed.confirmations }, form.revision), true)
  assert.equal((await convenor('submit', { cycleId: id, revision: form.revision + 1 })).statusCode, 200)
  const before = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const live = (await admin('masterVersions')).body.versions.find((v) => v.status === 'PUBLISHED')
  const made = await admin('manageMasterDraft', { mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Translation fixes' })
  assert.equal(made.statusCode, 200, made.body.error)
  const editionId = made.body.editionId
  const { body: draftState } = await admin('state', { masterWorkspace: true, editionId })
  const draft = draftState.frameworks.find((f) => f.id === 'samithi').draft
  // Two answered questions whose English is the same in the version and the draft.
  const [first, second] = before.questions.filter((q) => {
    const other = draft.questions.find((x) => x.id === q.id)
    return q.type === 'choice' && !q.when && q.active !== false && !q.sourceMode && other?.label?.en === q.label?.en &&
      typeof completed.answers[q.id] === 'string' && completed.answers[q.id] !== ''
  })
  assert.ok(first && second)
  const key = '["label"]'
  // A translator's fix, reviewed and approved in the draft.
  async function fix(question, locale, text) {
    const list = async () => (await admin('translationList', { id: 'samithi', editionId, locale })).body
    const change = (fields) => admin('saveTranslation', { id: 'samithi', editionId, locale, group: 'questions', itemId: question.id, ...fields })
    assert.equal((await change({ revision: (await list()).revision, changes: [{ key, text }], status: 'draft' })).statusCode, 200)
    for (const status of ['reviewed', 'approved'])
      assert.equal((await change({ revision: (await list()).revision, changes: [], reviews: [{ key, status }] })).statusCode, 200, status)
  }
  await fix(first, 'hi', 'सुधारा गया प्रश्न')
  await fix(second, 'ta', 'திருத்திய கேள்வி')
  assert.equal((await convenor('translationFixes', { cycleId: id })).statusCode, 403)
  const offer = await admin('translationFixes', { cycleId: id, draftId: editionId })
  assert.equal(offer.statusCode, 200, offer.body.error)
  const offered = (question, locale) => offer.body.fixes.find((p) => p.itemId === question.id && p.key === key && p.locale === locale)
  assert.equal(offered(first, 'hi')?.to, 'सुधारा गया प्रश्न')
  assert.equal(offered(second, 'ta')?.to, 'திருத்திய கேள்வி')
  assert.deepEqual(offer.body.answers[first.id], { unsubmitted: 0, submitted: 1 })
  assert.equal(offer.body.writable, true)
  const pick = (question, locale) => ({ group: 'questions', itemId: question.id, key, locale })
  const apply = (fields) => admin('applyTranslationFixes', { cycleId: id, draftId: editionId, revision: offer.body.revision, ...fields })
  assert.equal((await apply({ fixes: [] })).statusCode, 400)
  assert.equal((await apply({ revision: offer.body.revision - 1, fixes: [pick(first, 'hi')] })).statusCode, 409)
  assert.equal((await apply({ fixes: [pick(first, 'te')] })).statusCode, 409)
  assert.equal((await apply({ fixes: [pick(first, 'hi')], effects: { [second.id]: 'clear' } })).statusCode, 400)
  assert.equal((await apply({ fixes: [pick(first, 'hi')], effects: { [first.id]: 'remove' } })).statusCode, 400)
  // Clearing leaves a submitted questionnaire alone.
  const kept = await apply({ fixes: [pick(first, 'hi')], effects: { [first.id]: 'clear' } })
  assert.equal(kept.statusCode, 200, kept.body.error)
  assert.deepEqual([kept.body.fixed, kept.body.cleared, kept.body.reopened], [1, 0, 0])
  let after = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  assert.equal(label(after.questions.find((q) => q.id === first.id).label, 'hi'), 'सुधारा गया प्रश्न')
  assert.equal(after.questions.find((q) => q.id === first.id).label.en, first.label.en)
  for (const q of before.questions)
    if (q.id !== first.id) assert.deepEqual(after.questions.find((x) => x.id === q.id), q, q.id)
  let record = await get('form', '9000000103:' + id)
  assert.equal(record.has_submitted, true)
  assert.equal(record.answers[first.id], completed.answers[first.id])
  // Reopening clears the answer in the submitted questionnaire and keeps the submitted revision.
  const next = (await admin('translationFixes', { cycleId: id, draftId: editionId })).body
  assert.ok(!next.fixes.some((p) => p.itemId === first.id && p.locale === 'hi'))
  const reopened = await admin('applyTranslationFixes', {
    cycleId: id, draftId: editionId, revision: next.revision, fixes: [pick(second, 'ta')], effects: { [second.id]: 'reopen' },
  })
  assert.equal(reopened.statusCode, 200, reopened.body.error)
  assert.deepEqual([reopened.body.fixed, reopened.body.cleared, reopened.body.reopened], [1, 1, 1])
  after = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  assert.equal(label(after.questions.find((q) => q.id === second.id).label, 'ta'), 'திருத்திய கேள்வி')
  record = await get('form', '9000000103:' + id)
  assert.equal(record.has_submitted, false)
  assert.ok([undefined, null, ''].includes(record.answers[second.id]))
  assert.equal(record.answers[first.id], completed.answers[first.id])
  assert.equal(record.history.at(-1).answers[second.id], completed.answers[second.id])
  const history = (await admin('state', { cycleId: id })).body.audit || []
  assert.ok(history.some((e) => e.action === 'applyTranslationFixes'))
  const edition = (await admin('masterVersions')).body.versions.find((v) => v.id === editionId)
  assert.equal((await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: edition.revision })).statusCode, 200)
})

test('an in-progress cycle takes a new answer option into its version and the framework’s drafts, for one or both unit categories', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true)
  const convenor = await login('9000000103')
  const year = pastYear + 18
  const created = await admin('saveCycle', {
    cycle: { name: 'Answer options', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1, 'bhajan-mandali': 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3913, 3914])
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  const before = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const live = (await admin('masterVersions')).body.versions.find((v) => v.status === 'PUBLISHED')
  const made = await admin('manageMasterDraft', { mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Option copies' })
  assert.equal(made.statusCode, 200, made.body.error)
  const editionId = made.body.editionId
  const draftQuestion = async (qid) => {
    const { body } = await admin('state', { masterWorkspace: true, editionId })
    return body.frameworks.find((f) => f.id === 'samithi').draft.questions.find((x) => x.id === qid)
  }
  assert.equal((await convenor('cycleOptions', { cycleId: id })).statusCode, 403)
  const offer = await admin('cycleOptions', { cycleId: id })
  assert.equal(offer.statusCode, 200, offer.body.error)
  assert.ok(offer.body.drafts.includes('Option copies'))
  // Both unit categories are chosen unless the request names some.
  assert.deepEqual(offer.body.chosen, [{ category: 'bhajan-mandali', version: 1 }, { category: 'samithi', version: 1 }])
  assert.deepEqual((await admin('cycleOptions', { cycleId: id, categories: ['samithi'] })).body.chosen, [{ category: 'samithi', version: 1 }])
  assert.equal((await admin('cycleOptions', { cycleId: id, categories: ['district'] })).statusCode, 400)
  // A question no fulfilment rule reads, which the draft has too.
  const evidence = (q) => before.questions.some((o) => o.indicator?.questions?.includes(q.id) || o.indicator?.inputLinks?.[q.id])
  let target
  for (const x of offer.body.targets.filter((x) => !x.path.length)) {
    const q = before.questions.find((y) => y.id === x.question)
    if (!q.indicator && !evidence(q) && (await draftQuestion(x.question))?.options) {
      target = x
      break
    }
  }
  assert.ok(target)
  assert.ok(offer.body.sections.some((s) => s.id === target.section && s.name === target.sectionName))
  const add = (fields) => admin('addCycleOption', {
    cycleId: id, revision: offer.body.revision, question: target.question, path: [], option: 'added-later', label: 'Added later', ...fields,
  })
  assert.equal((await add({ option: '-bad' })).statusCode, 400)
  assert.equal((await add({ revision: offer.body.revision - 1 })).statusCode, 409)
  assert.equal((await add({ option: target.options[0].id })).statusCode, 409)
  const asked = await add({})
  assert.equal(asked.statusCode, 409)
  assert.equal(asked.body.confirmRequired, true)
  assert.match(asked.body.error, /switched on in Answer options for [^.]+ and [^.]+\./)
  assert.match(asked.body.error, /copied into these working drafts: [^.]*Option copies/)
  // Nothing is saved until it is confirmed.
  assert.deepEqual((await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog, before)
  const done = await add({ confirm: true })
  assert.equal(done.statusCode, 200, done.body.error)
  assert.deepEqual(done.body.categories.map((x) => [x.category, x.on]), [['bhajan-mandali', true], ['samithi', true]])
  assert.deepEqual(done.body.versions, [1])
  assert.deepEqual(done.body.drafts.find((d) => d.name === 'Option copies'), { name: 'Option copies', action: 'add', reason: '' })
  // The version has it at the end of the question's answers; nothing else changed.
  const after = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const options = after.questions.find((q) => q.id === target.question).options
  assert.deepEqual(options.map((o) => o.id), [...before.questions.find((q) => q.id === target.question).options.map((o) => o.id), 'added-later'])
  assert.equal(options.at(-1).label.en, 'Added later')
  for (const q of before.questions)
    if (q.id !== target.question) assert.deepEqual(after.questions.find((x) => x.id === q.id), q, q.id)
  // Switched on in this cycle for both categories, off in every other cycle using the version.
  const switchedOff = async (code) => {
    const rows = await query(
      `SELECT a.source_code AS code,c.code AS category,a.policy FROM cycle_framework b JOIN assessment_cycle a ON a.AssessmentCycleID=b.cycle_id
      JOIN framework_version v ON v.id=b.version_id JOIN framework f ON f.id=v.framework_id JOIN category c ON c.id=b.category_id
      WHERE f.code='samithi' AND v.version_no=1`,
    )
    return rows.map((r) => [r.code, r.category, (json(r.policy)?.questionnaire?.[r.category]?.[target.question]?.choices || [])
      .some((c) => !c.path.length && c.disabled.includes(code))])
  }
  const states = await switchedOff('added-later')
  assert.equal(states.filter(([code]) => code === id).length, 2)
  for (const [code, category, off] of states) assert.equal(off, code !== id, code + ' ' + category)
  // The draft has it too, and a second add with the same code is refused.
  assert.equal((await draftQuestion(target.question)).options.at(-1).id, 'added-later')
  const next = (await admin('cycleOptions', { cycleId: id })).body
  assert.ok(next.targets.find((x) => x.question === target.question && !x.path.length).options.some((o) => o.id === 'added-later'))
  assert.equal((await add({ revision: next.revision, confirm: true })).statusCode, 409)
  // Another option for Samithi only is switched off for Bhajan Mandali in this cycle.
  const single = await add({ revision: next.revision, categories: ['samithi'], option: 'samithi-only', label: 'Samithi only', confirm: true })
  assert.equal(single.statusCode, 200, single.body.error)
  assert.deepEqual(single.body.categories.map((x) => [x.category, x.on]), [['samithi', true]])
  for (const [code, category, off] of await switchedOff('samithi-only'))
    assert.equal(off, code !== id || category !== 'samithi', code + ' ' + category)
  const history = (await admin('state', { cycleId: id })).body.audit || []
  assert.ok(history.some((e) => e.action === 'addCycleOption'))
  const edition = (await admin('masterVersions')).body.versions.find((v) => v.id === editionId)
  assert.equal((await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: edition.revision })).statusCode, 200)
})

test('an in-progress cycle reorders a question’s answer options in its version and the framework’s drafts', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true)
  const convenor = await login('9000000103')
  const year = pastYear + 20
  const created = await admin('saveCycle', {
    cycle: { name: 'Answer order', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1, 'bhajan-mandali': 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3913, 3914])
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  const before = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const live = (await admin('masterVersions')).body.versions.find((v) => v.status === 'PUBLISHED')
  const made = await admin('manageMasterDraft', { mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Order copies' })
  assert.equal(made.statusCode, 200, made.body.error)
  const editionId = made.body.editionId
  const draftQuestion = async (qid) => {
    const { body } = await admin('state', { masterWorkspace: true, editionId })
    return body.frameworks.find((f) => f.id === 'samithi').draft.questions.find((x) => x.id === qid)
  }
  const offer = (await admin('cycleOptions', { cycleId: id })).body
  const target = offer.targets.find((x) => !x.path.length && x.options.length > 2)
  assert.ok(target)
  const old = target.options.map((o) => o.id)
  const order = [...old].reverse()
  assert.equal((await convenor('reorderCycleOptions', { cycleId: id, revision: offer.revision, question: target.question, order })).statusCode, 403)
  const reorder = (fields) => admin('reorderCycleOptions', { cycleId: id, revision: offer.revision, question: target.question, path: [], order, ...fields })
  assert.equal((await reorder({ order: order.slice(1) })).statusCode, 409)
  assert.equal((await reorder({ order: [...order, order[0]] })).statusCode, 400)
  assert.equal((await reorder({ order: old })).statusCode, 400)
  assert.equal((await reorder({ revision: offer.revision - 1 })).statusCode, 409)
  const asked = await reorder({})
  assert.equal(asked.statusCode, 409)
  assert.equal(asked.body.confirmRequired, true)
  assert.match(asked.body.error, /Only the order respondents see changes/)
  assert.match(asked.body.error, /copied into these working drafts: [^.]*Order copies/)
  // Nothing is saved until it is confirmed.
  assert.deepEqual((await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog, before)
  const done = await reorder({ confirm: true })
  assert.equal(done.statusCode, 200, done.body.error)
  assert.deepEqual(done.body.versions, [1])
  assert.deepEqual(done.body.order, order)
  assert.deepEqual(done.body.drafts.find((d) => d.name === 'Order copies'), { name: 'Order copies', action: 'copy', reason: '' })
  // The version shows the options in the new order; nothing else changed.
  const after = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const options = after.questions.find((q) => q.id === target.question).options
  assert.deepEqual(options.map((o) => o.id), order)
  const unchanged = before.questions.find((q) => q.id === target.question).options
  for (const o of options) assert.deepEqual(o, unchanged.find((x) => x.id === o.id), o.id)
  for (const q of before.questions)
    if (q.id !== target.question) assert.deepEqual(after.questions.find((x) => x.id === q.id), q, q.id)
  assert.deepEqual((await draftQuestion(target.question)).options.map((o) => o.id), order)
  // The same order again is refused, and the cycle's history has the change.
  const next = (await admin('cycleOptions', { cycleId: id })).body
  assert.equal((await reorder({ revision: next.revision, confirm: true })).statusCode, 400)
  const history = (await admin('state', { cycleId: id })).body.audit || []
  assert.ok(history.some((e) => e.action === 'reorderCycleOptions'))
  // Put the published order back, for the other tests.
  assert.equal((await reorder({ revision: next.revision, order: old, confirm: true })).statusCode, 200)
  const edition = (await admin('masterVersions')).body.versions.find((v) => v.id === editionId)
  assert.equal((await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: edition.revision })).statusCode, 200)
})

test('an in-progress cycle changes answer limits in its version and the framework’s drafts, clearing the answers they refuse', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true)
  const convenor = await login('9000000103')
  const { get, put } = await import('../server/store.js')
  const { newForm } = await import('../server/fixtures.js')
  const year = pastYear + 19
  const created = await admin('saveCycle', {
    cycle: { name: 'Answer limits', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3912])
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  // The convenor submits a year no other test gives, so only this questionnaire is outside the new maximum.
  const question = 'PR-ESTABLISHED'
  const form = await get('form', '9000000103:' + id)
  const completed = newForm({ ...form.unit }, 1, baseline, true, form.source)
  const answers = { ...completed.answers, [question]: 2999 }
  assert.equal(await put('form', form.id, { ...form, answers, confirmations: completed.confirmations }, form.revision), true)
  assert.equal((await convenor('submit', { cycleId: id, revision: form.revision + 1 })).statusCode, 200)
  const before = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const live = (await admin('masterVersions')).body.versions.find((v) => v.status === 'PUBLISHED')
  const made = await admin('manageMasterDraft', { mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Limit copies' })
  assert.equal(made.statusCode, 200, made.body.error)
  const editionId = made.body.editionId
  const draftQuestion = async () => {
    const { body } = await admin('state', { masterWorkspace: true, editionId })
    return body.frameworks.find((f) => f.id === 'samithi').draft.questions.find((x) => x.id === question)
  }
  assert.equal((await convenor('cycleLimits', { cycleId: id })).statusCode, 403)
  const offer = await admin('cycleLimits', { cycleId: id })
  assert.equal(offer.statusCode, 200, offer.body.error)
  assert.ok(offer.body.targets.some((x) => x.question === question && !x.path.length && x.type === 'number'))
  assert.ok(offer.body.drafts.includes('Limit copies'))
  const { detail } = (await admin('cycleLimits', { cycleId: id, question })).body
  assert.deepEqual(detail.settings, limitSettings(before.questions.find((q) => q.id === question)))
  const change = (fields) => admin('changeCycleLimits', { cycleId: id, revision: offer.body.revision, question, path: [], ...fields })
  assert.equal((await change({ settings: { label: 'x' } })).statusCode, 400)
  assert.equal((await change({ settings: { min: 5, max: 2 } })).statusCode, 400)
  assert.equal((await change({ settings: { minDate: '2020-01-01' } })).statusCode, 400)
  assert.equal((await change({ revision: offer.body.revision - 1, settings: { max: 2998 } })).statusCode, 409)
  const asked = await change({ settings: { max: 2998 } })
  assert.equal(asked.statusCode, 409)
  assert.equal(asked.body.confirmRequired, true)
  assert.match(asked.body.error, /Answer limits: 1 submitted questionnaire has an answer to PR-ESTABLISHED that the new limits do not accept/)
  assert.match(asked.body.error, /copied into these working drafts: [^.]*Limit copies/)
  // Nothing is saved until it is confirmed.
  assert.deepEqual((await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog, before)
  const done = await change({ settings: { max: 2998 }, confirm: true })
  assert.equal(done.statusCode, 200, done.body.error)
  assert.deepEqual(done.body.versions, [1])
  assert.deepEqual(done.body.cycles.find((x) => x.name === 'Answer limits'), { name: 'Answer limits', cleared: 1, reopened: 1 })
  assert.equal(done.body.cycles.reduce((n, x) => n + x.cleared, 0), 1)
  assert.deepEqual(done.body.drafts.find((d) => d.name === 'Limit copies'), { name: 'Limit copies', action: 'copy', reason: '' })
  // The version has the new maximum; nothing else in it changed.
  const after = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  assert.equal(after.questions.find((q) => q.id === question).max, 2998)
  assert.deepEqual({ ...after.questions.find((q) => q.id === question), max: undefined }, { ...before.questions.find((q) => q.id === question), max: undefined })
  for (const q of before.questions)
    if (q.id !== question) assert.deepEqual(after.questions.find((x) => x.id === q.id), q, q.id)
  // The submitted questionnaire is reopened with the answer cleared; the submission keeps it.
  const record = await get('form', '9000000103:' + id)
  assert.equal(record.has_submitted, false)
  assert.ok([undefined, null, ''].includes(record.answers[question]))
  assert.equal(record.history.at(-1).answers[question], 2999)
  assert.equal((await draftQuestion()).max, 2998)
  // Back to the published limits: a looser limit refuses nothing, so nothing is cleared.
  const next = (await admin('cycleLimits', { cycleId: id })).body
  const restored = await change({ revision: next.revision, settings: { max: null }, confirm: true })
  assert.equal(restored.statusCode, 200, restored.body.error)
  assert.equal(restored.body.cycles.reduce((n, x) => n + x.cleared, 0), 0)
  assert.deepEqual((await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog, before)
  assert.equal((await draftQuestion()).max, undefined)
  const history = (await admin('state', { cycleId: id })).body.audit || []
  assert.ok(history.some((e) => e.action === 'changeCycleLimits'))
  const edition = (await admin('masterVersions')).body.versions.find((v) => v.id === editionId)
  assert.equal((await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: edition.revision })).statusCode, 200)
})

test('a deactivated cycle refuses submissions and assessment, keeps its submissions read-only and can be reactivated', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109')
  const convenor = await login('9000000103')
  const { get, put } = await import('../server/store.js')
  const { newForm } = await import('../server/fixtures.js')
  const year = pastYear + 11
  const created = await admin('saveCycle', {
    cycle: { name: 'Deactivation check', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const toggle = (user, active, revision) => user('setCycleActive', { id, revision, active })
  const ready = await confirmedCoverage(admin, id, [3912])
  assert.equal((await toggle(admin, false, ready.cycle.revision)).statusCode, 409)
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  assert.equal((await convenor('state', { cycleId: id })).statusCode, 200)
  const form = await get('form', '9000000103:' + id)
  const completed = newForm({ ...form.unit }, 1, baseline, true, form.source)
  assert.equal(await put('form', form.id, { ...form, answers: completed.answers, confirmations: completed.confirmations }, form.revision), true)
  assert.equal((await convenor('submit', { cycleId: id, revision: form.revision + 1 })).statusCode, 200)
  const cycleOf = async () => (await admin('state', { cycleId: id })).body.cycles.find((c) => c.id === id)
  const policy = async () => {
    const [{ policy: stored }] = await query('SELECT policy FROM assessment_cycle WHERE source_code=?', [id])
    return typeof stored === 'string' ? JSON.parse(stored) : stored
  }
  const before = await cycleOf()
  const storedBefore = await policy()
  assert.equal(before.deactivated, false)
  assert.equal(before.writable, true)
  assert.equal((await toggle(convenor, false, before.revision)).statusCode, 403)
  assert.equal((await toggle(admin, 'no', before.revision)).statusCode, 400)
  assert.equal((await toggle(admin, true, before.revision)).statusCode, 409)
  assert.equal((await toggle(admin, false, before.revision - 1)).statusCode, 409)
  const off = await toggle(admin, false, before.revision)
  assert.equal(off.statusCode, 200, off.body.error)
  assert.equal(off.body.auditEvent.action, 'Deactivated assessment cycle')
  const deactivated = off.body.cycles.find((c) => c.id === id)
  assert.equal(deactivated.deactivated, true)
  assert.equal(deactivated.writable, false)
  assert.equal(deactivated.revision, before.revision + 1)
  for (const key of ['name', 'status', 'dateFrom', 'dateTo', 'bindings', 'captureId', 'questionnaire'])
    assert.deepEqual(deactivated[key], before[key], key)
  assert.equal((await toggle(admin, false, deactivated.revision)).statusCode, 409)
  const view = (await convenor('state', { cycleId: id })).body
  assert.equal(view.cycle.deactivated, true)
  assert.equal(view.cycle.writable, false)
  assert.equal(view.assessment.has_submitted, true)
  const latest = await get('form', '9000000103:' + id)
  await assert.rejects(put('form', latest.id, { ...latest, has_submitted: false }, latest.revision), /closed for submissions/)
  const assessed = await admin('runQuestionAssessment', { cycleId: id, requestKey: 'deactivated-' + id })
  assert.equal(assessed.statusCode, 409, assessed.body.error)
  assert.match(assessed.body.error, /deactivated/)
  const card = (await admin('trackerCycles')).body.cards.find((c) => c.id === id)
  assert.equal(card.deactivated, true)
  const on = await toggle(admin, true, deactivated.revision)
  assert.equal(on.statusCode, 200, on.body.error)
  assert.equal(on.body.auditEvent.action, 'Reactivated assessment cycle')
  const reactivated = on.body.cycles.find((c) => c.id === id)
  assert.equal(reactivated.deactivated, false)
  assert.equal(reactivated.writable, true)
  assert.deepEqual(await policy(), storedBefore)
  assert.equal((await admin('trackerCycles')).body.cards.find((c) => c.id === id).deactivated, false)
})

test('a cycle can offer its own languages to its respondents, replacing the portal-wide list', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109')
  const convenor = await login('9000000103')
  const year = pastYear + 16
  const created = await admin('saveCycle', {
    cycle: { name: 'Cycle languages check', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 } },
  })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const ready = await confirmedCoverage(admin, id, [3912])
  assert.equal((await admin('openCycle', { cycleId: id, revision: ready.cycle.revision })).statusCode, 200)
  const cycleOf = async () => (await admin('state', { cycleId: id })).body.cycles.find((c) => c.id === id)
  const policy = async () => {
    const [{ policy: stored }] = await query('SELECT policy FROM assessment_cycle WHERE source_code=?', [id])
    return typeof stored === 'string' ? JSON.parse(stored) : stored
  }
  const set = (user, languages, revision) => user('setCycleLanguages', { id, revision, languages })
  const before = await cycleOf()
  const storedBefore = await policy()
  assert.equal(before.languages, null)
  assert.equal((await convenor('state', { cycleId: id })).body.cycle.languages, null)
  const all = Object.fromEntries(questionLanguages.map(({ id }) => [id, true]))
  const own = { ...all, ne: false, hi: false }
  assert.equal((await set(convenor, own, before.revision)).statusCode, 403)
  assert.equal((await convenor('cycleLanguageGaps', { id, locales: ['ne'] })).statusCode, 403)
  for (const languages of [{ ta: true }, { ...own, en: true }, { ...own, ne: 'no' }, 'ta', undefined])
    assert.equal((await set(admin, languages, before.revision)).statusCode, 400)
  for (const locales of [undefined, [], ['en'], ['zz'], ['ta', 'ta']])
    assert.equal((await admin('cycleLanguageGaps', { id, locales })).statusCode, 400)
  const gaps = await admin('cycleLanguageGaps', { id, locales: ['ne', 'ta'] })
  assert.equal(gaps.statusCode, 200, gaps.body.error)
  assert.deepEqual(Object.keys(gaps.body.gaps), ['ne', 'ta'])
  for (const g of [...gaps.body.gaps.ne, ...gaps.body.gaps.ta]) {
    assert.equal(typeof g.framework, 'string')
    assert.ok(Number.isSafeInteger(g.version))
    assert.ok(g.missing + g.unapproved > 0)
  }
  assert.equal((await set(admin, own, before.revision - 1)).statusCode, 409)
  assert.equal((await set(admin, null, before.revision)).statusCode, 400)
  const saved = await set(admin, own, before.revision)
  assert.equal(saved.statusCode, 200, saved.body.error)
  assert.equal(saved.body.auditEvent.action, 'Changed cycle languages')
  assert.match(saved.body.auditEvent.detail, /^Cycle languages check · Languages in this cycle: English, .* · Not available: Hindi, Nepali$/)
  const changed = saved.body.cycles.find((c) => c.id === id)
  assert.deepEqual(changed.languages, own)
  assert.equal(changed.revision, before.revision + 1)
  for (const key of ['name', 'status', 'dateFrom', 'dateTo', 'bindings', 'captureId', 'questionnaire', 'deactivated'])
    assert.deepEqual(changed[key], before[key], key)
  // Respondents receive the cycle's own list; other cycles keep the portal-wide one.
  const view = (await convenor('state', { cycleId: id })).body
  assert.deepEqual(view.cycle.languages, own)
  assert.ok(view.cycles.filter((c) => c.id !== id).every((c) => c.languages === null))
  assert.equal((await set(admin, own, changed.revision)).statusCode, 400)
  const back = await set(admin, null, changed.revision)
  assert.equal(back.statusCode, 200, back.body.error)
  assert.equal(back.body.auditEvent.detail, 'Cycle languages check · Languages follow the portal settings')
  assert.equal(back.body.cycles.find((c) => c.id === id).languages, null)
  assert.deepEqual(await policy(), storedBefore)
})

test('the split editing permissions each allow only their own part of a change', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109', true)
  const account = async (phone, rights) => {
    const saved = await admin('saveAccount', { account: { phone, name: 'Split ' + phone, role: 'admin', active: true, rights } })
    assert.equal(saved.statusCode, 200, saved.body.error)
    return login(phone, true)
  }
  const points = await account('9000000131', ['dataPoints'])
  const criteria = await account('9000000132', ['assessment'])
  const cycles = await account('9000000133', ['cycles'])
  const legacy = await account('9000000134', ['configure', 'audit'])
  assert.deepEqual((await legacy('state', { masterWorkspace: true })).body.rights, ['frameworks', 'assessment', 'cycles', 'dataPoints', 'audit'])
  // Portal settings need their own permission; managing accounts and access includes it.
  assert.equal((await legacy('portalSettings')).statusCode, 403)
  const settings = await admin('portalSettings')
  assert.equal(settings.statusCode, 200, settings.body.error)
  assert.deepEqual(settings.body.settings.responseVisibility, { district: true, state: true, national: true })
  const versions = (await admin('masterVersions')).body.versions
  const live = versions.find((v) => v.status === 'PUBLISHED')
  const created = await admin('manageMasterDraft', { mode: 'create', sourceId: live.id, sourceRevision: live.revision, name: 'Split permissions' })
  assert.equal(created.statusCode, 200, created.body.error)
  const editionId = created.body.editionId
  // A named draft's revision is the edition's own, as the editor uses it.
  const frame = async () => {
    const { body } = await admin('state', { masterWorkspace: true, editionId })
    const stored = body.frameworks.find((f) => f.id === 'samithi')
    return { ...stored, draftRevision: body.masterEditions.find((v) => v.id === editionId).revision }
  }
  let draft = await frame()
  // Data points: their own changes only.
  const point = draft.draft.dataPoints[0]
  const pointChange = (catalog) => ({ ...catalog, dataPoints: catalog.dataPoints.map((p) => p.id === point.id ? { ...p, label: { ...p.label, en: 'Renamed point' } } : p) })
  const questionChange = (catalog) => ({ ...catalog, questions: catalog.questions.map((q, i) => i ? q : { ...q, label: { ...q.label, en: 'Renamed question' } }) })
  const config = (user, catalog) => user('saveConfig', { id: 'samithi', editionId, revision: draft.draftRevision, catalog })
  assert.equal((await config(cycles, pointChange(draft.draft))).statusCode, 403)
  assert.equal((await config(points, questionChange(draft.draft))).statusCode, 403)
  assert.equal((await config(points, questionChange(pointChange(draft.draft)))).statusCode, 403)
  const savedPoint = await config(points, pointChange(draft.draft))
  assert.equal(savedPoint.statusCode, 200, savedPoint.body.error)
  draft = await frame()
  assert.equal(draft.draft.dataPoints.find((p) => p.id === point.id).label.en, 'Renamed point')
  assert.equal((await points('saveMasterDefinition', { editionId, kind: 'question', item: draft.draft.questions[0], revisions: { samithi: draft.draftRevision } })).statusCode, 403)
  // Assessment criteria: the evidence, rule and notes of an indicator, and nothing else.
  const define = (user, item) => user('saveMasterDefinition', { editionId, kind: 'question', item, revisions: { samithi: draft.draftRevision } })
  const { defaultIndicatorSettings } = await import('../src/data/cycle-questionnaire.js')
  const plainQuestion = draft.draft.questions.find((q) => q.type === 'choice' && !q.indicator)
  assert.equal((await define(criteria, { ...plainQuestion, indicator: { ...defaultIndicatorSettings, questions: [] } })).statusCode, 403)
  const indicated = await define(admin, { ...plainQuestion, indicator: { ...defaultIndicatorSettings, questions: [] } })
  assert.equal(indicated.statusCode, 200, indicated.body.error)
  draft = await frame()
  const question = draft.draft.questions.find((q) => q.id === plainQuestion.id)
  const noted = { ...question, indicator: { ...question.indicator, findings: 'Criteria note' } }
  assert.equal((await define(cycles, noted)).statusCode, 403)
  assert.equal((await define(criteria, { ...noted, required: !question.required })).statusCode, 403)
  assert.equal((await define(criteria, { ...question, indicator: { ...question.indicator, critical: !question.indicator.critical } })).statusCode, 403)
  const savedNote = await define(criteria, noted)
  assert.equal(savedNote.statusCode, 200, savedNote.body.error)
  draft = await frame()
  assert.equal(draft.draft.questions.find((q) => q.id === question.id).indicator.findings, 'Criteria note')
  assert.equal((await criteria('deleteMasterDataPoint', { editionId, pointId: point.id, revision: draft.draftRevision })).statusCode, 403)
  assert.equal((await criteria('manageMasterDraft', { mode: 'rename', sourceId: editionId, sourceRevision: draft.draftRevision, name: 'Renamed' })).statusCode, 403)
  // Cycles: details and settings need the cycle permission, cycle criteria the assessment one.
  const year = pastYear + 12
  const made = await cycles('saveCycle', {
    cycle: { name: 'Split cycle', dateFrom: year + '-05-01', dateTo: year + '-05-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1 }, deferSnapshot: true },
  })
  assert.equal(made.statusCode, 200, made.body.error)
  const master = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  const assessed = master.questions.find((q) => q.type === 'choice' && q.active !== false)
  const current = async () => (await admin('state', { cycleId: made.body.id })).body.cycles.find((c) => c.id === made.body.id)
  let cycle = await current()
  const withNote = { samithi: { [assessed.id]: { settings: { findings: 'Cycle note' } } } }
  assert.equal((await cycles('saveCycle', { cycle: { ...cycle, questionnaire: withNote } })).statusCode, 403)
  assert.equal((await criteria('saveCycle', { cycle: { ...cycle, name: 'Renamed cycle' } })).statusCode, 403)
  assert.equal((await criteria('saveCycle', { cycle: { ...cycle, questionnaire: { samithi: { [assessed.id]: { excluded: true } } } } })).statusCode, 403)
  const savedCriteria = await criteria('saveCycle', { cycle: { ...cycle, questionnaire: withNote } })
  assert.equal(savedCriteria.statusCode, 200, savedCriteria.body.error)
  cycle = await current()
  assert.equal(cycle.questionnaire.samithi[assessed.id].settings.findings, 'Cycle note')
  const renamed = await cycles('saveCycle', { cycle: { ...cycle, name: 'Renamed cycle' } })
  assert.equal(renamed.statusCode, 200, renamed.body.error)
  assert.equal((await cycles('runQuestionAssessment', { cycleId: made.body.id, requestKey: 'split-' + made.body.id })).statusCode, 403)
  assert.equal((await criteria('runQuestionAssessment', { cycleId: made.body.id, requestKey: 'split-' + made.body.id })).statusCode, 409)
  assert.equal((await points('saveCycle', { cycle: { ...cycle, name: 'Renamed again' } })).statusCode, 403)
  draft = await frame()
  const removed = await admin('manageMasterDraft', { mode: 'discard', sourceId: editionId, sourceRevision: draft.draftRevision })
  assert.equal(removed.statusCode, 200, removed.body.error)
})

test('a blank master draft starts empty and leaves every other edition unchanged', async () => {
  const admin = await login('9000000109', true)
  const approver = await login('9000000108', true)
  const editions = async () => (await admin('masterVersions')).body.versions
  const load = async (editionId) =>
    (await admin('state', { masterWorkspace: true, editionId })).body.frameworks.find((f) => f.id === 'samithi')
  const before = await editions()
  const live = before.find((v) => v.status === 'PUBLISHED')
  const original = (await load(live.id)).inspection
  const blank = (user, name) => user('manageMasterDraft', { mode: 'blank', name })
  assert.equal((await blank(approver, 'Fresh start')).statusCode, 403)
  assert.equal((await blank(admin, '  ')).statusCode, 400)
  const created = await blank(admin, 'Fresh start')
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.editionId
  assert.equal((await blank(admin, 'fresh START')).statusCode, 409)
  let frame = await load(id)
  for (const key of ['sections', 'questions', 'indicators', 'dataPoints'])
    assert.deepEqual(frame.draft[key], [], key)
  const revision = async () => (await editions()).find((v) => v.id === id).revision
  assert.equal(await revision(), 0)
  const point = { id: 'point-blank-start', path: 'membership.count', label: { en: 'Members' }, active: true }
  const saved = await admin('saveConfig', {
    id: 'samithi', editionId: id, revision: 0, catalog: { ...frame.draft, dataPoints: [point] },
  })
  assert.equal(saved.statusCode, 200, saved.body.error)
  const pillar = await admin('saveMasterDefinition', {
    editionId: id, kind: 'section', isNew: true, revisions: { samithi: 1 },
    item: { id: 'BX', kind: 'pillar', label: { en: 'Blank pillar' }, active: true },
  })
  assert.equal(pillar.statusCode, 200, pillar.body.error)
  frame = await load(id)
  assert.deepEqual(frame.draft.sections.map((s) => s.id), ['BX'])
  assert.deepEqual(frame.draft.dataPoints.map((p) => p.id), [point.id])
  assert.deepEqual(frame.draft.questions, [])
  assert.equal(await revision(), 2)
  const publish = await admin('publishConfig', { id: 'samithi', editionId: id, revision: 2 })
  assert.equal(publish.statusCode, 400)
  assert.equal(publish.body.error, 'Publish at least one visible question.')
  assert.deepEqual((await load(live.id)).inspection, original)
  const after = await editions()
  assert.deepEqual(after.filter((v) => v.id !== id), before)
  const [event] = await query("SELECT details FROM audit_event WHERE action_code='blankMasterDraft' ORDER BY id DESC LIMIT 1")
  assert.deepEqual(json(event.details).detail, { name: 'Fresh start', sourceId: null, draftId: id })
  const removed = await admin('manageMasterDraft', {
    mode: 'discard', sourceId: id, sourceRevision: after.find((v) => v.id === id).revision,
  })
  assert.equal(removed.statusCode, 200, removed.body.error)
  assert.deepEqual(await editions(), before)
})

test('admin profile sign-in stays local in OTP mode and enforces assigned features', async t=>{
  const {useSource}=await import('./organisation-fixture.js')
  const admin=await login('9000000109')
  const role=await admin('saveAccessRole',{item:{name:'Audit only',features:['audit']}})
  assert.equal(role.statusCode,200,role.body.error)
  const roleId=role.body.roles.find(r=>r.name==='Audit only').id
  const profile = {saiId:'000009', name:'Officer', active:true, roleIds:[roleId]}
  const numeric = { ...profile, saiId:'007269', mobile:'9876543210' }
  const numericSave = await admin('saveAccessAdmin', {item:numeric})
  assert.equal(numericSave.statusCode, 200)
  assert.deepEqual(numericSave.body.admins.find(a => a.saiId === numeric.saiId).roleIds, [roleId])
  for (const saiId of ['SC0009', '12-34', '1.23', '@123']) {
    const invalid = await admin('saveAccessAdmin', {item:{...numeric, saiId}})
    assert.equal(invalid.statusCode, 400)
    assert.match(invalid.body.error, /digits only/)
  }
  await assert.rejects(
    query("INSERT INTO sai_admin_profile(sai_id,name,active) VALUES ('SC0009','Example',1)"),
    (error) => [3819, 4025].includes(error.errno),
  )
  const missingRole = await admin('saveAccessAdmin', {item:{...numeric, roleIds:[]}})
  assert.match(missingRole.body.error, /role/)
  for (const mobile of [undefined, '12345'])
    assert.equal((await admin('saveAccessAdmin', {item:{...profile, mobile}})).statusCode, 400)
  const created = await admin('saveAccessAdmin', {item:{...profile, mobile:'9876543210'}})
  assert.equal(created.statusCode, 200)
  const saved = created.body.admins.find(a => a.saiId === profile.saiId)
  assert.equal(saved.mobile, '9876543210')
  const translationRole = {name:'Translate wording', features:['translate']}
  const extra = await admin('saveAccessRole', {item:translationRole})
  assert.equal(extra.statusCode, 200, extra.body.error)
  const extraId = extra.body.roles.find(r => r.name === 'Translate wording').id
  const overlapping = await admin('saveAccessRole', {item:{name:'Translation reviewer', features:['translate','audit']}})
  const overlappingId = overlapping.body.roles.find(r => r.name === 'Translation reviewer').id
  const translator = {...saved, active:true, roleIds:[roleId,extraId,overlappingId], mobile:'9876543211'}
  for (const locales of [[], ['en'], ['unsupported']])
    assert.equal((await admin('saveAccessAdmin', {item:{...translator, languagesByRole:{[extraId]:locales}}})).statusCode, 400)
  const edited = await admin('saveAccessAdmin', {item:{...translator, languagesByRole:{[extraId]:['ta','hi']}}})
  const other = await admin('saveAccessAdmin', {item:{
    name:'Second translator', saiId:'0098', mobile:'9876512312', active:true,
    roleIds:[extraId], languagesByRole:{[extraId]:['te']},
  }})
  assert.equal(other.statusCode, 200, other.body.error)
  assert.equal(edited.statusCode, 200)
  assert.equal(edited.body.admins.find(a => a.saiId === profile.saiId).mobile, '9876543211')
  const member = {SaiConnectID:profile.saiId}
  let calls = 0
  const sms = useAdminSms(t)
  useSource(t, address => {
    const reply = sms.handle(address)
    if (reply) return reply
    calls++
    throw Error('Unexpected provider lookup')
  })
  const priorMode = process.env.SDF_TESTING_MODE
  t.after(()=>{if(priorMode === undefined) delete process.env.SDF_TESTING_MODE; else process.env.SDF_TESTING_MODE=priorMode})
  process.env.SDF_TESTING_MODE='false'
  const request=await call('requestOtp',{phone:member.SaiConnectID})
  assert.equal(request.body.method,'saiOtp')
  assert.equal(sms.sent.at(-1).to,'919876543211','the code goes to the mobile on the admin profile')
  assert.equal((await call('verifyPassword',{challenge:request.body.challenge,password:process.env.ADMIN_PASSWORD})).statusCode,401)
  const result=await call('verifyOtp',{challenge:request.body.challenge,otp:sms.sent.at(-1).code})
  assert.equal(result.statusCode,200,result.body.error)
  let cookie=result.headers['Set-Cookie'].split(';')[0]
  const state = (await call('state',{},cookie)).body
  assert.deepEqual(new Set(state.rights), new Set(['audit','translate']))
  assert.deepEqual(state.profile.translationLanguages.sort(), ['hi','ta'])
  assert.equal(calls,0)
  const id = state.frameworks[0].id
  assert.equal((await call('translationList', {id, locale:'ta'}, cookie)).statusCode, 200)
  assert.equal((await call('translationList', {id, locale:'te'}, cookie)).statusCode, 403)
  assert.equal((await call('saveTranslation', {id, locale:'te', changes:[], status:'reviewed'}, cookie)).statusCode, 403)
  const { manageSaiAccess, memberAdminAccess } = await import('../server/sai-access.js')
  const assigned = edited.body.admins.find(a => a.saiId === member.SaiConnectID)
  await manageSaiAccess({phone:'9000000109', rights:['users']}, {action:'saveAccessAdmin',
    item:{...assigned, active:true, languagesByRole:{[extraId]:['bn']}}})
  assert.equal((await call('state',{},cookie)).statusCode, 401)
  const fresh = await call('requestOtp', {phone:member.SaiConnectID})
  const resigned = await call('verifyOtp', {challenge:fresh.body.challenge, otp:sms.sent.at(-1).code})
  cookie = resigned.headers['Set-Cookie'].split(';')[0]
  assert.deepEqual((await call('state',{},cookie)).body.profile.translationLanguages, ['bn'])
  assert.deepEqual((await memberAdminAccess({saiId:'0098'})).translationLanguages, ['te'])
  assert.equal((await call('translationList', {id, locale:'hi'}, cookie)).statusCode, 403)
  assert.equal((await call('accessConfiguration',{},cookie)).statusCode,403)
  // When SMS is down, a system administrator can issue the admin profile a code instead.
  assert.equal((await admin('state')).body.systemAdmin, true)
  assert.equal((await call('state',{},cookie)).body.systemAdmin, undefined)
  assert.equal((await call('issueAdminCode', {saiId:member.SaiConnectID}, cookie)).statusCode, 403)
  const editor = await login('9000000107', true)
  assert.equal((await editor('issueAdminCode', {saiId:member.SaiConnectID})).statusCode, 403)
  assert.equal((await admin('issueAdminCode', {saiId:'x'})).statusCode, 400)
  assert.equal((await admin('issueAdminCode', {saiId:'999999'})).statusCode, 404)
  const sentBefore = sms.sent.length
  const issued = await admin('issueAdminCode', {saiId:member.SaiConnectID})
  assert.equal(issued.statusCode, 200, issued.body.error)
  assert.match(issued.body.code, /^\d{6}$/)
  assert.equal(issued.body.name, 'Officer')
  // While it waits, signing in asks for it and sends no SMS.
  const asked = await call('requestOtp', {phone:member.SaiConnectID})
  assert.equal(asked.statusCode, 200, asked.body.error)
  assert.equal(asked.body.method, 'adminCode')
  assert.equal(sms.sent.length, sentBefore)
  const wrong = issued.body.code === '000000' ? '111111' : '000000'
  assert.equal((await call('verifyOtp', {challenge:asked.body.challenge, otp:wrong})).statusCode, 401)
  const signed = await call('verifyOtp', {challenge:asked.body.challenge, otp:issued.body.code})
  assert.equal(signed.statusCode, 200, signed.body.error)
  const issuedCookie = signed.headers['Set-Cookie'].split(';')[0]
  assert.deepEqual((await call('state',{},issuedCookie)).body.profile.translationLanguages, ['bn'])
  // It works once; the next sign-in sends an SMS again.
  assert.equal((await call('verifyOtp', {challenge:asked.body.challenge, otp:issued.body.code})).statusCode, 401)
  assert.equal((await call('requestOtp', {phone:member.SaiConnectID})).body.method, 'saiOtp')
  assert.equal(sms.sent.length, sentBefore + 1)
  await query('UPDATE sai_admin_profile SET active=0 WHERE sai_id=?',[member.SaiConnectID])
  assert.equal((await call('state',{},cookie)).statusCode,401)
})

test('member OTP validates mobile or ID and authorises only the chosen assignment', async t => {
  const { useSource, liveSourceFixture } = await import('./organisation-fixture.js')
  const member = {SaiConnectID:'001234', RegisteredMobile:'9876543222', MemberName:'Fixture member',
    Designations:[{DesignationID:71,DesignationName:'President',Scope:{AdminLevelID:2,LocaleID:379,LocaleName:'District A'}}],
    CustomRoles:[{CustomRoleID:71,CustomRoleName:'Coordinator',Scope:{AdminLevelID:3,LocaleID:19,LocaleName:'State A'}}]}
  const tree = liveSourceFixture()
  let hierarchyReads = 0
  let sends = 0, sentTo, sentCode, smsReply = 'Template Does Not Match'
  useSource(t, async (address, request) => {
    const url = new URL(address)
    if (url.hostname === 'sms.example.test') {
      assert.equal(url.pathname, '/api_2.0/SendSMS.aspx')
      assert.equal(request.method, 'GET')
      assert.equal(url.searchParams.get('DLTTemplateID'), '1177000000000000000')
      sends++
      sentTo = url.searchParams.get('MobileNo')
      sentCode = url.searchParams.get('Message').match(/^Sairam\. (\d{6}) is your OTP/)[1]
      return new Response(smsReply === 'ok' ? 'MsgID:m' + sends + ':' + sentTo + ':' + sends + ':success<br>' : smsReply)
    }
    if (url.pathname === '/api/v1/validate-user') {
      assert.equal(request.method,'GET')
      assert.ok([member.SaiConnectID,member.RegisteredMobile].includes(url.searchParams.get('userId')))
      return Response.json({Success:true,Data:member})
    }
    if (url.pathname === '/api/v1/organisation/orgsnapshot') {
      assert.equal(url.searchParams.has('status'),false)
      hierarchyReads++
      return Response.json(tree)
    }
    throw Error('Unexpected request ' + url.pathname)
  })
  for (const [k,v] of Object.entries({SDF_TESTING_MODE:'false', OTP_API_URL:'https://sms.example.test/api_2.0/SendSMS.aspx',
    OTP_API_KEY:'fixture-key', OTP_SENDER_ID:'SSSSOI', OTP_TEMPLATE_ID:'1177000000000000000', OTP_SERVICE_NAME:'TEMPLATE_BASED'})) {
    const prior=process.env[k]; process.env[k]=v
    t.after(()=>{if(prior===undefined) delete process.env[k]; else process.env[k]=prior})
  }
  assert.equal((await call('requestOtp',{phone:'12345'})).statusCode,400)
  assert.equal((await call('requestOtp',{phone:member.SaiConnectID})).statusCode,403)
  assert.equal(sends,0)
  for(const [type,level] of [['designation','district'],['customRole','state']])
    await query('INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES (?,?,?,0,1,1,0)',
      ['OTP fixture '+level,level,JSON.stringify([{sourceType:type, sourceId:71, name:level}])])
  // A refused SMS reports the failure and does not hold up the next request.
  const refused = await call('requestOtp',{phone:member.SaiConnectID})
  assert.equal(refused.statusCode,503)
  assert.equal(refused.body.challenge,undefined)
  assert.equal(sends,1)
  smsReply = 'ok'
  // The code goes to the mobile registered in Sai Connect, with the country code.
  const request=await call('requestOtp',{phone:'+91 '+member.RegisteredMobile})
  assert.equal(request.body.method,'saiOtp',request.body.error)
  assert.equal(sends,2)
  assert.equal(sentTo,'91'+member.RegisteredMobile)
  assert.equal((await call('requestOtp',{phone:member.SaiConnectID})).statusCode,429)
  assert.equal(sends,2)
  const [stored] = await query('SELECT provider_reference AS reference, HEX(token_hash) AS hash FROM sai_login_challenge WHERE sai_id=?',[member.SaiConnectID])
  assert.equal(stored.reference,'sdf:sms-otp:v1')
  assert.ok(!stored.hash.includes(Buffer.from(sentCode).toString('hex').toUpperCase()))
  const attempt = otp => call('verifyOtp',{challenge:request.body.challenge,otp})
  assert.equal((await attempt('12345')).statusCode,401)
  assert.equal((await attempt(sentCode === '000000' ? '000001' : '000000')).statusCode,401)
  // The code is accepted only with the challenge the portal issued.
  assert.equal((await call('verifyOtp',{challenge:'forged',otp:sentCode})).statusCode,401)
  const verified=await attempt(sentCode)
  assert.equal(verified.statusCode,200,verified.body.error)
  assert.equal((await attempt(sentCode)).statusCode,401)
  const cookie=verified.headers['Set-Cookie'].split(';')[0]
  const state=mode=>call('state',{accessMode:mode},cookie)
  const chooser=await state()
  assert.equal(chooser.body.profile.role,'access')
  const [district,province]=chooser.body.accessModes
  const readsBeforeIntro = hierarchyReads
  const intro = await call('state', {accessMode:district.id, masterWorkspace:true, deferViewerCards:true}, cookie)
  assert.equal(hierarchyReads, readsBeforeIntro)
  assert.equal(intro.body.profile.name, member.MemberName)
  assert.equal(intro.body.cards, undefined)
  assert.deepEqual(intro.body.jurisdictions, [{level:'district', locale:'District A', designations:['President']}])
  const listing = await call('trackerCycles',{accessMode:district.id},cookie)
  assert.equal(hierarchyReads, readsBeforeIntro + 1)
  assert.equal(listing.statusCode, 200)
  assert.equal(listing.body.jurisdictions[0].level,'district')
  for (const stage of ['app', 'member', 'hierarchy', 'cycle_summary'])
    assert.ok(listing.headers['Server-Timing'].includes(stage+';dur='))
  const districtView = (await state(district.id)).body
  assert.deepEqual(districtView.jurisdictions, [
    {level:'district', locale:'District A', scope:'District A', designations:['President']},
  ])
  assert.equal(districtView.scopeLabel,'District A')
  assert.equal(hierarchyReads, readsBeforeIntro + 2)
  assert.equal((await state(province.id)).body.groupLevels[0],'district')
  assert.equal((await state('viewer')).statusCode,403)
  assert.equal((await state('admin')).statusCode,403)
  member.Designations=[]
  assert.equal((await state(district.id)).statusCode,403)
  assert.equal((await call('trackerCycles',{accessMode:district.id},cookie)).statusCode,403)
  assert.equal((await state()).body.accessMode,province.id)
  member.Designations=[{DesignationID:72,DesignationName:'Convenor',Scope:{AdminLevelID:1,LocaleID:3912,LocaleName:'Samithi A'}}]
  await query("INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES ('OTP unit','unit',?,1,0,1,0)",
    [JSON.stringify([{sourceType:'designation',sourceId:72,name:'Convenor'}])])
  const roles=await state()
  const unit=roles.body.accessModes.find(m=>m.id!==province.id)
  const previousReads=hierarchyReads
  assert.ok(previousReads>0)
  const questionnaire=await state(unit.id)
  assert.equal(hierarchyReads,previousReads)
  assert.equal(questionnaire.statusCode,200,questionnaire.body.error)
  assert.equal(questionnaire.body.profile.role,'convenor')
  assert.equal(questionnaire.body.profile.signedInName,member.MemberName)
  assert.equal(questionnaire.body.designation,'Convenor')
  assert.equal(questionnaire.body.localeName,'Samithi A')
  assert.equal((await call('trackerCycles',{accessMode:unit.id},cookie)).statusCode,403)
  assert.equal((await call('answer',{accessMode:province.id},cookie)).statusCode,403)
})

test('an administrator can issue a private single-use member code before SMS is enabled', async t => {
  const admin = await login('9000000109')
  const deniedUser = await login('9000000101')
  const { useSource } = await import('./organisation-fixture.js')
  const person = {SaiConnectID:'003420', RegisteredMobile:'9876503420', MemberName:'Test convenor',
    Designations:[{DesignationID:73420,DesignationName:'Convenor',Scope:{AdminLevelID:1,LocaleID:3912,LocaleName:'Test unit'}}], CustomRoles:[]}
  useSource(t, async url => {
    assert.equal(url.pathname,'/api/v1/validate-user')
    assert.ok([person.SaiConnectID,person.RegisteredMobile].includes(url.searchParams.get('userId')))
    return Response.json({Success:true,Data:person})
  })
  const original = process.env.SAICONNECT_ROLES_LIVE
  process.env.SAICONNECT_ROLES_LIVE='true'
  t.after(()=>{process.env.SAICONNECT_ROLES_LIVE=original})
  const issue = () => admin('issueMemberCode',{identifier:person.SaiConnectID})
  assert.equal((await deniedUser('issueMemberCode',{identifier:person.SaiConnectID})).statusCode,401)
  assert.equal((await issue()).statusCode,403)
  await query("INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES ('Private code unit','unit',?,1,0,1,0)",
    [JSON.stringify([{sourceType:'designation',sourceId:73420,name:'Convenor'}])])
  const start = await call('requestOtp',{phone:'+91 '+person.RegisteredMobile})
  assert.equal(start.body.method,'memberCode',start.body.error)
  const attempt = otp => call('verifyOtp',{challenge:start.body.challenge,otp})
  const fresh = async () => {
    const issued = await issue()
    assert.equal(issued.statusCode,200,issued.body.error)
    assert.match(issued.body.code,/^\d{6}$/)
    return issued.body.code
  }
  const code = await fresh()
  const wrong = code === '000000' ? '111111' : '000000'
  for(let i=0;i<5;i++) assert.equal((await attempt(wrong)).statusCode,401)
  assert.equal((await attempt(code)).statusCode,401)
  const expired = await fresh()
  await query('UPDATE sai_login_challenge SET expires_at=UTC_TIMESTAMP() WHERE sai_id=?',[person.SaiConnectID])
  assert.equal((await attempt(expired)).statusCode,401)
  const valid = await fresh()
  const results=await Promise.all([attempt(valid),attempt(valid)])
  assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,401])
  const cookie=results.find(r=>r.statusCode===200).headers['Set-Cookie'].split(';')[0]
  assert.equal((await call('state',{},cookie)).body.profile.role,'convenor')
  assert.equal((await call('issueMemberCode',{identifier:person.SaiConnectID},cookie)).statusCode,403)
  const events=await query("SELECT operation_detail FROM audit_event WHERE object_type='MEMBER_SIGN_IN' AND object_id=?",[person.SaiConnectID])
  assert.equal(events.length,3)
  assert.ok(events.every(e=>!/[0-9]{6}/.test(e.operation_detail)))
  await query("INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES ('Private code national','national',?,0,1,1,0)",
    [JSON.stringify([{sourceType:'designation',sourceId:73421,name:'National viewer'}])])
  person.Designations=[{DesignationID:73421,DesignationName:'National viewer',Scope:{AdminLevelID:4,LocaleID:1,LocaleName:'India'}}]
  const nationalCode = await fresh()
  const challenge = await call('requestOtp',{phone:person.SaiConnectID})
  const verified = await call('verifyOtp',{challenge:challenge.body.challenge,otp:nationalCode,includeWorkspace:true})
  assert.equal(verified.statusCode,200)
  assert.equal(verified.body.workspace.profile.name,person.MemberName)
  assert.equal(verified.body.workspace.jurisdictions[0].level,'national')
  assert.equal(verified.body.workspace.cards,undefined)
  person.RegisteredMobile='9000000109'
  assert.equal((await issue()).statusCode,403)
  assert.equal((await call('requestOtp',{phone:person.RegisteredMobile})).body.method,'password')
})

test('review admin profiles sign in by mobile or ID with an SMS code to the profile mobile, never the shared password', async t => {
  const { useSource } = await import('./organisation-fixture.js')
  const admin = await login('9000000109')
  // A request that still names the former 'configure' permission is stored as its replacements.
  const role = await admin('saveAccessRole', {item:{name:'Review sign-in editor', features:['configure']}})
  const editor = role.body.roles.find(r => r.name === 'Review sign-in editor')
  assert.deepEqual(editor.features.sort(), ['assessment', 'cycles', 'dataPoints', 'frameworks'])
  const roleId = editor.id
  const profile = {saiId:'772697', mobile:'9876000001', name:'Profile reviewer', active:true, roleIds:[roleId]}
  const saved = await admin('saveAccessAdmin', {item:profile})
  assert.equal(saved.statusCode, 200)
  const sms = useAdminSms(t)
  useSource(t, address => sms.handle(address) ?? Promise.reject(Error('Unexpected request ' + address)))
  const password = process.env.ADMIN_PASSWORD
  let cookie
  for (const phone of [profile.mobile, profile.saiId]) {
    const { body } = await call('requestOtp', {phone})
    assert.equal(body.method, 'saiOtp')
    assert.equal(sms.sent.at(-1).to, '91' + profile.mobile, 'sent to the profile mobile whichever identifier was typed')
    const code = sms.sent.at(-1).code
    assert.equal((await call('verifyPassword', {challenge:body.challenge, password})).statusCode, 401)
    const attempt = otp => call('verifyOtp', {challenge:body.challenge, otp})
    assert.equal((await attempt(code === '111111' ? '222222' : '111111')).statusCode, 401)
    const signed = await attempt(code)
    assert.equal(signed.statusCode, 200, signed.body.error)
    cookie = signed.headers['Set-Cookie'].split(';')[0]
    const state = await call('state', {masterWorkspace:true}, cookie)
    assert.equal(state.body.profile.role, 'delegated')
    assert.deepEqual(state.body.rights.sort(), ['assessment', 'cycles', 'dataPoints', 'frameworks'])
    assert.equal((await call('accessConfiguration', {}, cookie)).statusCode, 403)
  }
  const current = saved.body.admins.find(a => a.saiId === profile.saiId)
  const { body } = await call('requestOtp', {phone:profile.mobile})
  const deactivated = await admin('saveAccessAdmin', {item:{...current, active:false}})
  assert.equal(deactivated.statusCode, 200)
  assert.equal((await call('verifyOtp', {challenge:body.challenge, otp:sms.sent.at(-1).code})).statusCode, 401)
  assert.equal((await call('state', {}, cookie)).statusCode, 401)
  assert.equal((await call('requestOtp', {phone:profile.mobile})).statusCode, 403)
})

test('district, state and national frameworks are started, drafted and published separately', async () => {
  const admin = await login('9000000109', true)
  const approver = await login('9000000108', true)
  const view = async (fields) => (await admin('state', { masterWorkspace: true, ...fields })).body
  const samithiVersions = async () => (await admin('masterVersions')).body.versions
  const before = await samithiVersions()
  const unit = await view({})
  assert.equal(unit.frameworkLevel, 'unit')
  assert.equal(unit.masterId, 'samithi')
  assert.deepEqual(unit.frameworkLevels.map((l) => [l.id, l.started]),
    [['unit', true], ['district', false], ['state', false], ['national', false]])
  assert.ok(unit.frameworks.every((f) => f.level === 'unit'))
  const district = await view({ level: 'district' })
  assert.equal(district.frameworkLevel, 'district')
  assert.equal(district.masterEditions, undefined)
  // A blank draft starts the District framework.
  assert.equal((await approver('manageMasterDraft', { mode: 'blank', name: 'District start', level: 'district' })).statusCode, 403)
  const blank = await admin('manageMasterDraft', { mode: 'blank', name: 'District start', level: 'district' })
  assert.equal(blank.statusCode, 200, blank.body.error)
  const started = await view({ editionId: blank.body.editionId })
  assert.equal(started.frameworkLevel, 'district')
  assert.equal(started.masterId, 'district')
  assert.deepEqual(started.masterEditions.map((v) => v.name), ['District start'])
  const districtFrame = started.frameworks.find((f) => f.id === 'district')
  assert.equal(districtFrame.level, 'district')
  assert.deepEqual(districtFrame.draft.questions, [])
  // A copy of a published Samithi version starts the State framework.
  const copy = (fields) => admin('manageMasterDraft', { mode: 'copy', name: 'From Samithi', level: 'state', ...fields })
  assert.equal((await copy({ fromLevel: 'state', fromVersion: 1 })).statusCode, 400)
  assert.equal((await copy({ fromLevel: 'unit', fromVersion: 999 })).statusCode, 404)
  const copied = await copy({ fromLevel: 'unit', fromVersion: 1 })
  assert.equal(copied.statusCode, 200, copied.body.error)
  const stateView = await view({ editionId: copied.body.editionId })
  const samithi = (await admin('cycleMaster', { id: 'samithi', version: 1 })).body.catalog
  assert.deepEqual(stateView.frameworks.find((f) => f.id === 'state').draft.questions.map((q) => q.id),
    samithi.questions.map((q) => q.id))
  const edition = stateView.masterEditions.find((v) => v.id === copied.body.editionId)
  const published = await approver('publishConfig', { id: 'state', editionId: edition.id, revision: edition.revision })
  assert.equal(published.statusCode, 200, published.body.error)
  const statePublished = (await view({ level: 'state' })).frameworks.find((f) => f.id === 'state')
  assert.equal(statePublished.published, 1)
  // The Samithi framework is unchanged, and a cycle cannot mix levels.
  assert.deepEqual(await samithiVersions(), before)
  assert.deepEqual((await view({})).frameworkLevels.map((l) => l.started), [true, true, true, false])
  const year = pastYear + 14
  const refused = await admin('saveCycle', {
    cycle: { name: 'Mixed cycle', dateFrom: year + '-01-01', dateTo: year + '-01-31', opensOn: null, closesOn: null, status: 'draft', bindings: { samithi: 1, state: 1 } },
  })
  assert.equal(refused.statusCode, 400)
  assert.match(refused.body.error, /one admin level/)
  // Discarding the only District draft leaves the framework started, with nothing to edit.
  const draftEdition = started.masterEditions[0]
  const discarded = await admin('manageMasterDraft', {
    mode: 'discard', sourceId: draftEdition.id, sourceRevision: draftEdition.revision, level: 'district',
  })
  assert.equal(discarded.statusCode, 200, discarded.body.error)
  assert.deepEqual((await view({ level: 'district' })).masterEditions, [])
})

// Runs after the State framework is published above.
test('a state cycle covers states with the State framework, beside a Samithi cycle of the same period', async (t) => {
  await mockParticipatingUnits(t)
  const admin = await login('9000000109')
  const year = pastYear + 15
  const period = { dateFrom: year + '-01-01', dateTo: year + '-01-31', opensOn: null, closesOn: null, status: 'draft' }
  const unitCycle = await admin('saveCycle', { cycle: { name: 'Unit period', ...period, bindings: { samithi: 1 } } })
  assert.equal(unitCycle.statusCode, 200, unitCycle.body.error)
  const unitReady = await confirmedCoverage(admin, unitCycle.body.id, [3912])
  const unitOpened = await admin('openCycle', { cycleId: unitCycle.body.id, revision: unitReady.cycle.revision })
  assert.equal(unitOpened.statusCode, 200, unitOpened.body.error)
  // Cycles of different levels may cover the same period.
  const created = await admin('saveCycle', { cycle: { name: 'State period', ...period, bindings: { state: 1 } } })
  assert.equal(created.statusCode, 200, created.body.error)
  const id = created.body.id
  const listed = created.body.cycles.find((c) => c.id === id)
  assert.equal(listed.level, 'state')
  assert.deepEqual(listed.bindingSources, { state: 'state' })
  assert.equal(created.body.cycles.find((c) => c.id === unitCycle.body.id).level, 'unit')
  // The snapshot binds the State framework to state rows only.
  const snapshot = (await admin('organisationSnapshot', { cycleId: id })).body
  assert.equal(snapshot.cycle.level, 'state')
  const states = snapshot.rows.filter((r) => r.kind === 'state')
  assert.deepEqual(states.map((r) => [r.name, r.category, Boolean(r.binding)]), [['West Bengal', 'state', true]])
  assert.ok(snapshot.rows.filter((r) => r.kind !== 'state').every((r) => !r.binding))
  const units = snapshot.rows.filter((r) => r.kind === 'unit').map((r) => r.unitId)
  const cover = (ids, revision) => admin('saveCoverage', { cycleId: id, revision, units: ids })
  assert.equal((await cover(units, snapshot.cycle.revision)).statusCode, 400)
  const saved = await cover([states[0].unitId], snapshot.cycle.revision)
  assert.equal(saved.statusCode, 200, saved.body.error)
  const confirmed = await admin('confirmCoverage', { cycleId: id, revision: saved.body.cycle.revision })
  assert.equal(confirmed.statusCode, 200, confirmed.body.error)
  // The level is fixed once a snapshot is linked.
  const moved = await admin('saveCycle', {
    cycle: { ...listed, revision: confirmed.body.cycle.revision, bindings: { samithi: 1 }, bindingSources: {}, questionnaire: {} },
  })
  assert.equal(moved.statusCode, 400)
  assert.match(moved.body.error, /level is fixed/)
  const opened = await admin('openCycle', { cycleId: id, revision: confirmed.body.cycle.revision })
  assert.equal(opened.statusCode, 200, opened.body.error)
  const assessments = await query(
    `SELECT s.name,cat.code AS category,f.code AS framework FROM assessment a JOIN assessment_cycle c ON c.AssessmentCycleID=a.cycle_id
    JOIN organisation_snapshot s ON s.AssessmentCycleID=a.cycle_id AND s.unit_id=a.unit_id JOIN category cat ON cat.id=a.category_id
    JOIN framework_version v ON v.id=a.version_id JOIN framework f ON f.id=v.framework_id WHERE c.source_code=?`,
    [id],
  )
  assert.deepEqual(assessments.map((a) => ({ ...a })), [{ name: 'West Bengal', category: 'state', framework: 'state' }])
  // Participants of both levels, with their places in the hierarchy.
  const participants = async (code) =>
    (await query('SELECT samithi,category,district,state FROM cycle_participant WHERE cycle_code=?', [code])).map((r) => ({ ...r }))
  assert.deepEqual(await participants(id), [{ samithi: 'West Bengal', category: 'state', district: null, state: null }])
  assert.deepEqual(await participants(unitCycle.body.id), [{ samithi: 'Samithi A', category: 'samithi', district: 'District A', state: 'West Bengal' }])
  // The tracker groups states under the national body; unit cycles keep their categories.
  const cards = (await admin('trackerCycles')).body.cards
  assert.deepEqual(cards.find((c) => c.id === id).categories, { state: { required: 1, submitted: 0, pending: 1, percent: 0 } })
  assert.deepEqual(Object.keys(cards.find((c) => c.id === unitCycle.body.id).categories), ['samithi', 'bhajan-mandali'])
  const tracker = (await admin('cycleTracker', { cycleId: id })).body
  assert.deepEqual(tracker.levels, ['national'])
  assert.deepEqual(tracker.states, [])
  assert.deepEqual(tracker.districts, [])
  assert.deepEqual(tracker.tree.map((n) => [n.level, n.name, n.required]), [['national', 'India', 1]])
  assert.deepEqual(tracker.tree[0].children.map((n) => [n.name, n.category, n.status]), [['West Bengal', 'state', 'Not Started']])
  const unitTracker = (await admin('cycleTracker', { cycleId: unitCycle.body.id })).body
  assert.deepEqual(unitTracker.levels, ['national', 'state', 'district'])
  // A second State cycle may overlap the opened one; the editor and Open cycle warn about it.
  const overlapping = await admin('saveCycle', { cycle: { name: 'State overlap', ...period, bindings: { state: 1 } } })
  assert.equal(overlapping.statusCode, 200, overlapping.body.error)
})
