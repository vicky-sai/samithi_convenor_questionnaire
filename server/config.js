// Only fixed operator messages belong here. Driver errors can contain credentials.
export class PortalConfigurationError extends Error {}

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
