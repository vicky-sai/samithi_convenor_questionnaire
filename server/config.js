export const databaseUrlKeys = [
  'SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL',
  'DATABASE_URL',
  'POSTGRES_URL',
]

export function databaseUrl(env = process.env) {
  for (const name of databaseUrlKeys) {
    if (env[name]) return env[name]
  }
}

// Only fixed operator messages belong here. Driver errors can contain credentials.
export class PortalConfigurationError extends Error {}
