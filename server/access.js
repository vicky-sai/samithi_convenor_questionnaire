import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

// System administrators sign in with ADMIN_PASSWORD whatever their account's role, and never
// with a member code. They are the only ones who use the password. Their 10-digit mobile numbers
// come from SYSTEM_ADMIN_PHONES, separated by commas, so they stay out of this public repository.
// Each still needs an active account.
export function systemAdminPhones(env = process.env) {
  return String(env.SYSTEM_ADMIN_PHONES || '').split(/[\s,]+/).filter((phone) => /^\d{10}$/.test(phone))
}
export const isSystemAdmin = (phone, env = process.env) => systemAdminPhones(env).includes(phone)

// How a portal account signs in as an administrator. Only the numbers in SYSTEM_ADMIN_PHONES use
// ADMIN_PASSWORD; other admin and translator accounts receive a one-time code on their number.
export function adminSignIn(account, env = process.env) {
  if (!account) return null
  if (isSystemAdmin(account.phone, env)) return 'password'
  return ['admin', 'translator'].includes(account.role) ? 'code' : null
}

export function validAdminPassword(value) {
  const expected = process.env.ADMIN_PASSWORD
  if (!expected || typeof value !== 'string' || !value) return false
  const digest = (text) => createHash('sha256').update(text, 'utf8').digest()
  return timingSafeEqual(digest(value), digest(expected))
}
export function operatorCode(
  phone,
  secret,
  slot = Math.floor(Date.now() / 300000),
) {
  return createHmac('sha256', secret)
    .update('sdf-operator-v1|' + phone + '|' + slot)
    .digest('hex')
    .slice(0, 16)
}
