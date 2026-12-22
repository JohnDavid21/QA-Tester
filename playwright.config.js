import { defineConfig } from '@playwright/test';

// The dashboard starts Playwright with these QA_ values set for one project.
export default defineConfig({
  testDir: '.',
  testMatch: ['**/checks/builtin.spec.js', '**/checks/cases.spec.js', `**/tests/${process.env.QA_SLUG}/**/*.spec.{js,ts}`],
  outputDir: process.env.QA_OUTPUT_DIR,
  reporter: [['json', { outputFile: process.env.QA_REPORT_FILE }]],
  workers: 1, // "php artisan serve" handles one request at a time
  timeout: 45_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: process.env.QA_BASE_URL,
    actionTimeout: 8_000,
    navigationTimeout: 20_000,
    screenshot: 'only-on-failure',
    // Traces and videos stay off: a trace records typed passwords in plain text.
    launchOptions: process.env.QA_BROWSER_PATH ? { executablePath: process.env.QA_BROWSER_PATH } : {},
    trace: 'off',
    video: 'off',
  },
});
