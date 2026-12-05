import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { portal } from './server/portal.js'
import { databaseUrlKeys } from './server/config.js'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const name of [...databaseUrlKeys, 'SESSION_SECRET', 'ADMIN_PASSWORD']) {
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
