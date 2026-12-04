import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { get } from './store.js'
import { databaseUrl, PortalConfigurationError } from './config.js'
import { publicNumbers } from './fixtures.js'
import { operatorCode } from './access.js'
import { workspace, reject } from './workspace.js'
const localKey = randomBytes(32)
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
    if (raw.length > 1500000) reject(413, 'Request too large.')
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
    if (!/^\d{10}$/.test(phone) || !(await get('account', phone))?.active)
      reject(
        403,
        'Only a registered convenor or authorised office bearer can sign in. Please check with your District President.',
      )
    return {
      challenge: token(phone, 'otp', 300),
      operator: !publicNumbers.has(phone),
    }
  }
  if (action === 'verifyOtp') {
    const phone = verify(body.challenge, 'otp')
    const slot = Math.floor(Date.now() / 300000)
    const valid =
      phone &&
      (publicNumbers.has(phone)
        ? body.otp === '123456'
        : [slot, slot - 1].some(
            (n) => operatorCode(phone, key(), n) === body.otp,
          ))
    if (!valid || !(await get('account', phone))?.active)
      reject(401, 'Incorrect or expired sign-in code.')
    res.setHeader(
      'Set-Cookie',
      cookie(token(phone, 'session-v13', 28800), 28800),
    )
    return { ok: true }
  }
  const session = (req.headers.cookie || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('samithi_session='))
    ?.slice(16)
  const phone = verify(session, 'session-v13')
  if (!phone) reject(401, 'Please sign in to continue.')
  const profile = await get('account', phone)
  if (!profile?.active) reject(401, 'Please sign in to continue.')
  return workspace(profile, body)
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
