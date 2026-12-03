import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { assessment, districtReport, member, persist } from './store.js'
import { databaseUrl, PortalConfigurationError } from './config.js'
import { roster } from './fixtures.js'
import { questions } from '../src/data/catalog.js'
import {
  eligible,
  gradeAnswers,
  progress,
  validAnswer,
} from '../src/assessment.js'

const localKey = randomBytes(32)
const reject = (status, message) => {
  throw Object.assign(new Error(message), { status })
}
function key() {
  if (process.env.SESSION_SECRET?.length >= 32)
    return process.env.SESSION_SECRET
  if (process.env.VERCEL || databaseUrl())
    throw new PortalConfigurationError(
      process.env.SESSION_SECRET
        ? 'SESSION_SECRET must contain at least 32 characters.'
        : 'SESSION_SECRET is missing from this deployment.',
    )
  return localKey
}
function sign(message) {
  return createHmac('sha256', key()).update(message).digest('base64url')
}
function token(phone, purpose, seconds) {
  const payload = Buffer.from(
    JSON.stringify({ phone, purpose, exp: Date.now() + seconds * 1000 }),
  ).toString('base64url')
  return payload + '.' + sign(payload)
}
function verify(value, purpose) {
  const [payload, sig] = String(value || '').split('.')
  if (!sig) return null
  const expected = Buffer.from(sign(payload))
  const got = Buffer.from(sig)
  if (got.length !== expected.length || !timingSafeEqual(got, expected))
    return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString())
    return data.exp > Date.now() && data.purpose === purpose ? data.phone : null
  } catch {
    return null
  }
}
function cookie(value, age) {
  return (
    'samithi_session=' +
    value +
    '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    age +
    (process.env.VERCEL ? '; Secure' : '')
  )
}
async function bodyOf(req) {
  if (req.body !== undefined)
    return typeof req.body === 'string' ? JSON.parse(req.body) : req.body
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 8192) reject(413, 'Request too large.')
  }
  return JSON.parse(raw || '{}')
}
async function handle(req, res, body) {
  const { action } = body
  if (action === 'logout') {
    res.setHeader('Set-Cookie', cookie('', 0))
    return { ok: true }
  }
  if (action === 'requestOtp') {
    const phone = String(body.phone || '')
    if (!roster.some((row) => row[0] === phone) || !(await member(phone)))
      reject(
        403,
        'Only the registered Samithi convenor can sign in and fill this form. Please check the number with your District President.',
      )
    return { challenge: token(phone, 'otp', 300) }
  }
  if (action === 'verifyOtp') {
    const phone = verify(body.challenge, 'otp')
    if (!phone || body.otp !== '123456')
      reject(
        401,
        'Incorrect or expired code. Check the demo OTP or request a fresh code.',
      )
    res.setHeader('Set-Cookie', cookie(token(phone, 'session', 28800), 28800))
    return { ok: true }
  }
  const session = (req.headers.cookie || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('samithi_session='))
    ?.slice(16)
  const phone = verify(session, 'session')
  if (!phone) reject(401, 'Please sign in to continue.')
  const profile = await member(phone)
  if (!profile) reject(401, 'Please sign in to continue.')
  if (profile.role === 'dp') {
    if (action !== 'state') reject(403, 'District review is read-only.')
    return { profile, report: await districtReport(profile) }
  }
  let a = await assessment(phone)
  if (action === 'state') return { profile, assessment: a }
  if (a.has_submitted && action === 'submit') return { assessment: a }
  if (a.has_submitted)
    reject(409, 'This self-assessment has already been submitted.')
  if (body.revision !== a.revision)
    reject(
      409,
      'The saved form changed. The latest answers have been restored. Please check and try again.',
    )
  if (action === 'confirm') {
    if (
      !['state', 'district', 'samithi'].includes(body.field) ||
      typeof body.value !== 'boolean'
    )
      reject(400, 'Choose Yes or No for this detail.')
    a.confirmations[body.field] = body.value
  } else {
    if (
      !['state', 'district', 'samithi'].every(
        (f) => typeof a.confirmations[f] === 'boolean',
      )
    )
      reject(400, 'Please verify all three Samithi details first.')
    if (action === 'answer') {
      const q = questions.find((q) => q.id === body.id)
      if (!q || !eligible(q, a.answers) || !validAnswer(q, body.value))
        reject(400, 'Please choose a valid response.')
      a.answers[q.id] = body.value.trim()
      for (const entry of questions)
        if (!eligible(entry, a.answers)) delete a.answers[entry.id]
    } else if (action === 'submit') {
      if (progress(a.answers).percent !== 100)
        reject(400, 'Answer each applicable question before submitting.')
      a.has_submitted = true
      a.submitted_at = new Date().toISOString()
      a.grade = gradeAnswers(a.answers)
    } else reject(400, 'Unknown operation.')
  }
  const saved = await persist(phone, a.revision, a)
  if (!saved)
    reject(
      409,
      'Another session updated the form. Please check the restored answers and try again.',
    )
  return { assessment: saved }
}
export async function portal(req, res) {
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (req.method !== 'POST') reject(405, 'Use POST.')
    if (!req.headers['content-type']?.startsWith('application/json'))
      reject(415, 'Use JSON.')
    let body
    try {
      body = await bodyOf(req)
    } catch (e) {
      reject(e.status || 400, 'Invalid request body.')
    }
    if (!body || typeof body !== 'object') reject(400, 'Invalid request body.')
    const result = await handle(req, res, body)
    res.end(JSON.stringify(result))
  } catch (error) {
    res.statusCode = error.status || 503
    if (!error.status)
      console.error(
        'Portal storage or configuration error',
        error instanceof PortalConfigurationError
          ? error.message
          : error.code || error.sourceError?.cause?.code || error.name,
      )
    res.end(
      JSON.stringify({
        error: error.status
          ? error.message
          : 'Storage is unavailable. Check the database connection and session configuration, then try again.',
      }),
    )
  }
}
