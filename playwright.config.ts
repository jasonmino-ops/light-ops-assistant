import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3000'
const target = new URL(baseURL)
if (!['http:', 'https:'].includes(target.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) ||
    target.username || target.password) {
  throw new Error('Playwright integration requires an isolated loopback target')
}

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  testIgnore: '**/smoke/production-smoke.spec.ts',
  outputDir: 'test-results',
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: {
      'x-tenant-id': 'seed-tenant-001',
      'x-user-id': 'seed-user-boss',
      'x-store-id': 'seed-store-a',
      'x-role': 'OWNER',
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})
