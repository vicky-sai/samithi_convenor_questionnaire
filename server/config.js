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
// Review sign-in supports private member codes until SMS is configured.
export const memberCodesEnabled = () =>
  (process.env.SAICONNECT_AUTH_MODE || 'review') === 'review' &&
  !process.env.SAICONNECT_OTP_SEND_PATH && !process.env.SAICONNECT_OTP_VERIFY_PATH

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
