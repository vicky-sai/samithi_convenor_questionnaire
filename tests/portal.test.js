import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { questions, sections, languages } from '../src/data/catalog.js'
import { progress, visibleQuestions, gradeAnswers } from '../src/assessment.js'
import { databaseUrl, databaseUrlKeys } from '../server/config.js'

const phone = '9000000101'
const temp = mkdtempSync(join(tmpdir(), 'samithi-sqlite-'))
process.env.DEMO_DB_DIR = temp
for (const name of databaseUrlKeys) delete process.env[name]
delete process.env.VERCEL
const { portal } = await import('../server/portal.js')
test('reads the project-prefixed pooled Neon URL and supports an explicit override', () => {
  const env = { SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL: 'pooled' }
  assert.equal(databaseUrl(env), 'pooled')
  assert.equal(databaseUrl({ ...env, DATABASE_URL: 'override' }), 'override')
  assert.equal(databaseUrl({ POSTGRES_URL: 'legacy' }), 'legacy')
  assert.equal(databaseUrl({}), undefined)
})

async function call(action, params = {}, cookie = '') {
  const req = {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: { ...params, action },
  }
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(raw) {
      this.body = JSON.parse(raw)
    },
  }
  await portal(req, res)
  return res
}
async function login(number) {
  const request = await call('requestOtp', { phone: number })
  assert.equal(request.statusCode, 200)
  const verified = await call('verifyOtp', {
    challenge: request.body.challenge,
    otp: '123456',
  })
  assert.equal(verified.statusCode, 200)
  return verified.headers['Set-Cookie'].split(';')[0]
}

test('all question and option IDs resolve in every supported language', () => {
  assert.equal(languages.length, 23)
  assert.equal(questions.length, 50)
  assert.equal(sections.length, 5)
  assert.equal(questions.filter((q) => q.type === 'text').length, 1)
  assert.equal(new Set(questions.map((q) => q.id)).size, 50)
  for (const q of questions) {
    for (const lang of languages) {
      assert.ok(q.label[lang.id]?.trim())
      for (const option of q.options) assert.ok(option.label[lang.id]?.trim())
    }
  }
})

test('eligibility, conditional autosaves, concurrent edits, resume, grading and locked submission', async () => {
  assert.equal((await call('state')).statusCode, 401)
  assert.equal(
    (await call('requestOtp', { phone: '9000000100' })).statusCode,
    403,
  )
  const { body } = await call('requestOtp', { phone })
  assert.equal(
    (await call('verifyOtp', { otp: '999999', challenge: body.challenge }))
      .statusCode,
    401,
  )
  const cookie = await login(phone)
  let state = (await call('state', {}, cookie)).body.assessment
  assert.equal(progress(state.answers).done, 0)
  const change = async (action, params = {}) => {
    const res = await call(
      action,
      { revision: state.revision, ...params },
      cookie,
    )
    assert.equal(res.statusCode, 200, JSON.stringify(res.body))
    state = res.body.assessment
  }
  assert.equal(
    (await call('answer', { id: 'q01', value: 'none', revision: 0 }, cookie))
      .statusCode,
    400,
  )
  for (const field of ['state', 'district', 'samithi'])
    await change('confirm', { field, value: field !== 'district' })
  assert.equal(
    (await call('submit', { revision: state.revision }, cookie)).statusCode,
    400,
  )
  const follow = questions.find((q) => q.when)
  assert.equal(
    (
      await call(
        'answer',
        {
          id: follow.id,
          value: follow.options[0].id,
          revision: state.revision,
        },
        cookie,
      )
    ).statusCode,
    400,
  )
  const parent = questions.find((q) => q.id === follow.when.id)
  await change('answer', { id: parent.id, value: follow.when.values[0] })
  await change('answer', { id: follow.id, value: follow.options[0].id })
  const stale = state.revision
  await change('answer', {
    id: parent.id,
    value: parent.options.find((o) => !follow.when.values.includes(o.id)).id,
  })
  assert.equal(state.answers[follow.id], undefined)
  assert.equal(
    (
      await call(
        'answer',
        { id: parent.id, value: follow.when.values[0], revision: stale },
        cookie,
      )
    ).statusCode,
    409,
  )
  assert.equal(
    (
      await call(
        'answer',
        { id: parent.id, value: 'bogus', revision: state.revision },
        cookie,
      )
    ).statusCode,
    400,
  )
  const again = await login(phone)
  assert.deepEqual((await call('state', {}, again)).body.assessment, state)
  for (const q of questions) {
    if (!visibleQuestions(state.answers).some((item) => item.id === q.id))
      continue
    await change('answer', {
      id: q.id,
      value:
        q.type === 'text'
          ? 'Monthly volunteer orientation'
          : q.options.at(-1).id,
    })
  }
  assert.equal(progress(state.answers).done, 50)
  await change('submit', { grade: { percent: 0 }, has_submitted: false })
  assert.equal(state.has_submitted, true)
  assert.equal(state.grade.percent, 100)
  assert.equal(state.grade.band, 'Established')
  assert.equal(Object.keys(state.grade.sections).length, 5)
  const firstReceipt = state.submitted_at
  await change('submit')
  assert.equal(firstReceipt, state.submitted_at)
  assert.equal(
    (
      await call(
        'answer',
        { id: 'q01', value: 'none', revision: state.revision },
        again,
      )
    ).statusCode,
    409,
  )
  assert.equal(
    (await call('state', {}, await login(phone))).body.assessment.has_submitted,
    true,
  )
  const db = new DatabaseSync(join(temp, 'samithi.sqlite'), { readOnly: true })
  assert.equal(
    db.prepare('SELECT has_submitted FROM assessments WHERE phone=?').get(phone)
      .has_submitted,
    1,
  )
  db.close()
})

test('seeded accounts and district-scoped read-only results', async () => {
  const half = (await call('state', {}, await login('9000000102'))).body
    .assessment
  assert.equal(progress(half.answers).percent, 50)
  const done = (await call('state', {}, await login('9000000103'))).body
    .assessment
  assert.equal(done.has_submitted, true)
  assert.deepEqual(gradeAnswers(done.answers), done.grade)
  const db = new DatabaseSync(join(temp, 'samithi.sqlite'))
  db.prepare('INSERT INTO convenors VALUES (?,?,?,?,?,?)').run(
    '9000000109',
    'Other',
    'Tamil Nadu',
    'Chennai',
    'Sample',
    'convenor',
  )
  db.prepare('INSERT INTO assessments (phone,updated_at) VALUES (?,?)').run(
    '9000000109',
    new Date().toISOString(),
  )
  // A submitted form from the six-activity catalog is still readable by the DP.
  db.prepare('UPDATE assessments SET grade=? WHERE phone=?').run(
    JSON.stringify({ ...done.grade, sections: { veda: 100, youth: 100 } }),
    '9000000103',
  )
  db.close()
  const cookie = await login('9000000104')
  const response = (await call('state', { district: 'Chennai' }, cookie)).body
  assert.equal(response.profile.role, 'dp')
  assert.equal(response.report.length, 3)
  assert.deepEqual(
    response.report.find((r) => r.phone === '9000000103').grade,
    done.grade,
  )
  assert.equal(
    response.report.find((r) => r.phone === '9000000103').prior_score,
    72,
  )
  assert.ok(!response.report.some((r) => r.phone === '9000000109'))
  assert.equal((await call('submit', { phone }, cookie)).statusCode, 403)
})
