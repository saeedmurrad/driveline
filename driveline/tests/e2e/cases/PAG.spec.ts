import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { REVIEWS } from '../stock';
import type { Page } from '@playwright/test';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const main = (page: Page) => page.locator('main');
const WA = /wa\.me\/447423374244/;
const TEL = /^tel:\+441733563559$/;

/** Every internal link on the page opens (status below 400). */
async function linksOpen(page: Page, scope = 'main') {
  const hrefs = await page.locator(`${scope} a[href^="/"]`).evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!.split('#')[0]))]);
  const bad: string[] = [];
  for (const h of hrefs) {
    const r = await page.request.get(h);
    if (r.status() >= 400) bad.push(`${h} ${r.status()}`);
  }
  note(`${hrefs.length} internal links checked${bad.length ? `; broken: ${bad.join(', ')}` : ''}`);
  expect(bad, 'Every link opens').toEqual([]);
}

test('PAG-01 Finance page', { tag: tagsFor('PAG-01') }, async ({ page, site }) => {
  await site.go('/finance');
  await expect(page.getByRole('heading', { name: 'Finance Options Explained' })).toBeVisible();
  const calc = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'Payment calculator' }) }).last();
  const read = async () => /£([\d,]+)/.exec((await calc.innerText()).replace(/\s+/g, ' ').match(/£[\d,]+\s*(\/\s*mo|per month|a month)/i)?.[0] ?? '')?.[1];
  const before = await read();
  await page.locator('#finance-calc-price').fill('20000');
  await page.locator('#finance-calc-price').dispatchEvent('input');
  await expect.poll(read, { message: 'Monthly figure updates with the price' }).not.toBe(before);
  const t = (await calc.innerText()).replace(/\s+/g, ' ');
  note(`Before ${before}; after £20,000: ${t.slice(0, 300)}`);
  expect(t).toMatch(/APR/i);
  expect((await main(page).innerText()).replace(/\s+/g, ' ')).toMatch(/subject to status/i);
  await expect(page.getByRole('heading', { name: 'Enquire About Finance' }), 'The enquiry form is on the page').toBeVisible();
});

test('PAG-02 Warranty page', { tag: tagsFor('PAG-02') }, async ({ page, site }) => {
  await site.go('/warranty');
  await expect(page.locator('h1').first()).toBeVisible();
  const t = (await main(page).innerText()).replace(/\s+/g, ' ');
  note(t.slice(0, 400));
  expect(t.length, 'Readable text').toBeGreaterThan(400);
  await linksOpen(page);
});

test('PAG-03 Sell your car page', { tag: tagsFor('PAG-03') }, async ({ page, site }) => {
  await site.go('/sell-your-car');
  await expect(page.locator('app-part-exchange-form'), 'The valuation form loads').toBeVisible();
  const box = main(page).locator('div').filter({ has: page.getByRole('heading', { name: 'Need a Quick Quote?' }) }).last();
  await expect(box.locator('a[href^="tel:"]').first()).toHaveAttribute('href', TEL);
  const wa = box.locator('a[href*="wa.me"]');
  const n = await wa.count();
  note(n ? `WhatsApp: ${await wa.first().getAttribute('href')}` : 'No WhatsApp button yet (added 6 Dec, pending deploy)');
  if (n) await expect(wa.first()).toHaveAttribute('href', WA);
});

test('PAG-04 Part exchange page', { tag: tagsFor('PAG-04') }, async ({ page, site }) => {
  await site.go('/part-exchange');
  const t = (await main(page).innerText()).replace(/\s+/g, ' ');
  expect(t, 'Explains how part exchange works').toMatch(/part exchange/i);
  await expect(main(page).getByRole('link', { name: 'Value my car' })).toHaveAttribute('href', '/sell-your-car');
  await expect(main(page).locator('a[href*="wa.me"]').first()).toHaveAttribute('href', WA);
  await main(page).getByRole('link', { name: 'Value my car' }).click();
  await expect(page.locator('app-part-exchange-form')).toBeVisible();
});

