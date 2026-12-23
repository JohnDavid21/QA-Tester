import { defineConfig } from '@playwright/test';

const own = `**/tests/${process.env.QA_SLUG}/**/*.spec.{js,ts}`;
const steps = '**/checks/cases.spec.js';
// Set when only some test cases are run: their IDs, and where they run from ("steps", "file" or "steps,file").
const only = process.env.QA_ONLY_CASES;
const from = (process.env.QA_ONLY_FROM ?? '').split(',');

// The dashboard starts Playwright with these QA_ values set for one project.
export default defineConfig({
  testDir: '.',
  testMatch: only ? [from.includes('steps') && steps, from.includes('file') && own].filter(Boolean) : ['**/checks/builtin.spec.js', steps, own],
  grep: only ? new RegExp(`(?<![\\w-])(?:${only.replaceAll(',', '|')})\\b`, 'i') : /.*/,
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
