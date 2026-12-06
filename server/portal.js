import { saiWorkspace, reviewMember } from './sai-workspace.js'
import { issueReviewAdminCode, redeemReviewAdminCode, reviewAdminProfile } from './review-admin-login.js'
import { liveSignIn, validateMember, sendCode, verifyCode } from './sai-login.js'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { get } from './store.js'
import { PortalConfigurationError } from './config.js'
import { normaliseSaiId } from '../src/data/sai-access.js'
import { publicNumbers } from './fixtures.js'
import { operatorCode, systemAdminPhone, validAdminPassword } from './access.js'
import { workspace, reject } from './workspace.js'
function key() {
  if (process.env.SESSION_SECRET?.length >= 32)
    return process.env.SESSION_SECRET
  throw new PortalConfigurationError(
    process.env.SESSION_SECRET
      ? 'SESSION_SECRET must contain at least 32 characters.'
      : 'SESSION_SECRET is missing from this deployment.',
  )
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
function passwordAccount(account) {
  return (
    account &&
    (account.phone === systemAdminPhone || account.role === 'translator')
  )
}
// Never disclose the other profile identifier in a public sign-in challenge.
function profileBinding(member) {
  return sign(JSON.stringify([member.saiId, member.phone, member.revision]))
}
async function boundReviewAdmin(subject) {
  const member = await reviewAdminProfile(subject.identifier, subject.bySaiId)
  if (!member || profileBinding(member) !== subject.binding)
    reject(401, 'Your admin profile changed. Please sign in again.')
  return member
}
async function handle(req, res, body) {
  const { action } = body
  if (action === 'logout') {
    res.setHeader('Set-Cookie', cookie('', 0))
    return { ok: true }
  }
  const session = (req.headers.cookie || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('samithi_session='))
    ?.slice(16)
  if (action === 'loginOptions') return { live:liveSignIn() }
  if (liveSignIn()) {
    if(action==='requestOtp') return sendCode(body.phone, body.bySaiId === true)
    if(action==='verifyOtp') {
      const subject=await verifyCode(body.challenge,body.otp)
      res.setHeader('Set-Cookie',cookie(token(subject,'sai-session',28800),28800))
      return {ok:true}
    }
    const subject=verify(session,'sai-session')
    if(!subject) reject(401,'Please sign in with Sai Connect.')
    const member=await validateMember(subject.saiId, true)
    if(member.memberId!==subject.memberId) reject(401,'Please sign in again.')
    return saiWorkspace(member,body)
  }
  if (action === 'verifyOtp') {
    const subject = verify(body.challenge, 'review-admin-challenge')
    if (subject) {
      const member = await boundReviewAdmin(subject)
      if (!await redeemReviewAdminCode(member, body.otp)) reject(401, 'Incorrect or expired admin sign-in code.')
      res.setHeader('Set-Cookie', cookie(token(subject, 'review-admin-session', 28800), 28800))
      return { ok: true }
    }
  }
  if(action==='verifyOtp' && verify(body.challenge,'sai-review-code')) {
    const phone=verify(body.challenge,'sai-review-code')
    if(body.otp!=='123456' || !reviewMember(phone) || !(await get('account',phone))?.active) reject(401,'Incorrect or expired review code.')
    res.setHeader('Set-Cookie',cookie(token(phone,'sai-review-session',28800),28800))
    return {ok:true}
  }
  if (action === 'requestOtp') {
    const phone = normaliseSaiId(body.phone)
    if (!phone) reject(400, 'Enter your numeric Sai Connect ID or registered mobile number.')
    const bySaiId = body.bySaiId === true
    const account = !bySaiId && /^\d{10}$/.test(phone) && (await get('account', phone))
    if (!body.saiReview && !account?.active) {
      const member = await reviewAdminProfile(phone, bySaiId)
      if (member) {
        const subject = { identifier: phone, bySaiId, binding: profileBinding(member) }
        return { challenge: token(subject, 'review-admin-challenge', 600), method: 'reviewAdminCode' }
      }
    }
    if (!passwordAccount(account) && (body.saiReview === true || /^\d{3}$/.test(phone))) {
      const member = reviewMember(phone)
      if (!member || !(account || await get('account', member.phone))?.active)
        reject(403, 'Choose a supported demo account.')
      return { challenge: token(member.phone, 'sai-review-code', 300), method: 'reviewOtp' }
    }
    if (!account?.active)
      reject(
        403,
        'Use the mobile number registered for your portal account. If you need access, contact your District President or portal administrator.',
      )
    if (passwordAccount(account)) {
      if (!process.env.ADMIN_PASSWORD)
        reject(
          503,
          'Set ADMIN_PASSWORD on the server and restart it to enable password sign-in.',
        )
      return {
        challenge: token(phone, 'admin-password', 300),
        method: 'password',
      }
    }
    return {
      challenge: token(phone, 'otp', 300),
      operator: !publicNumbers.has(phone),
    }
  }
  if (action === 'verifyOtp' || action === 'verifyPassword') {
    const passwordLogin = action === 'verifyPassword'
    const phone = verify(
      body.challenge,
      passwordLogin ? 'admin-password' : 'otp',
    )
    const account = phone && (await get('account', phone))
    const slot = Math.floor(Date.now() / 300000)
    const valid = passwordLogin
      ? passwordAccount(account) && validAdminPassword(body.password)
      : phone &&
        !passwordAccount(account) &&
        (publicNumbers.has(phone)
          ? body.otp === '123456'
          : [slot, slot - 1].some(
              (n) => operatorCode(phone, key(), n) === body.otp,
            ))
    if (!valid || !account?.active)
      reject(
        401,
        passwordLogin
          ? 'Incorrect password or expired sign-in request. Go back to start again if needed.'
          : 'Incorrect or expired sign-in code.',
      )
    const initialState =
      passwordLogin && body.includeWorkspace === true
        ? await workspace(account, {
            action: 'state',
            masterWorkspace: true,
            includeUnitReport: body.includeUnitReport,
          })
        : null
    res.setHeader(
      'Set-Cookie',
      cookie(
        token(
          phone,
          account.role === 'translator' ? 'translator-session' : 'session-v13',
          28800,
        ),
        28800,
      ),
    )
    return initialState ? { ok: true, workspace: initialState } : { ok: true }
  }
  const adminSubject = verify(session, 'review-admin-session')
  if (adminSubject) {
    const member = await boundReviewAdmin(adminSubject)
    return saiWorkspace({ ...member, assignments: [] }, body, { reviewAdmin: true })
  }
  const reviewPhone=verify(session,'sai-review-session')
  if(reviewPhone) return saiWorkspace(reviewMember(reviewPhone),body,{review:true})
  const translator = verify(session, 'translator-session')
  const phone = translator || verify(session, 'session-v13')
  if (!phone) reject(401, 'Please sign in to continue.')
  const profile = await get('account', phone)
  if (
    !profile?.active ||
    Boolean(translator) !== (profile.role === 'translator')
  )
    reject(401, 'Please sign in to continue.')
  const canIssueReviewCode = profile.phone === systemAdminPhone && profile.rights?.includes('users')
  if (action === 'issueReviewAdminCode') {
    if (!canIssueReviewCode) reject(403, 'The review system administrator must issue the sign-in code.')
    const saiId = normaliseSaiId(body.saiId)
    if (!saiId) reject(400, 'Enter a numeric Sai Connect ID.')
    return issueReviewAdminCode(saiId, profile.phone)
  }
  const result = await workspace(profile, body)
  if (result?.admins && result.roles) result.canIssueReviewCode = canIssueReviewCode
  return result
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
    const start = performance.now()
    const response = JSON.stringify(await handle(req, res, body))
    res.setHeader('Server-Timing', 'app;dur=' + (performance.now() - start).toFixed(1))
    res.end(response)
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
