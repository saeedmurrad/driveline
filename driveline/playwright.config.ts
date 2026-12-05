/**
 * Playwright Test setup for the DriveLine test cases (the "DriveLine website test cases" sheet).
 *
 *   npx playwright test                    look-only cases against the live site
 *   DL_TARGET=local npx playwright test    cases that send forms: local build + Firebase emulators
 *
 * Every run gets its own evidence folder in tmp/e2e-evidence/ (git-ignored): video, trace and
 * screenshots per test, the HTML report, results.json, and one record per sheet case
 * (cases/<ID>/record.md) written by tests/e2e/evidence-reporter.ts.
 *
 * The Claude API key for the screenshot checks and Stagehand is read from .env.test.local
 * (git-ignored: .env.*.local). Without it those checks are recorded as "skipped – no key".
 */
import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

if (existsSync('.env.test.local')) process.loadEnvFile('.env.test.local');

const TARGET = process.env.DL_TARGET === 'local' ? 'local' : 'live';
const BASE_URL = TARGET === 'local' ? process.env.BASE_URL || 'http://127.0.0.1:4310' : 'https://drivelinecarsales.co.uk';
// One id per run, shared with the worker processes (they inherit this environment).
process.env.DL_RUN_ID ??= new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const EVIDENCE = `tmp/e2e-evidence/${process.env.DL_RUN_ID}-${TARGET}`;
process.env.DL_EVIDENCE = EVIDENCE;
// DL_VIDEO=failures keeps video and trace only for failed tests (smaller runs); default: every test.
const KEEP = process.env.DL_VIDEO === 'failures' ? 'retain-on-failure' : 'on';
// A local run takes only the @writes cases, unless DL_ALL=1: then the look-only cases run on the local build
// too (to check a fix before it goes live).
const LOCAL_ALL = TARGET === 'local' && process.env.DL_ALL === '1';

/**
 * Which tests a project runs, from the tags each test carries:
 *   @desktop / @phone   the sheet's "Devices" column
 *   @writes             sends a form or changes data: local build + emulators only, never live
 *                       (a local run takes only these, unless DL_ALL=1)
 *   @stagehand          driven by Stagehand, which only drives Chrome
 */
function pick(device: 'desktop' | 'phone', engine: 'chrome' | 'webkit'): RegExp {
  const must = [`(?=.*@${device}\\b)`];
  const mustNot: string[] = [];
  if (TARGET === 'live') mustNot.push('@writes');
  else if (!LOCAL_ALL) must.push('(?=.*@writes\\b)');
  if (engine === 'webkit') mustNot.push('@stagehand');
  return new RegExp(`^${must.join('')}${mustNot.map((t) => `(?!.*${t}\\b)`).join('')}`);
}

export default defineConfig({
  testDir: 'tests/e2e/cases',
  outputDir: `${EVIDENCE}/raw`,
  workers: 2, // at most two test streams at once
  fullyParallel: true,
  retries: 0, // a flaky test should show as flaky, not be hidden by a silent retry
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: `${EVIDENCE}/report`, open: 'never' }],
    ['json', { outputFile: `${EVIDENCE}/results.json` }],
    ['./tests/e2e/evidence-reporter.ts', { folder: EVIDENCE }],
  ],
  metadata: { target: TARGET, baseURL: BASE_URL, runId: process.env.DL_RUN_ID },
  use: {
    baseURL: BASE_URL,
    video: KEEP,
    trace: KEEP,
    screenshot: 'on',
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    // The service worker has its own check (scripts/pwa-check.mjs); here it would hide requests
    // from the live-site guard in tests/e2e/fixtures.ts.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'chrome-desktop',
      grep: pick('desktop', 'chrome'),
      use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1366, height: 860 } },
    },
    { name: 'chrome-phone', grep: pick('phone', 'chrome'), use: { ...devices['Pixel 7'], channel: 'chrome' } },
    {
      name: 'webkit-desktop',
      grep: pick('desktop', 'webkit'),
      use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 860 } },
    },
    { name: 'webkit-iphone', grep: pick('phone', 'webkit'), use: { ...devices['iPhone 15'] } },
  ],
});
