import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Local runs read credentials from .env.test; CI provides them as environment variables instead.
try {
  process.loadEnvFile(path.resolve(__dirname, '.env.test'));
} catch {
  // no .env.test — rely on the environment
}

// SERVICE_UNIT picks one unit for both triage and consultation.
if (process.env.SERVICE_UNIT) {
  process.env.TRIAGE_UNIT = process.env.SERVICE_UNIT;
  process.env.CONSULT_UNIT = process.env.SERVICE_UNIT;
}

export default defineConfig({
  testDir: path.resolve(__dirname, 'tests/e2e'),
  outputDir: path.resolve(__dirname, 'test-results'),
  timeout: 60_000,
  expect: { timeout: 5_000 },
  // All suites share one UAT account (room check-in, OTP limit, queue order), so run one worker.
  // Raise this only once each worker has its own test account.
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: process.env.BASE_URL || 'https://hmis-uat.tiberbu.health',
    actionTimeout: 10_000,
    navigationTimeout: 45_000,
    viewport: { width: 1280, height: 800 },
    ignoreHTTPSErrors: true,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'on-first-retry'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['junit', { outputFile: 'test-results/junit.xml' }],
    ['list']
  ],
  retries: 0
});
