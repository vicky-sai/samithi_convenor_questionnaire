import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

// System administrators sign in with ADMIN_PASSWORD whatever their account's role, and never
// with a member code. Their 10-digit mobile numbers come from SYSTEM_ADMIN_PHONES, separated by
// commas, so they stay out of this public repository. Each still needs an active account.
export function systemAdminPhones(env = process.env) {
  return String(env.SYSTEM_ADMIN_PHONES || '').split(/[\s,]+/).filter((phone) => /^\d{10}$/.test(phone))
}
export const isSystemAdmin = (phone, env = process.env) => systemAdminPhones(env).includes(phone)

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
