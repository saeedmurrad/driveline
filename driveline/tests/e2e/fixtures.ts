/**
 * What every DriveLine test gets:
 *  - sheetCase   the sheet row the test was generated from, added to the report as annotations
 *  - live guard  on the live site, any request that would store data (an enquiry, a visit count,
 *                an alert sign-up) is blocked and listed in the evidence; tests tagged @writes
 *                refuse to run anywhere but a local build with the emulators
 *  - logs        browser console errors and page crashes, saved with the test
 *  - site        go(path) and text() helpers (go adds ?emulators=1 on a local build)
 *  - ai          a Claude screenshot check (ai-check.ts), saved with the test
 */
import { test as base, expect, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test';
import { CASES, GENERATED, SHEET, type SheetCase } from './cases';
import { aiCheck, type AiVerdict } from './ai-check';

export { expect };
export const TARGET: 'live' | 'local' = process.env.DL_TARGET === 'local' ? 'local' : 'live';

/** Requests that store data. Never allowed to reach the live site from a test. */
const LIVE_WRITES: RegExp[] = [
  /firestore\.googleapis\.com\/.*documents:(commit|batchWrite|runTransaction)/, // visit counts, REST writes
  /firestore\.googleapis\.com\/google\.firestore\.v1\.Firestore\/Write\//, // enquiries (Firestore SDK)
  /workers\.dev\/push\//, // alert sign-ups, staff notifications, new-lead pushes
];

/**
 * On a local run nothing may reach the real Firebase project or the live worker, whatever the page does
 * (for example if the emulator switch ever failed). Any attempt is blocked and fails the test.
 */
const REAL_SERVICES = /^https:\/\/((firestore|identitytoolkit|securetoken|firebasestorage|firebaseinstallations)\.googleapis\.com|[^/]+\.workers\.dev)\//;

export interface Site {
  /** Opens a page of the site (adds ?emulators=1 on a local build) and waits for it to settle. */
  go(path: string): Promise<void>;
  /** The page's visible text. */
  text(): Promise<string>;
}

export interface Logs {
  errors: string[];
  crashes: string[];
}

type AiOptions = { locator?: Locator; fullPage?: boolean };

type Fixtures = {
  sheetCase: SheetCase;
  liveGuard: string[];
  logs: Logs;
  site: Site;
  ai: (question: string, options?: AiOptions) => Promise<AiVerdict>;
};

export const test = base.extend<Fixtures>({
  sheetCase: [
    async ({}, use, testInfo) => {
      const id = /^([A-Z]{3}-\d{2})/.exec(testInfo.title)?.[1];
      const c = id ? CASES[id] : undefined;
      if (!c) throw new Error(`Test "${testInfo.title}" does not start with a case ID from the sheet`);
      testInfo.annotations.push(
        { type: 'case', description: `${c.id} · ${c.title} (${c.priority})` },
        { type: 'sheet', description: `${SHEET.title} › ${SHEET.tab}, row ${c.row}, revision ${SHEET.revision}` },
        { type: 'generated', description: `${GENERATED.by} on ${GENERATED.on}` },
        { type: 'reviewed', description: GENERATED.reviewedBy ?? 'not reviewed yet' },
        { type: 'target', description: `${TARGET} · ${testInfo.project.use.baseURL}` },
      );
      if (c.knownIssue) testInfo.annotations.push({ type: 'known issue', description: c.knownIssue });
      await use(c);
    },
    { auto: true },
  ],

  liveGuard: [
    async ({ context, baseURL }, use, testInfo) => {
      if (TARGET === 'live' && testInfo.tags.includes('@writes')) {
        throw new Error('This test sends data, so it only runs on a local build with the emulators (DL_TARGET=local).');
      }
      if (TARGET === 'local' && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(baseURL ?? '')) {
        throw new Error(`DL_TARGET=local needs a local base URL, not ${baseURL}`);
      }
      const blocked: string[] = [];
      await prepareContext(context, blocked);
      await use(blocked);
      if (blocked.length) {
        const what = TARGET === 'live' ? 'that would have stored data' : 'to the real Firebase project or the live worker';
        testInfo.annotations.push({ type: 'live guard', description: `Blocked ${blocked.length} request(s) ${what}` });
        await testInfo.attach('live-guard-blocked.txt', { body: blocked.join('\n'), contentType: 'text/plain' });
        if (TARGET === 'local') expect(blocked, 'A local run never reaches the real Firebase project or the live worker').toEqual([]);
      }
    },
    { auto: true },
  ],

  logs: [
    async ({ page }, use, testInfo) => {
      const logs: Logs = { errors: [], crashes: [] };
      page.on('console', (m) => {
        if (m.type() === 'error') logs.errors.push(m.text().slice(0, 400));
      });
      page.on('pageerror', (e) => logs.crashes.push(String(e.message).slice(0, 400)));
      await use(logs);
      if (logs.errors.length || logs.crashes.length) {
        const body = [...logs.crashes.map((c) => `PAGE ERROR  ${c}`), ...logs.errors.map((e) => `console.error  ${e}`)].join('\n');
        await testInfo.attach('browser-console.txt', { body, contentType: 'text/plain' });
      }
    },
    { auto: true },
  ],

  site: async ({ page }, use) => {
    await use({
      async go(path: string) {
        const url = TARGET === 'local' ? `${path}${path.includes('?') ? '&' : '?'}emulators=1` : path;
        await page.goto(url, { waitUntil: 'load' });
        await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
        // A prerendered page only works once Angular has taken it over, removing each component's `ngh` marker as
        // it goes. Text typed before that is wiped (seen in STK-03 on a busy machine), so wait for the markers to go.
        await page.waitForFunction(() => !document.querySelector('[ngh]'), undefined, { timeout: 10_000 }).catch(() => {});
      },
      text: () => page.locator('body').innerText(),
    });
  },

  ai: async ({ page }, use, testInfo) => {
    let n = 0;
    await use(async (question: string, options: AiOptions = {}) => {
      n += 1;
      const shot = options.locator
        ? await options.locator.screenshot({ type: 'jpeg', quality: 80 })
        : await page.screenshot({ type: 'jpeg', quality: 80, fullPage: !!options.fullPage });
      const verdict = await aiCheck(shot, question, 'image/jpeg');
      await testInfo.attach(`ai-check-${n}-screenshot.jpg`, { body: shot, contentType: 'image/jpeg' });
      await testInfo.attach(`ai-check-${n}.json`, { body: JSON.stringify(verdict, null, 2), contentType: 'application/json' });
      const cost = verdict.costUsd !== undefined ? ` · $${verdict.costUsd.toFixed(4)}` : '';
      testInfo.annotations.push({ type: 'ai check', description: `${verdict.verdict.toUpperCase()} · ${question} → ${verdict.reason}${cost}` });
      return verdict;
    });
  },
});

/**
 * Sets up a browser context the way every test needs it: on the live site, requests that would
 * store data are blocked (and listed in `blocked`); on a local run, every request to the real Firebase
 * project or the live worker is blocked; the cookie notice is already answered (declined),
 * so it does not cover the page. Also used for the context Stagehand's browser runs in.
 */
export async function prepareContext(context: BrowserContext, blocked: string[]) {
  const block = (route: Route) => {
    blocked.push(`${route.request().method()} ${route.request().url().split('?')[0]}`);
    return route.abort('blockedbyclient');
  };
  if (TARGET === 'live') for (const pattern of LIVE_WRITES) await context.route(pattern, block);
  else {
    await context.route(REAL_SERVICES, block);
    // The site build talks to the emulators on their standard ports (8080 / 9099). When this run's
    // emulators are elsewhere (`--config firebase.alt-ports.json`, because another project's emulators
    // hold the standard ports), send those requests to this run's ports, as scripts/e2e-site-check.mjs
    // does. Without this the page would write into the other project's emulators.
    const fs = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
    const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
    for (const [std, host] of [['8080', fs], ['9099', auth]] as const) {
      const port = host.split(':')[1];
      if (port && port !== std) {
        await context.route(new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${std}/`), (r) =>
          r.continue({ url: r.request().url().replace(new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${std}/`), `http://127.0.0.1:${port}/`) }));
      }
    }
  }
  await context.addInitScript(() => {
    try {
      // A test that needs a first visit (GEN-07) sets the dl_first_visit cookie first; every other test starts
      // with the cookie notice already answered, so it does not cover the page.
      if (!document.cookie.includes('dl_first_visit=1') && !localStorage.getItem('cookieConsent')) localStorage.setItem('cookieConsent', 'rejected');
    } catch {}
  });
}

/**
 * Counts a Claude screenshot check towards the result: "pass" passes, "fail", "unsure" or an
 * API error fails it (softly, so the rest of the test still runs), "skipped" (no API key) is noted only.
 */
export function expectAi(verdict: AiVerdict, what: string) {
  if (verdict.verdict === 'skipped') return;
  expect.soft(verdict.verdict, `Claude screenshot check: ${what} (${verdict.reason})`).toBe('pass');
}

/** Visible-text helper for a part of the page. */
export async function textOf(page: Page, selector: string): Promise<string> {
  return (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim();
}
