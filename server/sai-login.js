import { timeStage } from './request-timing.js'
import { memberCodesEnabled, sessionSecret, testingMode } from './config.js'
import { sendOtpSms } from './sms-otp.js'
import { get } from './store.js'
import { isSystemAdmin } from './access.js'
import { reviewAdminProfile } from './review-admin-login.js'
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { query, transaction } from './database.js'
import { accessRules, memberRoleChoices, saiMember } from './sai-access.js'
import { problem, servicePath } from './organisation-source.js'
import { memberIdentifier } from '../src/data/sai-access.js'

const denied = () => problem(401, 'The code is incorrect or has expired.')
// Members receive an SMS one-time password unless SDF_TESTING_MODE=true.
export const liveSignIn = () => !testingMode()

async function providerRequest(path, body, identifier) {
  const base = process.env.SAICONNECT_BASE_URL,
    key = process.env.SAICONNECT_API_KEY
  if (!path || !base || !key)
    throw problem(503, 'Sai Connect sign-in is not configured.')
  const url = new URL(servicePath(path), new URL(base).origin)
  if (url.protocol !== 'https:' || url.origin !== new URL(base).origin)
    throw problem(503, 'Configure a secure Sai Connect endpoint.')
  if (identifier) url.searchParams.set('userId', identifier)
  let response
  try {
    response = await fetch(url, {
      method: identifier ? 'GET' : 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      body: identifier ? undefined : JSON.stringify(body),
    })
  } catch {
    throw problem(503, 'Sai Connect is unavailable. Try again shortly.')
  }
  if (response.status >= 500 || response.status === 429)
    throw problem(503, 'Sai Connect is unavailable. Try again shortly.')
  if (identifier && [401,403].includes(response.status))
    throw problem(503, 'Sai Connect could not authenticate the portal.')
  if (identifier && response.status === 404)
    throw problem(403, 'No eligible Sai Connect membership was found.')
  if (!response.ok) throw denied()
  return response.json().catch(() => {
    throw problem(503, 'Sai Connect returned an unreadable response.')
  })
}

export async function validateMember(identifier) {
  const input = memberIdentifier(identifier)
  if (!input)
    throw problem(400, 'Enter your 6-digit Sai Connect ID or 10-digit registered mobile number.')
  const member = saiMember(await timeStage('member', () => providerRequest('/api/v1/validate-user', undefined, input)))
  if (member.saiId.length !== 6 || (input.length === 10 ? member.phone : member.saiId) !== input)
    throw problem(403, 'Sai Connect could not confirm this identifier.')
  return member
}

async function eligibleMember(identifier) {
  const member = await validateMember(identifier)
  const grants = memberRoleChoices(member, await accessRules(false))
  if (!grants.length)
    throw problem(403, 'No active access rule matches your Sai Connect assignments.')
  return { ...member, grants }
}

// A member who signs in with a code: eligible under an access rule, and not an administrator,
// who signs in with the password instead.
async function codeMember(identifier) {
  const member = await eligibleMember(identifier)
  const local = await get('account', member.phone)
  if (isSystemAdmin(member.phone) ||
      (local?.active && ['admin','translator','config','approver'].includes(local.role)) ||
      await reviewAdminProfile(member.saiId, true) || await reviewAdminProfile(member.phone, false))
    throw problem(403, 'Use the admin sign-in for this account.')
  return member
}

export async function manualCodeMember(identifier) {
  if (!memberCodesEnabled()) throw problem(403, 'Member sign-in codes are disabled.')
  return codeMember(identifier)
}

// Each member has at most one pending code. Only its keyed hash is stored.
const manualReference = 'sdf:member-code:v1'
const smsReference = 'sdf:sms-otp:v1'
function codeHash(reference, member, code) {
  return createHmac('sha256', sessionSecret())
    .update(JSON.stringify([reference, member.saiId, member.memberId, member.phone, code]))
    .digest()
}

export async function issueMemberCode(identifier, actor) {
  const member = await manualCodeMember(identifier)
  const code = String(randomInt(1000000)).padStart(6,'0')
  await transaction(async q => {
    await q(`INSERT INTO sai_login_challenge(sai_id,member_id,token_hash,provider_reference,attempts,sent_at,expires_at)
      VALUES (?,?,?,?,0,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6)+INTERVAL 10 MINUTE)
      ON DUPLICATE KEY UPDATE member_id=VALUES(member_id),token_hash=VALUES(token_hash),
      provider_reference=VALUES(provider_reference),attempts=0,sent_at=VALUES(sent_at),expires_at=VALUES(expires_at)`,
      [member.saiId,member.memberId ?? '',codeHash(manualReference,member,code),manualReference])
    const audit = await q(`INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
      SELECT id,'MEMBER_SIGN_IN',?,'Issue member sign-in code','Issued a single-use code for 10 minutes.'
      FROM app_user WHERE external_subject=?`, [member.saiId,actor])
    if (!audit.affectedRows) throw problem(403, 'An authorised administrator is required.')
  })
  return {code, name:member.name}
}

// A code works once, before it expires, and allows five wrong attempts.
async function redeem(reference, member, code) {
  const hash = codeHash(reference, member, code)
  const accepted = await transaction(async q => {
    const [row] = await q(`SELECT token_hash FROM sai_login_challenge WHERE sai_id=?
      AND provider_reference=? AND expires_at>UTC_TIMESTAMP(6) AND attempts<5 FOR UPDATE`,
      [member.saiId,reference])
    if (!row) return false
    if (!timingSafeEqual(hash,row.token_hash)) {
      await q('UPDATE sai_login_challenge SET attempts=attempts+1 WHERE sai_id=?',[member.saiId])
      return false
    }
    await q('DELETE FROM sai_login_challenge WHERE sai_id=?',[member.saiId])
    return true
  })
  if (!accepted) throw denied()
  return member
}

