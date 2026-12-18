import { withRequestTiming } from './request-timing.js'
import { saiWorkspace, viewerIntroduction } from './sai-workspace.js'
import { liveRoleCatalogue } from './sai-assignment-catalogue.js'
import { reviewAdminProfile } from './review-admin-login.js'
import {
  liveSignIn, validateMember, sendCode, verifyCode, manualCodeMember, redeemMemberCode, sendAdminCode, verifyAdminCode,
  issueAdminCode, issuedAdminCode, redeemAdminCode,
} from './sai-login.js'
import { receiptActions, canonicalRequest, versionedIntent } from '../src/data/request-identity.js'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { get } from './store.js'
import { PortalConfigurationError, sessionSecret as key, memberCodesEnabled } from './config.js'
import { memberIdentifier } from '../src/data/sai-access.js'
import { publicNumbers } from './fixtures.js'
import { adminSignIn, operatorCode, validAdminPassword } from './access.js'
import { workspace, reject } from './workspace.js'
import { readMaintenance, maintenanceView, closedError, changeMaintenance } from './maintenance.js'
import { respondentLanguages } from './portal-settings.js'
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
// Only the system administrators listed in SYSTEM_ADMIN_PHONES sign in with ADMIN_PASSWORD.
const passwordAccount = (account) => adminSignIn(account) === 'password'
// Other local admin and translator accounts sign in with a one-time password sent to their number.
const codeAdminAccount = (account) => adminSignIn(account) === 'code'
const codeSession = (account) => account.role === 'translator' ? 'translator-otp-session' : 'admin-otp-session'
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
  // The languages offered on the first page and in the language choice, before sign-in too.
  if (action === 'languages') return { languages: await respondentLanguages() }
  const session = (req.headers.cookie || '')
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith('samithi_session='))
    ?.slice(16)
  const isolatedReview = !liveRoleCatalogue() && !liveSignIn()
  // Maintenance mode: while it is on, only the system administrator who switched it on uses
  // the portal. Everyone else is refused at sign-in and on their next request.
  const maintenance = await readMaintenance()
  if (maintenance.on && action === 'verifyOtp') throw await closedError(maintenance)
  // Sai Connect members: an SMS one-time password, or in testing mode a code an administrator issued.
  if (action === 'verifyOtp') {
    const testing = memberCodesEnabled()
    const identifier = verify(body.challenge, testing ? 'member-sign-in-code' : 'sms-otp')
    if (identifier) {
      const member = testing
        ? await redeemMemberCode(identifier, body.otp)
        : await verifyCode(identifier, body.otp)
      const { saiId, memberId, grants } = member
      res.setHeader('Set-Cookie', cookie(token({ saiId, memberId }, 'sai-member-session', 28800), 28800))
      const workspace = body.includeWorkspace === true && grants.length === 1 &&
        viewerIntroduction(member, grants, grants[0])
      return workspace ? { ok: true, workspace } : { ok: true }
    }
  }
  // Admin profiles and local admin or translator accounts: a one-time password sent by SMS to
  // the mobile recorded against the profile or account. The shared password is not accepted.
  if (action === 'verifyOtp') {
    const subject = verify(body.challenge, 'review-admin-otp')
    if (subject) {
      const member = await boundReviewAdmin(subject)
      await verifyAdminCode(member.saiId, member.phone, body.otp)
      res.setHeader('Set-Cookie', cookie(token(subject, 'review-admin-otp-session', 28800), 28800))
      return { ok: true }
    }
    // A code a system administrator issued to the admin profile opens the same session.
    const issued = verify(body.challenge, 'review-admin-issued-code')
    if (issued) {
      const member = await boundReviewAdmin(issued)
      await redeemAdminCode(member, body.otp)
      res.setHeader('Set-Cookie', cookie(token(issued, 'review-admin-otp-session', 28800), 28800))
      return { ok: true }
    }
    const phone = verify(body.challenge, 'admin-sms-otp')
    if (phone) {
      const account = await get('account', phone)
      if (!account?.active || !codeAdminAccount(account)) reject(401, 'Incorrect or expired sign-in code.')
      await verifyAdminCode(phone, phone, body.otp)
      res.setHeader('Set-Cookie', cookie(token(phone, codeSession(account), 28800), 28800))
      return { ok: true }
    }
  }
  if (action === 'requestOtp') {
    const phone = memberIdentifier(body.phone)
    if (!phone) reject(400, 'Enter your 6-digit Sai Connect ID or 10-digit registered mobile number.')
    const bySaiId = phone.length !== 10
    const account = !bySaiId && (await get('account', phone))
    // Only system administrators, who sign in with the password, can sign in during maintenance.
    if (maintenance.on && !(account?.active && passwordAccount(account))) throw await closedError(maintenance)
    if (account?.active && passwordAccount(account)) return passwordChallenge(phone, 'admin-password')
    // The isolated review keeps local admin and translator accounts on operator codes below.
    const localAdmin = account?.active && codeAdminAccount(account)
    if (localAdmin && !isolatedReview) {
      await sendAdminCode(phone, phone)
      return { method: 'saiOtp', challenge: token(phone, 'admin-sms-otp', 300) }
    }
    const member = !localAdmin && (await reviewAdminProfile(phone, bySaiId))
    if (member) {
      const subject = { identifier: phone, bySaiId, binding: profileBinding(member) }
      // A code a system administrator issued, for when SMS is down, is asked for instead.
      if (await issuedAdminCode(member.saiId))
        return { method: 'adminCode', challenge: token(subject, 'review-admin-issued-code', 600) }
      await sendAdminCode(member.saiId, member.phone)
      return { method: 'saiOtp', challenge: token(subject, 'review-admin-otp', 300) }
    }
    const localOperator = account?.active && ['config','approver'].includes(account.role)
    if (isolatedReview && !account?.active) reject(403, 'No active review account matches this identifier.')
    if (!localOperator && !isolatedReview) {
      if (memberCodesEnabled()) {
        await manualCodeMember(phone)
        return {method:'memberCode', challenge:token(phone, 'member-sign-in-code', 600)}
      }
      await sendCode(phone)
      return {method:'saiOtp', challenge:token(phone, 'sms-otp', 300)}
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
    // Another system administrator signs in during maintenance and is then offered to take over.
    const initialState =
      passwordLogin && body.includeWorkspace === true && (!maintenance.on || maintenance.by === phone)
        ? {
            ...(await workspace(account, {
              action: 'state',
              masterWorkspace: true,
              includeUnitReport: body.includeUnitReport,
            })),
            maintenance: await maintenanceView(maintenance, phone),
            systemAdmin: true,
          }
        : null
    res.setHeader(
      'Set-Cookie',
      cookie(
        token(
          phone,
          passwordLogin ? (account.role === 'translator' ? 'translator-session' : 'admin-session')
            : codeAdminAccount(account) ? codeSession(account)
            : ['config','approver'].includes(account.role) ? 'operator-session' : 'local-member-session',
          28800,
        ),
        28800,
      ),
    )
    return initialState ? { ok: true, workspace: initialState } : { ok: true }
  }
  const memberSubject = verify(session, 'sai-member-session')
  if (memberSubject) {
    if (maintenance.on) throw await closedError(maintenance)
    const member = await validateMember(memberSubject.saiId)
    if (member.memberId !== memberSubject.memberId) reject(401, 'Please sign in again.')
    return saiWorkspace(member, body)
  }
  // Admin profile sessions opened with the shared password ('review-admin-session') are no longer accepted.
  const adminSubject = verify(session, 'review-admin-otp-session')
  if (adminSubject) {
    if (maintenance.on) throw await closedError(maintenance)
    const member = await boundReviewAdmin(adminSubject)
    return saiWorkspace({ ...member, assignments: [] }, body, { reviewAdmin: true })
  }
  const translatorPassword = verify(session, 'translator-session')
  const translatorCode = verify(session, 'translator-otp-session')
  const translator = translatorPassword || translatorCode
  const adminPhone = verify(session, 'admin-session')
  const adminCode = verify(session, 'admin-otp-session')
  const operatorPhone = verify(session, 'operator-session')
  const localMember = verify(session, 'local-member-session')
  const legacyPhone = verify(session, 'session-v13')
  const phone = translator || adminPhone || adminCode || operatorPhone || localMember || legacyPhone
  if (!phone) reject(401, 'Please sign in to continue.')
  const profile = await get('account', phone)
  const memberRole = ['convenor','dp','state','national'].includes(profile?.role)
  // A password session stays valid only while its number is in SYSTEM_ADMIN_PHONES.
  if (!profile?.active ||
      Boolean(translator) !== (profile.role === 'translator') ||
      ((adminPhone || translatorPassword) && !passwordAccount(profile)) ||
      ((adminCode || translatorCode) && !codeAdminAccount(profile)) ||
      (operatorPhone && !['config','approver'].includes(profile.role)) ||
      (localMember && !(isolatedReview && memberRole)) ||
      (legacyPhone && (publicNumbers.has(phone) || memberRole)))
    reject(401, 'Please sign in to continue.')
  // Password sessions belong to system administrators only (checked above).
  const systemAdmin = Boolean(adminPhone || translatorPassword)
  if (action === 'maintenance') {
    if (!systemAdmin) reject(403, 'Only system administrators can change maintenance mode.')
    return changeMaintenance(body, phone)
  }
  if (maintenance.on && !(systemAdmin && maintenance.by === phone)) throw await closedError(maintenance, systemAdmin)
  // A sign-in code for an admin profile signs in with all its permissions, so only system
  // administrators issue one.
  if (action === 'issueAdminCode') {
    if (!systemAdmin) reject(403, 'Only system administrators can issue an admin sign-in code.')
    return issueAdminCode(body.saiId, phone)
  }
  const result = await workspace(profile, body)
  return systemAdmin && action === 'state'
    ? { ...result, maintenance: await maintenanceView(maintenance, phone), systemAdmin: true }
    : result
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
        ...(error.status === 409 && error.confirmRequired === true && { confirmRequired: true }),
        ...(error.status === 503 && error.maintenance && { maintenance: error.maintenance }),
      }),
    )
  }
}
