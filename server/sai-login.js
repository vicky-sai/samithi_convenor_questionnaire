import { timeStage } from './request-timing.js'
import { memberCodesEnabled, sessionSecret } from './config.js'
import { get } from './store.js'
import { systemAdminPhone } from './access.js'
import { reviewAdminProfile } from './review-admin-login.js'
import { randomBytes, createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { query, transaction } from './database.js'
import { accessRules, memberRoleChoices, saiMember } from './sai-access.js'
import { problem, servicePath } from './organisation-source.js'
import { normaliseSaiId, memberIdentifier } from '../src/data/sai-access.js'

const digest = (value) => createHash('sha256').update(value).digest()
const denied = () => problem(401, 'The code is incorrect or has expired.')
export function liveSignIn() {
  const mode = process.env.SAICONNECT_AUTH_MODE || 'review'
  if (!['review', 'otp'].includes(mode))
    throw problem(503, 'The configured sign-in mode is unavailable.')
  return mode === 'otp'
}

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

export async function manualCodeMember(identifier) {
  if (!memberCodesEnabled()) throw problem(403, 'Member sign-in codes are disabled.')
  const member = await eligibleMember(identifier)
  const local = await get('account', member.phone)
  if (member.phone === systemAdminPhone ||
      (local?.active && ['admin','translator','config','approver'].includes(local.role)) ||
      await reviewAdminProfile(member.saiId, true) || await reviewAdminProfile(member.phone, false))
    throw problem(403, 'Use the admin sign-in for this account.')
  return member
}

const manualReference = 'sdf:member-code:v1'
function memberCodeHash(member, code) {
  return createHmac('sha256', sessionSecret())
    .update(JSON.stringify([manualReference, member.saiId, member.memberId, member.phone, code]))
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
      [member.saiId,member.memberId ?? '',memberCodeHash(member,code),manualReference])
    const audit = await q(`INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
      SELECT id,'MEMBER_SIGN_IN',?,'Issue member sign-in code','Issued a single-use code for 10 minutes.'
      FROM app_user WHERE external_subject=?`, [member.saiId,actor])
    if (!audit.affectedRows) throw problem(403, 'An authorised administrator is required.')
  })
  return {code, name:member.name}
}

export async function redeemMemberCode(identifier, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw denied()
  const member = await manualCodeMember(identifier)
  const hash = memberCodeHash(member, code)
  const accepted = await transaction(async q => {
    const [row] = await q(`SELECT token_hash FROM sai_login_challenge WHERE sai_id=?
      AND provider_reference=? AND expires_at>UTC_TIMESTAMP(6) AND attempts<5 FOR UPDATE`,
      [member.saiId,manualReference])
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

// An explicitly configured provider must issue a challenge and attest the verified identity.
export async function sendCode(identifier) {
  const member = await eligibleMember(identifier)
  if (
    !process.env.SAICONNECT_OTP_SEND_PATH ||
    !process.env.SAICONNECT_OTP_VERIFY_PATH
  )
    throw problem(
      503,
      'Sai Connect OTP delivery and verification are awaiting configuration.',
    )
  const challenge = randomBytes(32).toString('base64url'),
    hash = digest(challenge)
  // A unique member row serialises resend requests made by ID or mobile.
  await query(
    `INSERT INTO sai_login_challenge(sai_id,member_id,token_hash,sent_at,expires_at)
    VALUES (?,?,?,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6)+INTERVAL 5 MINUTE)
    ON DUPLICATE KEY UPDATE token_hash=IF(sent_at<=UTC_TIMESTAMP(6)-INTERVAL 60 SECOND,VALUES(token_hash),token_hash),
    member_id=IF(token_hash=VALUES(token_hash),VALUES(member_id),member_id),
    attempts=IF(token_hash=VALUES(token_hash),0,attempts),provider_reference=IF(token_hash=VALUES(token_hash),NULL,provider_reference),
    expires_at=IF(token_hash=VALUES(token_hash),VALUES(expires_at),expires_at),sent_at=IF(token_hash=VALUES(token_hash),VALUES(sent_at),sent_at)`,
    [member.saiId, member.memberId ?? '', hash],
  )
  if (
    !(
      await query('SELECT 1 FROM sai_login_challenge WHERE token_hash=?', [
        hash,
      ])
    ).length
  )
    throw problem(429, 'Wait one minute before requesting another code.')
  const reply = await providerRequest(process.env.SAICONNECT_OTP_SEND_PATH, {
    SaiConnectID: member.saiId,
    RegisteredMobile: member.phone,
    ...(member.memberId && { MemberID: member.memberId }),
  })
  const ref = reply?.Data?.ChallengeID
  if (
    reply?.Success !== true ||
    typeof ref !== 'string' ||
    !ref.trim() ||
    ref.length > 255
  )
    throw problem(503, 'Sai Connect did not issue an OTP challenge.')
  await query(
    'UPDATE sai_login_challenge SET provider_reference=? WHERE token_hash=?',
    [ref, hash],
  )
  return { challenge, method: 'saiOtp' }
}

export async function verifyCode(challenge, otp) {
  if (
    typeof challenge !== 'string' ||
    !/^[\w-]{43}$/.test(challenge) ||
    typeof otp !== 'string' ||
    !/^\d{6}$/.test(otp)
  )
    throw denied()
  const hash = digest(challenge)
  const attempt = await query(
    `UPDATE sai_login_challenge SET attempts=attempts+1 WHERE token_hash=? AND provider_reference IS NOT NULL AND expires_at>UTC_TIMESTAMP(6) AND attempts<5`,
    [hash],
  )
  if (!attempt.affectedRows) throw denied()
  const [row] = await query(
    'SELECT sai_id AS saiId,member_id AS memberId,provider_reference AS reference FROM sai_login_challenge WHERE token_hash=?',
    [hash],
  )
  if (!row) throw denied()
  const reply = await providerRequest(process.env.SAICONNECT_OTP_VERIFY_PATH, {
    SaiConnectID: row.saiId,
    ...(row.memberId && { MemberID: row.memberId }),
    ChallengeID: row.reference,
    OTP: otp,
  })
  if (
    reply?.Success !== true ||
    reply.Data?.Verified !== true ||
    normaliseSaiId(reply.Data.SaiConnectID) !== row.saiId ||
    (row.memberId && String(reply.Data.MemberID) !== row.memberId)
  )
    throw denied()
  if (
    !(
      await query(
        'DELETE FROM sai_login_challenge WHERE token_hash=? AND expires_at>UTC_TIMESTAMP(6)',
        [hash],
      )
    ).affectedRows
  )
    throw denied()
  return { saiId: row.saiId, memberId: row.memberId || null }
}
