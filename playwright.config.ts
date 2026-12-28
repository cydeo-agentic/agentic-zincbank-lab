import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * ZincBank Agentic STLC Playwright config.
 * Default target: live hosted ZincBank at https://zincbank.cydeo.io (override with BASE_URL).
 * Your personal funder login lives in .env (ZB_FUNDER_EMAIL, ZB_FUNDER_PASSWORD) — never committed.
 */
const envFile = join(import.meta.dirname, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  fullyParallel: true,
  workers: Number(process.env.ZB_WORKERS ?? 4),
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['./scripts/lib/smoke-log-reporter.mjs']],
  outputDir: 'artifacts/test-results',
  use: {
    baseURL: process.env.BASE_URL ?? 'https://zincbank.cydeo.io',
    testIdAttribute: 'data-testid',
    navigationTimeout: 45_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', testDir: './tests', use: { ...devices['Desktop Chrome'] } },
    { name: 'security', testDir: './security', use: { ...devices['Desktop Chrome'] } },
  ],
});
