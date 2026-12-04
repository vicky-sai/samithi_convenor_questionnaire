import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { databaseUrl, databaseUrlKeys } from '../server/config.js'
import { baseline, grants } from '../server/fixtures.js'
import { operatorCode } from '../server/access.js'
import { validateCatalog } from '../server/definitions.js'
import { materialize, issue, progress } from '../src/framework.js'
import { portal } from '../server/portal.js'

process.env.DEMO_DB_DIR = mkdtempSync(join(tmpdir(), 'sdf-v13-'))
for (const key of databaseUrlKeys) delete process.env[key]
delete process.env.VERCEL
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
  const verified = await call('verifyOtp', {
    challenge,
    otp: operator ? operatorCode(phone, process.env.SESSION_SECRET) : '123456',
  })
  assert.equal(verified.statusCode, 200)
  const cookie = verified.headers['Set-Cookie'].split(';')[0]
  return async (action, params = {}) => call(action, params, cookie)
}
test('amended V1.3 structure, configuration constraints and input semantics', () => {
  assert.equal(
    databaseUrl({
      DATABASE_URL: 'legacy',
      SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL: 'custom',
    }),
    'custom',
  )
  assert.equal(baseline.sections.filter((s) => s.kind === 'pillar').length, 9)
  assert.equal(baseline.questions.length, 127)
  assert.equal(
    baseline.questions.some((q) => q.id === 'OD-06'),
    false,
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
  change.sections.push({
    id: 'local-support',
    kind: 'pillar',
    label: { en: 'Local support' },
  })
  change.questions.push({
    id: 'local-1',
    section: 'local-support',
    label: { en: 'Local response' },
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
  assert.equal(
    (await convenor('state')).body.catalog.sections.length,
    f.live.sections.length,
  )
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
  const managed = await login(phone, true)
  assert.equal((await managed('state')).body.assessment.version, 2)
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
  const open = (await submitter('state')).body.assessment
  assert.equal(open.has_submitted, false)
  assert.deepEqual(open.source, result.record.source)
  assert.equal(
    (await submitter('submit', { revision: open.revision })).body.assessment
      .has_submitted,
    true,
  )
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
  const changed = await save(
    parent.id,
    parent.options.find((o) => !child.when.values.includes(o.id)).id,
  )
  assert.equal(changed.answers[child.id], undefined)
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