export async function redeemMemberCode(identifier, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw denied()
  return redeem(manualReference, await manualCodeMember(identifier), code)
}

// Sends a one-time password by SMS to the mobile registered in Sai Connect, never to the
// number typed at sign-in. It lasts 5 minutes. A new code replaces it only after a minute,
// which also limits SMS cost; the row serialises requests made by ID or mobile.
export async function sendCode(identifier) {
  const member = await codeMember(identifier)
  await sendSmsChallenge(smsReference, member)
  return member
}

export async function verifyCode(identifier, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw denied()
  return redeem(smsReference, await codeMember(identifier), code)
}

// Administrators other than those in SYSTEM_ADMIN_PHONES receive the same kind of one-time
// password, sent to the mobile recorded against their admin profile (keyed by its Sai Connect
// ID) or their portal account (keyed by that mobile). Member codes cannot be used here.
const adminReference = 'sdf:admin-otp:v1'
const adminChallenge = (key, phone) => ({ saiId: key, memberId: '', phone })

export function sendAdminCode(key, phone) {
  return sendSmsChallenge(adminReference, adminChallenge(key, phone))
}

export async function verifyAdminCode(key, phone, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw denied()
  await redeem(adminReference, adminChallenge(key, phone), code)
}

// When the SMS service is down, a system administrator can issue an admin profile a code
// instead. It lasts 10 minutes and works once. While it waits, signing in asks for it rather
// than sending an SMS. It is kept like the other codes, under its own reference, so it cannot
// sign in a member, and a member's code cannot sign in an administrator.
const issuedAdminReference = 'sdf:admin-code:v1'
const issuedChallenge = (profile) => ({ saiId: profile.saiId, memberId: '', phone: profile.phone })

export async function issueAdminCode(saiId, actor) {
  if (typeof saiId !== 'string' || !/^\d{6}$/.test(saiId)) throw problem(400, 'Choose an admin profile.')
  const profile = await reviewAdminProfile(saiId, true)
  if (!profile)
    throw problem(404, 'Only an active admin profile with a mobile number and a role can receive a sign-in code.')
  const code = String(randomInt(1000000)).padStart(6,'0')
  await transaction(async q => {
    await q(`INSERT INTO sai_login_challenge(sai_id,member_id,token_hash,provider_reference,attempts,sent_at,expires_at)
      VALUES (?,?,?,?,0,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6)+INTERVAL 10 MINUTE)
      ON DUPLICATE KEY UPDATE member_id=VALUES(member_id),token_hash=VALUES(token_hash),
      provider_reference=VALUES(provider_reference),attempts=0,sent_at=VALUES(sent_at),expires_at=VALUES(expires_at)`,
      [profile.saiId, '', codeHash(issuedAdminReference, issuedChallenge(profile), code), issuedAdminReference])
    const audit = await q(`INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
      SELECT id,'ADMIN_SIGN_IN',?,'Issue admin sign-in code','Issued a single-use code for 10 minutes.'
      FROM app_user WHERE external_subject=?`, [profile.saiId, actor])
    if (!audit.affectedRows) throw problem(403, 'A system administrator is required.')
  })
  return { code, name: profile.name }
}

// Whether an admin profile has an issued code waiting.
export async function issuedAdminCode(saiId) {
  const rows = await query(
    `SELECT 1 FROM sai_login_challenge WHERE sai_id=? AND provider_reference=?
    AND expires_at>UTC_TIMESTAMP(6) AND attempts<5`,
    [saiId, issuedAdminReference],
  )
  return rows.length > 0
}

export async function redeemAdminCode(profile, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw denied()
  await redeem(issuedAdminReference, issuedChallenge(profile), code)
}

async function sendSmsChallenge(reference, member) {
  const code = String(randomInt(1000000)).padStart(6,'0')
  const hash = codeHash(reference, member, code)
  await query(
    `INSERT INTO sai_login_challenge(sai_id,member_id,token_hash,provider_reference,attempts,sent_at,expires_at)
    VALUES (?,?,?,?,0,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6)+INTERVAL 5 MINUTE)
    ON DUPLICATE KEY UPDATE token_hash=IF(sent_at<=UTC_TIMESTAMP(6)-INTERVAL 60 SECOND,VALUES(token_hash),token_hash),
    member_id=IF(token_hash=VALUES(token_hash),VALUES(member_id),member_id),
    provider_reference=IF(token_hash=VALUES(token_hash),VALUES(provider_reference),provider_reference),
    attempts=IF(token_hash=VALUES(token_hash),0,attempts),
    expires_at=IF(token_hash=VALUES(token_hash),VALUES(expires_at),expires_at),
    sent_at=IF(token_hash=VALUES(token_hash),VALUES(sent_at),sent_at)`,
    [member.saiId, member.memberId ?? '', hash, reference],
  )
  if (!(await query('SELECT 1 FROM sai_login_challenge WHERE token_hash=?', [hash])).length)
    throw problem(429, 'Wait one minute before requesting another code.')
  try {
    await sendOtpSms(member.phone, code)
  } catch (error) {
    // A code that was never sent must not hold up the next request.
    await query('DELETE FROM sai_login_challenge WHERE token_hash=?', [hash])
    throw error
  }
}
