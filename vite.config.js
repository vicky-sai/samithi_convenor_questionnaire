import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { portal } from './server/portal.js'
import { mysqlEnvKeys } from './server/config.js'
import { smsEnvKeys } from './server/sms-otp.js'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const name of [
    ...mysqlEnvKeys,
    'SESSION_SECRET',
    'ADMIN_PASSWORD',
    'SYSTEM_ADMIN_PHONES',
    'SAICONNECT_BASE_URL',
    'SAICONNECT_API_KEY',
    'SDF_TESTING_MODE',
    ...smsEnvKeys,
  ]) {
    if (env[name] && !process.env[name]) process.env[name] = env[name]
  }
  const mount = (server) => {
    server.middlewares.use('/api/portal', portal)
  }
  return {
    plugins: [
      react(),
      {
        name: 'local-portal-api',
        configureServer: mount,
        configurePreviewServer: mount,
      },
    ],
  }
})
