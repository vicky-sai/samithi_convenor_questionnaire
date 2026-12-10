import { withRequestTiming } from './request-timing.js'
import { saiWorkspace, reviewMember, viewerIntroduction } from './sai-workspace.js'
import { liveRoleCatalogue } from './sai-assignment-catalogue.js'
import { reviewAdminProfile } from './review-admin-login.js'
import { liveSignIn, validateMember, sendCode, verifyCode, manualCodeMember, redeemMemberCode } from './sai-login.js'
import { receiptActions, canonicalRequest, versionedIntent } from '../src/data/request-identity.js'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { get } from './store.js'
import { PortalConfigurationError, sessionSecret as key, memberCodesEnabled } from './config.js'
import { memberIdentifier } from '../src/data/sai-access.js'
import { publicNumbers } from './fixtures.js'
import { operatorCode, systemAdminPhone, validAdminPassword } from './access.js'
import { workspace, reject } from './workspace.js'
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
    (account.phone === systemAdminPhone || account.role === 'admin' || account.role === 'translator')
  )
}
function passwordChallenge(subject, purpose) {
  if (!process.env.ADMIN_PASSWORD)
    reject(503, 'Set ADMIN_PASSWORD on the server and restart it to enable password sign-in.')
  return { challenge: token(subject, purpose, 300), method: 'password' }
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
  if (receiptActions.has(action) && body.requestKey === undefined) {
    // Older clients already identify submissions and publications by their expected revision.
    const version = versionedIntent(body)
    if (version)
      body = { ...body, requestKey: 'sdf-intent-' + createHash('sha256').update(canonicalRequest(version)).digest('hex') }
    else reject(400,'A request key is required. Refresh the portal and retry.')
  }
  if (action === 'logout') {
    res.setHeader('Set-Cookie', cookie('', 0))
    return { ok: true }
  }
  const session = (req.headers.cookie || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('samithi_session='))
    ?.slice(16)
  const isolatedReview = !liveRoleCatalogue() && !liveSignIn()
  if (action === 'loginOptions') return { live:liveSignIn() }
  if (action === 'verifyOtp' && typeof body.challenge === 'string' && /^[\w-]{43}$/.test(body.challenge)) {
    const subject = await verifyCode(body.challenge, body.otp)
    res.setHeader('Set-Cookie', cookie(token(subject, 'sai-member-session', 28800), 28800))
    return {ok:true}
  }
  if (action === 'verifyOtp' && memberCodesEnabled()) {
    const identifier = verify(body.challenge, 'member-sign-in-code')
    if (identifier) {
      const member = await redeemMemberCode(identifier, body.otp)
      const { saiId, memberId, grants } = member
      res.setHeader('Set-Cookie', cookie(token({ saiId, memberId }, 'sai-member-session', 28800), 28800))
      const workspace = body.includeWorkspace === true && grants.length === 1 &&
        viewerIntroduction(member, grants, grants[0])
      return workspace ? { ok: true, workspace } : { ok: true }
    }
  }
  if (action === 'verifyPassword') {
    const subject = verify(body.challenge, 'review-admin-password')
    if (subject) {
      if (!validAdminPassword(body.password)) reject(401, 'Incorrect admin password.')
      await boundReviewAdmin(subject)
      res.setHeader('Set-Cookie', cookie(token(subject, 'review-admin-session', 28800), 28800))
      return { ok: true }
    }
  }
  if(!liveSignIn() && action==='verifyOtp' && verify(body.challenge,'sai-review-code')) {
    const phone=verify(body.challenge,'sai-review-code')
    if(body.otp!=='123456' || !reviewMember(phone) || !(await get('account',phone))?.active) reject(401,'Incorrect or expired review code.')
    res.setHeader('Set-Cookie',cookie(token(phone,'sai-review-session',28800),28800))
    return {ok:true}
  }
  if (action === 'requestOtp') {
    const demoMode = !liveSignIn()
    const demoId = demoMode && typeof body.phone === 'string' && /^\d{3}$/.test(body.phone.trim())
    const phone = demoId ? body.phone.trim() : memberIdentifier(body.phone)
    if (!phone) reject(400, 'Enter your 6-digit Sai Connect ID or 10-digit registered mobile number.')
    const bySaiId = phone.length !== 10
    const account = !bySaiId && (await get('account', phone))
    if (account?.active && passwordAccount(account)) return passwordChallenge(phone, 'admin-password')
    const member = await reviewAdminProfile(phone, bySaiId)
    if (member) {
      const subject = { identifier: phone, bySaiId, binding: profileBinding(member) }
      return passwordChallenge(subject, 'review-admin-password')
    }
    if (demoMode && (body.saiReview === true || demoId)) {
      const sample = reviewMember(phone)
      if (!sample || !(await get('account', sample.phone))?.active)
        reject(403, 'Choose a supported demo account.')
      return { challenge: token(sample.phone, 'sai-review-code', 300), method: 'reviewOtp' }
    }
    const localOperator = account?.active && ['config','approver'].includes(account.role)
    if (isolatedReview && !account?.active) reject(403, 'No active review account matches this identifier.')
    if (!localOperator && !isolatedReview) {
      if (memberCodesEnabled()) {
        await manualCodeMember(phone)
        return {method:'memberCode', challenge:token(phone, 'member-sign-in-code', 600)}
      }
      return sendCode(phone)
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
          ? isolatedReview && ['convenor','dp','state','national'].includes(account?.role) && body.otp === '123456'
          : (isolatedReview || ['config','approver'].includes(account?.role)) && [slot, slot - 1].some(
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
          account.role === 'translator' ? 'translator-session' : passwordLogin ? 'admin-session' : ['config','approver'].includes(account.role) ? 'operator-session' : 'local-member-session',
          28800,
        ),
        28800,
      ),
    )
    return initialState ? { ok: true, workspace: initialState } : { ok: true }
  }
  const memberSubject = verify(session, 'sai-member-session')
  if (memberSubject) {
    const member = await validateMember(memberSubject.saiId)
    if (member.memberId !== memberSubject.memberId) reject(401, 'Please sign in again.')
    return saiWorkspace(member, body)
  }
  const adminSubject = verify(session, 'review-admin-session')
  if (adminSubject) {
    const member = await boundReviewAdmin(adminSubject)
    return saiWorkspace({ ...member, assignments: [] }, body, { reviewAdmin: true })
  }
  const reviewPhone=verify(session,'sai-review-session')
  if(!liveSignIn() && reviewPhone) return saiWorkspace(reviewMember(reviewPhone),body,{review:true})
  const translator = verify(session, 'translator-session')
  const adminPhone = verify(session, 'admin-session')
  const operatorPhone = verify(session, 'operator-session')
  const localMember = verify(session, 'local-member-session')
  const legacyPhone = verify(session, 'session-v13')
  const phone = translator || adminPhone || operatorPhone || localMember || legacyPhone
  if (!phone) reject(401, 'Please sign in to continue.')
  const profile = await get('account', phone)
  const memberRole = ['convenor','dp','state','national'].includes(profile?.role)
  if (!profile?.active ||
      Boolean(translator) !== (profile.role === 'translator') ||
      (adminPhone && !passwordAccount(profile)) ||
      (operatorPhone && !['config','approver'].includes(profile.role)) ||
      (localMember && !(isolatedReview && memberRole)) ||
      (legacyPhone && (publicNumbers.has(phone) || memberRole)))
    reject(401, 'Please sign in to continue.')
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
    const response = await withRequestTiming(async () => JSON.stringify(await handle(req, res, body)), res)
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
        ...(error.status === 409 && error.stale === true && { stale: true }),
        ...(error.status === 409 && error.rerunRequired === true && { rerunRequired: true }),
      }),
    )
  }
}
