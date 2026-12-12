import { loadEnv } from 'vite'
import { isSystemAdmin, operatorCode } from '../server/access.js'
const phone = process.argv[2],
  secret =
    process.env.SESSION_SECRET ||
    loadEnv('development', process.cwd(), 'SESSION_SECRET').SESSION_SECRET
const admins =
  process.env.SYSTEM_ADMIN_PHONES ??
  loadEnv('development', process.cwd(), 'SYSTEM_ADMIN_PHONES').SYSTEM_ADMIN_PHONES
if (isSystemAdmin(phone, { SYSTEM_ADMIN_PHONES: admins })) {
  console.error(
    'Sign in with the administrator password configured in ADMIN_PASSWORD.',
  )
  process.exit(1)
}
if (!/^\d{10}$/.test(phone || '') || !secret || secret.length < 32) {
  console.error(
    'Supply the registered 10-digit number and configure SESSION_SECRET (32 or more characters).',
  )
  process.exit(1)
}
console.log(operatorCode(phone, secret))
