/**
 * Runs Stagehand (plain-English browser steps, Claude as the model) inside a Playwright test while
 * keeping the same evidence as every other test: video, trace, and a log of what Stagehand decided.
 *
 * How: Stagehand starts a local Chrome; Playwright connects to that Chrome over CDP and opens its own
 * context with video on (Playwright Test adds the trace); Stagehand acts on that Playwright page ({ page } option).
 * Stagehand only drives Chrome/Chromium, so these tests carry @stagehand and skip WebKit.
 *
 * Actions Stagehand resolves are cached in tests/e2e/stagehand-cache, so later runs replay them
 * without model calls (and fall back to the model if the page changed).
 */
import { chromium, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { prepareContext } from './fixtures';

export const STAGEHAND_MODEL = `anthropic/${process.env.DL_STAGEHAND_MODEL || process.env.DL_AI_MODEL || 'claude-opus-5-5'}`;

export interface StagehandRun {
  stagehand: any;
  page: Page;
  context: BrowserContext;
  /** Every act/extract call with what Stagehand resolved it to and whether it came from the cache. */
  record(kind: string, instruction: string, outcome: unknown): void;
  close(): Promise<void>;
}

export async function startStagehand(testInfo: TestInfo, baseURL: string, blocked: string[]): Promise<StagehandRun> {
  const { Stagehand } = await import('@browserbasehq/stagehand');
  const log: string[] = [];
  const steps: { at: string; kind: string; instruction: string; outcome: unknown }[] = [];
  const viewport = { width: 1366, height: 860 };
  const stagehand = new Stagehand({
    env: 'LOCAL',
    model: { modelName: STAGEHAND_MODEL, apiKey: process.env.ANTHROPIC_API_KEY ?? 'no-key-set' } as any,
    localBrowserLaunchOptions: { headless: true, viewport },
    cacheDir: 'tests/e2e/stagehand-cache',
    verbose: 1,
    disablePino: true,
    logger: (line: any) => log.push(`${new Date().toISOString()} [${line.category ?? 'log'}] ${line.message}`),
  });
  await stagehand.init();

  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  try {
    browser = await chromium.connectOverCDP(stagehand.connectURL());
    context = await browser.newContext({
      viewport,
      baseURL,
      locale: 'en-GB',
      timezoneId: 'Europe/London',
      serviceWorkers: 'block',
      recordVideo: { dir: testInfo.outputPath('stagehand-video'), size: { width: 1024, height: 645 } },
    });
    await prepareContext(context, blocked); // Playwright Test traces this context itself (trace: 'on')
  } catch (e) {
    await stagehand.close().catch(() => {});
    throw e;
  }
  const page = await context.newPage();
  const ctx = context;
  const br = browser;

  return {
    stagehand,
    page,
    context: ctx,
    record(kind, instruction, outcome) {
      steps.push({ at: new Date().toISOString(), kind, instruction, outcome });
    },
    async close() {
      await ctx.close().catch(() => {}); // finishes the video file and the trace
      const videoPath = await page.video()?.path().catch(() => undefined);
      if (videoPath) await testInfo.attach('video', { path: videoPath, contentType: 'video/webm' });
      const metrics = await Promise.resolve(stagehand.metrics).catch(() => undefined);
      const record = { model: STAGEHAND_MODEL, steps, metrics };
      const recordPath = testInfo.outputPath('stagehand-steps.json');
      writeFileSync(recordPath, JSON.stringify(record, null, 2));
      await testInfo.attach('stagehand-steps.json', { path: recordPath, contentType: 'application/json' });
      await testInfo.attach('stagehand-log.txt', { body: log.join('\n') || '(no log lines)', contentType: 'text/plain' });
      await br.close().catch(() => {}); // disconnects Playwright from Stagehand's Chrome
      await stagehand.close().catch(() => {});
    },
  };
}
