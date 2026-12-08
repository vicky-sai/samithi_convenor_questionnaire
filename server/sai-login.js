import { randomBytes, createHash } from 'node:crypto'
import { query } from './database.js'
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
  const member = saiMember(await providerRequest('/api/v1/validate-user', undefined, input))
  if (member.saiId.length !== 6 || (input.length === 10 ? member.phone : member.saiId) !== input)
    throw problem(403, 'Sai Connect could not confirm this identifier.')
  return member
}

// An explicitly configured provider must issue a challenge and attest the verified identity.
export async function sendCode(identifier) {
  const member = await validateMember(identifier)
  if (!memberRoleChoices(member, await accessRules(false)).length)
    throw problem(403, 'No active access rule matches your Sai Connect assignments.')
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
