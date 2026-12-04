import { defineConfig, devices } from '@playwright/test';

/**
 * QueUp automated E2E suite (Milestone 4). Targets the Docker Compose stack
 * (web at http://localhost:5173, api behind it). Run as:
 *
 *   docker compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --build
 *   npx playwright test
 *
 * The e2e overlay pins every OTP to a fixed code and lifts the per-IP OTP budget.
 * Specs run serially (workers 1) so the shared PostgreSQL state stays predictable;
 * each spec seeds its own business/customer with unique slugs and phone numbers.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
