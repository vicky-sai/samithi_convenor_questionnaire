// Only fixed operator messages belong here. Driver errors can contain credentials.
export class PortalConfigurationError extends Error {}

export function sessionSecret() {
  if (process.env.SESSION_SECRET?.length >= 32)
    return process.env.SESSION_SECRET
  throw new PortalConfigurationError(
    process.env.SESSION_SECRET
      ? 'SESSION_SECRET must contain at least 32 characters.'
      : 'SESSION_SECRET is missing from this deployment.',
  )
}
// SDF_TESTING_MODE=true: administrators issue private member sign-in codes, and the
// isolated demo can run. Unset or false: members receive a one-time password by SMS.
export function testingMode(env = process.env) {
  const value = String(env.SDF_TESTING_MODE ?? '').trim().toLowerCase()
  if (value === 'true') return true
  if (value === '' || value === 'false') return false
  throw Object.assign(new PortalConfigurationError('SDF_TESTING_MODE must be true or false.'), { status: 503 })
}
export const memberCodesEnabled = () => testingMode()

export const mysqlEnvKeys = [
  'MYSQL_HOST',
  'MYSQL_PORT',
  'MYSQL_DATABASE',
  'MYSQL_USER',
  'MYSQL_PASSWORD',
  'MYSQL_SSL_CA',
]

export function mysqlConfig(env = process.env) {
  const port = Number(env.MYSQL_PORT || 3306)
  if (
    !env.MYSQL_HOST ||
    !env.MYSQL_DATABASE ||
    !env.MYSQL_USER ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new PortalConfigurationError(
      'Configure MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER and a valid MYSQL_PORT.',
    )
  return {
    host: env.MYSQL_HOST,
    port,
    database: env.MYSQL_DATABASE,
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD || '',
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    jsonStrings: true,
    ...(env.MYSQL_SSL_CA ? { ssl: { ca: env.MYSQL_SSL_CA } } : {}),
  }
}