test('PAG-05 Delivery page', { tag: tagsFor('PAG-05') }, async ({ page, site }) => {
  await site.go('/delivery');
  const t = (await main(page).innerText()).replace(/\s+/g, ' ');
  note(t.slice(0, 300));
  expect(t, 'Video viewings').toMatch(/video/i);
  expect(t, 'WhatsApp or FaceTime').toMatch(/WhatsApp|FaceTime/);
  expect(t, 'No online payment').toMatch(/no (online )?payment|not take payment|without paying/i);
  expect(t, 'UK delivery').toMatch(/deliver/i);
  await expect(main(page).locator('a[href*="wa.me"]').first()).toHaveAttribute('href', WA);
  await expect(main(page).locator('a[href^="tel:"]').first()).toHaveAttribute('href', TEL);
  await linksOpen(page);
});

test('PAG-06 FAQ page', { tag: tagsFor('PAG-06') }, async ({ page, site }) => {
  await site.go('/faq');
  const items = main(page).locator('details');
  const n = await items.count();
  expect(n).toBeGreaterThan(5);
  for (let i = 0; i < n; i++) {
    const d = items.nth(i);
    await d.locator('summary').click();
    await expect(d, `Question ${i + 1} opens`).toHaveAttribute('open', '');
    const answer = (await d.innerText()).replace(/\s+/g, ' ');
    expect(answer.length, `Answer ${i + 1} reads`).toBeGreaterThan(40);
    await d.locator('summary').click();
    await expect(d, `Question ${i + 1} closes`).not.toHaveAttribute('open', '');
  }
  note(`${n} questions opened and closed`);
});

test('PAG-07 Reviews page', { tag: tagsFor('PAG-07') }, async ({ page, site }) => {
  await site.go('/reviews');
  const t = (await main(page).innerText()).replace(/\s+/g, ' ');
  const avg = (REVIEWS.reduce((s, r) => s + r.rating, 0) / REVIEWS.length).toFixed(1);
  expect(t, `Average ${avg}`).toContain(avg);
  expect(t.toLowerCase(), `${REVIEWS.length} reviews`).toContain(`${REVIEWS.length} reviews`);
  for (const r of REVIEWS) expect(t.toLowerCase(), `Review by ${r.author}`).toContain(r.author.toLowerCase());
  note(`${REVIEWS.length} reviews, average ${avg}`);
});

test('PAG-08 Contact page', { tag: tagsFor('PAG-08') }, async ({ page, site }) => {
  await site.go('/contact');
  await expect(main(page).locator('iframe[src*="google.com/maps"]'), 'Map of the forecourt').toHaveAttribute('src', /Fengate.*Peterborough/);
  await expect(main(page).locator('a[href^="tel:+441733563559"]').first()).toBeVisible();
  await expect(main(page).locator('a[href*="wa.me/447423374244"]').first()).toBeVisible();
  await expect(main(page).locator('a[href^="mailto:sales@drivelinecarsales.co.uk"]').first()).toBeVisible();
  const hours = async (scope: string) => (await page.locator(scope).innerText()).replace(/\s+/g, ' ').match(/Monday.*?Sunday\s*[\d:–-]+\s*[–-]\s*[\d:]+/)?.[0] ?? '';
  const mainHours = await hours('main');
  const footHours = await hours('footer');
  note(`Contact: ${mainHours} | Footer: ${footHours}`);
  expect(mainHours).toBeTruthy();
  if (footHours) expect(footHours.replace(/\s/g, '')).toBe(mainHours.replace(/\s/g, ''));
});

test('PAG-09 Legal pages', { tag: tagsFor('PAG-09') }, async ({ page, site }) => {
  for (const p of ['/legal/privacy-policy', '/legal/cookie-policy', '/legal/disclaimer', '/legal/sitemap']) {
    await site.go(p);
    const t = (await main(page).innerText()).replace(/\s+/g, ' ');
    expect(t, `${p} names DriveLine`).toMatch(/DriveLine/);
    expect(t, `${p} has no old name`).not.toMatch(/Fengate Car Sales/i);
  }
  await linksOpen(page);
});
