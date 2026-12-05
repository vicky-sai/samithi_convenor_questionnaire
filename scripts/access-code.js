import { loadEnv } from 'vite'
import { operatorCode, systemAdminPhone } from '../server/access.js'
const phone = process.argv[2],
  secret =
    process.env.SESSION_SECRET ||
    loadEnv('development', process.cwd(), 'SESSION_SECRET').SESSION_SECRET
if (phone === systemAdminPhone) {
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
