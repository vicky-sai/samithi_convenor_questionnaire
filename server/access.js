import { createHmac } from 'node:crypto'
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
