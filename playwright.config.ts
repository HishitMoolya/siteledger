import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 65000,
  use: {
    actionTimeout: 4500,
    baseURL: 'http://127.0.0.1:4344',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: 'npm start',
    url: 'http://127.0.0.1:4344/health',
    timeout: 60000,
    env: { PORT: '4344', DATA_DIR: 'memory://', SITE_MODE: 'demo' },
  },
})
