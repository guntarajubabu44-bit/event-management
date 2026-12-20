const fs = require('fs')
const { chromium, defineConfig, devices } = require('@playwright/test')

const e2eMongoUri = process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/tickety-e2e-test'
const hasBundledChromium = fs.existsSync(chromium.executablePath())

module.exports = defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: require.resolve('./e2e/global-setup.js'),
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(!hasBundledChromium && process.platform === 'win32' ? { channel: 'msedge' } : {}),
      },
    },
  ],
  webServer: [
    {
      command: 'node server.js',
      cwd: './server',
      url: 'http://127.0.0.1:5055/api/health',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        PORT: '5055',
        NODE_ENV: 'test',
        MONGO_URI: e2eMongoUri,
        JWT_SECRET: 'tickety-e2e-jwt-secret-key-at-least-32-chars',
        CLIENT_URL: 'http://127.0.0.1:4173',
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
        RAZORPAY_WEBHOOK_SECRET: '',
        SMTP_HOST: '',
        SMTP_USER: '',
        SMTP_PASSWORD: '',
        MSG91_AUTH_KEY: '',
        MSG91_TEMPLATE_ID: '',
      },
    },
    {
      command: 'npx vite --host 127.0.0.1 --port 4173 --strictPort --bypass-lock',
      cwd: './client',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        VITE_API_URL: 'http://127.0.0.1:5055/api',
      },
    },
  ],
})
