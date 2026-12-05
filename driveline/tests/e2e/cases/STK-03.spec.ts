import { z } from 'zod';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { startStagehand } from '../stagehand';

/**
 * On /cars the search box is the "Model" field of the search panel (placeholder "Any Model"). It filters on
 * make, model, trim, colour and description. The "Search by make, model or keyword" box is the home page's.
 * The field has no label a screen reader can read, so it is found by its placeholder.
 */
const modelBox = (page: Page) => page.locator('app-search-widget').getByPlaceholder('Any Model');
const BOX_XPATH = '//app-search-widget//input[@placeholder="Any Model"]';

async function totalShown(page: Page): Promise<number> {
  const m = /Showing \d+ of (\d+)/.exec(await page.locator('body').innerText());
  return m ? Number(m[1]) : NaN;
}

async function search(page: Page, word: string) {
  await modelBox(page).fill(word);
  await page.getByRole('button', { name: 'Search Vehicles' }).click();
  if (word) await expect(page, `The address carries the search for ${word}`).toHaveURL(new RegExp(`[?&]model=${word}\\b`, 'i'));
  else await expect(page, 'The address has no search word').not.toHaveURL(/[?&]model=/);
  await page.waitForTimeout(500); // the list re-renders
}

test('STK-03 Keyword search', { tag: tagsFor('STK-03') }, async ({ page, site }) => {
  let all = 0;
  await test.step('Open /cars', async () => {
    await site.go('/cars');
    await expect(page.locator('app-vehicle-card').first(), 'Cars are listed').toBeVisible();
    all = await totalShown(page);
    expect(all, 'The page says how many cars there are').toBeGreaterThan(0);
  });

  await test.step('1. Type Qashqai in the search box', async () => {
    test.info().annotations.push({ type: 'note', description: 'On /cars the search box is the Model field (placeholder “Any Model”); it has no label for screen readers' });
    await search(page, 'Qashqai');
    const titles = await page.locator('app-vehicle-card h3').allInnerTexts();
    test.info().annotations.push({ type: 'measured', description: `Qashqai → ${titles.length} shown: ${titles.join(' | ')}` });
    expect(titles.length, 'At least one Qashqai shows').toBeGreaterThan(0);
    expect(titles.filter((t) => !/qashqai/i.test(t)), 'Only Nissan Qashqais show').toEqual([]);
  });

  await test.step('2. Clear it and type Audi', async () => {
    await search(page, 'Audi');
    const titles = await page.locator('app-vehicle-card h3').allInnerTexts();
    test.info().annotations.push({ type: 'measured', description: `Audi → ${titles.length} shown on the first page, ${await totalShown(page)} in all` });
    expect(titles.length, 'At least one Audi shows').toBeGreaterThan(0);
    expect(titles.filter((t) => !/audi/i.test(t)), 'Only Audis show').toEqual([]);
  });

  await test.step('Clearing the box brings everything back', async () => {
    await search(page, '');
    expect(await totalShown(page), `All ${all} cars show again`).toBe(all);
  });
});

/**
 * The same case driven by Stagehand: plain-English steps, Claude decides what to click and reads
 * the results back. Chrome only. Code checks run beside Stagehand's answers, so the two are compared.
 */
test(
  'STK-03 Keyword search · Stagehand',
  { tag: [...tagsFor('STK-03').filter((t) => t !== '@phone'), '@stagehand'] },
  async ({ baseURL, liveGuard }) => {
    const run = await startStagehand(test.info(), baseURL!, liveGuard);
    const page = run.page;
    const codeTitles = () => page.locator('app-vehicle-card h3').allInnerTexts();
    try {
      await page.goto('/cars', { waitUntil: 'load' });
      await expect(page.locator('app-vehicle-card').first(), 'Cars are listed').toBeVisible();

      if (!process.env.ANTHROPIC_API_KEY) {
        // Without a key: prove Stagehand can drive this recorded page with one fixed action (no model call).
        const result = await run.stagehand.act(
          { selector: `xpath=${BOX_XPATH}`, description: 'the Model search box', method: 'fill', arguments: ['Qashqai'] },
          { page },
        );
        run.record('act (fixed action, wiring check)', 'fill the Model search box with Qashqai', result);
        await expect(modelBox(page), 'Stagehand typed into the recorded page').toHaveValue('Qashqai');
        test.skip(true, 'The plain-English Stagehand steps need the Claude API key (ANTHROPIC_API_KEY in .env.test.local)');
      }

      for (const [step, word, pattern] of [
        ['1. Type Qashqai in the search box', 'Qashqai', /qashqai/i],
        ['2. Clear it and type Audi', 'Audi', /audi/i],
      ] as const) {
        await test.step(`${step} (Stagehand)`, async () => {
          for (const instruction of [`replace the text in the Model search box with "${word}"`, 'click the Search Vehicles button']) {
            const result = await run.stagehand.act(instruction, { page });
            run.record('act', instruction, result);
            expect(result.success, `Stagehand: ${instruction} (${result.message})`).toBe(true);
          }
          await page.waitForTimeout(600);
          const read = await run.stagehand.extract(
            'the title of every vehicle card in the results list',
            z.object({ titles: z.array(z.string()) }),
            { page },
          );
          run.record('extract', 'the title of every vehicle card in the results list', read);
          const code = await codeTitles();
          test.info().annotations.push({ type: 'measured', description: `${word}: Stagehand read ${read.titles.length}, the page has ${code.length}` });
          expect(read.titles.length, `Stagehand sees at least one ${word}`).toBeGreaterThan(0);
          expect(read.titles.filter((t: string) => !pattern.test(t)), `Stagehand sees only ${word}s`).toEqual([]);
          expect(code.filter((t) => !pattern.test(t)), `The page shows only ${word}s (code check)`).toEqual([]);
        });
      }
    } finally {
      await run.close();
    }
  },
);
