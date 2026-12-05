import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const systemAdminPhone = '9000000109'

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
