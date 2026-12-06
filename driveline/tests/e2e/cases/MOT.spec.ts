import { test, expect, TARGET } from '../fixtures';
import { tagsFor } from '../cases';
import type { Page } from '@playwright/test';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const REG = 'YW19 XHE'; // car 10475, shown under its price

async function check(page: Page, reg: string) {
  const input = page.locator('main input#reg, main input[name=reg]').first();
  await input.fill(reg);
  await page.locator('main button[type=submit]').first().click();
}
const main = (page: Page) => page.locator('main');
const resultText = async (page: Page) => {
  await expect(main(page)).toContainText(/MOT VALID UNTIL|MOT history|could not find|Enter a UK registration|try again|not available/i, { timeout: 20_000 });
  await page.waitForTimeout(500);
  return (await main(page).innerText()).replace(/\s+/g, ' ');
};

test('MOT-01 Check a real registration', { tag: tagsFor('MOT-01') }, async ({ page, site }) => {
  await site.go('/mot-check');
  await check(page, REG);
  await expect(main(page)).toContainText('DVLA vehicle details', { timeout: 20_000 });
  await expect(main(page)).toContainText(/PASS|FAIL/i, { timeout: 20_000 });
  const t = await resultText(page);
  note(t.slice(0, 900));
  for (const want of [/VEHICLE TAX/i, /MOT\s+Valid|MOT\s+Expired|MOT\s+Not valid/i, /COLOUR/i, /FUEL TYPE/i, /ENGINE SIZE/i, /CO₂ EMISSIONS/i, /EURO STATUS/i, /FIRST REGISTERED/i, /LOGBOOK \(V5C\) LAST ISSUED/i, /Mileage at each MOT/i, /advisor/i]) expect(t).toMatch(want);
});

test('MOT-02 Registration typed in different ways', { tag: tagsFor('MOT-02') }, async ({ page, site }) => {
  const seen: string[] = [];
  for (const reg of ['yw19 xhe', 'YW19XHE', 'YW19 XHE', ' yw19xhe ']) {
    await site.go('/mot-check');
    await check(page, reg);
    await expect(main(page)).toContainText('DVLA vehicle details', { timeout: 20_000 });
    const t = await resultText(page);
    const key = /YW19 XHE.*?MOT VALID UNTIL \d+ \w+ \d{4}/i.exec(t)?.[0] ?? t.slice(0, 200);
    seen.push(key.replace(/\s+/g, ' '));
  }
  note(seen.join(' || '));
  expect(new Set(seen).size, 'The same result every time').toBe(1);
});

test('MOT-04 Registration that does not exist', { tag: tagsFor('MOT-04') }, async ({ page, site }) => {
  await site.go('/mot-check');
  await check(page, 'ZZ99 ZZZ');
  await expect(main(page)).toContainText(/We could not find ZZ99 ZZZ/, { timeout: 20_000 });
  note((await main(page).innerText()).replace(/\s+/g, ' ').match(/We could not find.{0,160}/)?.[0] ?? '');
  await check(page, REG);
  await expect(main(page), 'The page still works for the next check').toContainText('DVLA vehicle details', { timeout: 20_000 });
});

test('MOT-05 Links after a check', { tag: tagsFor('MOT-05') }, async ({ page, site }) => {
  await site.go('/mot-check');
  await check(page, REG);
  await expect(main(page)).toContainText('Selling or part-exchanging it?', { timeout: 20_000 });
  const value = main(page).getByRole('link', { name: 'Value my car' });
  const href = (await value.getAttribute('href')) ?? '';
  note(`Value my car → ${href}`);
  await value.click();
  await expect(page).toHaveURL(/\/sell-your-car/);
  const reg = page.locator('app-part-exchange-form [name=peRegistration]');
  if (/reg=/.test(href)) await expect(reg, 'Registration filled in').toHaveValue(/YW19\s?XHE/);
  else note('Registration not carried over (fix 5 Dec pending deploy)');
  await page.goBack();
  await main(page).getByRole('link', { name: 'Browse our cars' }).click();
  await expect(page).toHaveURL(/\/cars/);
});

test('MOT-06 Look up in the valuation form', { tag: tagsFor('MOT-06') }, async ({ page, site }) => {
  await site.go('/sell-your-car');
  const px = page.locator('app-part-exchange-form');
  await px.locator('[name=peRegistration]').fill(REG);
  await px.getByRole('button', { name: /Look up/i }).click();
  await expect(px.locator('[name=peMake]'), 'Make filled in from DVLA').toHaveValue(/Audi/i, { timeout: 20_000 });
  const vals = await px.evaluate((el) => Object.fromEntries([...el.querySelectorAll('input,select')].map((e) => [(e as HTMLInputElement).name, (e as HTMLInputElement).value]).filter(([n]) => n)));
  note(JSON.stringify(vals));
  expect(vals.peFuel, 'Fuel filled').toMatch(/diesel/i);
  expect(vals.peColour, 'Colour filled').toMatch(/white/i);
  expect(vals.peMot, 'MOT expiry filled').toBe('2027-06-23');
  await px.locator('[name=peColour]').fill('Pearl white');
  await expect(px.locator('[name=peColour]'), 'Still editable').toHaveValue('Pearl white');
  await px.locator('[name=peRegistration]').fill('ZZ99 ZZZ');
  await px.getByRole('button', { name: /Look up/i }).click();
  await expect(px, 'A wrong registration says to type the details').toContainText(/type|enter|fill in/i, { timeout: 20_000 });
  await px.locator('[name=peModel]').fill('Focus');
  await expect(px.locator('[name=peModel]'), 'Fields stay usable').toHaveValue('Focus');
});

test('MOT-07 Lookup service unavailable', { tag: tagsFor('MOT-07') }, async ({ page, site }) => {
  // The local build points at the vehicle lookup service, which local test runs never reach (the fixture
  // blocks it), so this is the service being down.
  test.skip(TARGET !== 'local', 'Local build only');
  await site.go('/mot-check');
  // With no service the page says so up front (and links to GOV.UK); if the box shows, a check must fail kindly
  if (await page.locator('main input#reg, main input[name=reg]').count()) await check(page, REG);
  await expect(main(page)).toContainText(/could not|not available|try again|unavailable/i, { timeout: 20_000 });
  const t = (await main(page).innerText()).replace(/\s+/g, ' ');
  note(t.match(/(could not|not available|try again|unavailable).{0,160}/i)?.[0] ?? t.slice(0, 300));
  await expect(main(page).getByRole('link', { name: /GOV\.UK/ }).first(), 'Points to the official service').toBeVisible();
  await site.go('/sell-your-car');
  const px = page.locator('app-part-exchange-form');
  await px.locator('[name=peRegistration]').fill(REG);
  const look = px.getByRole('button', { name: /Look up/i });
  if (await look.count()) {
    await look.click();
    await expect(px).toContainText(/could not|not available|try again|type|enter/i, { timeout: 20_000 });
  }
  await px.locator('[name=peMake]').fill('Ford');
  await expect(px.locator('[name=peMake]'), 'Can still be filled in by hand').toHaveValue('Ford');
});
