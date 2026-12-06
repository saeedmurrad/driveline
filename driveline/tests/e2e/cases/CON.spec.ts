import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { STOCK } from '../stock';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const DEALER = 'https://www.fengatecarsales.co.uk'; // where the dealer's own adverts live (scripts/fetch-fengate-stock.mjs)

test('CON-03 No real number plates in marketing photos', { tag: tagsFor('CON-03') }, async ({ page, site }) => {
  // The plates themselves were checked by eye on 6 Dec (every hero and showroom photo); here: each photo the home
  // page shows is one of those checked files, in light and dark mode.
  const checked = /\/(hero|road|brand)\//;
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await site.go('/');
    const srcs = await page.locator('.pf-hero img, .pf-hero source, [class*=showroom] img').evaluateAll((els) =>
      [...new Set(els.map((e) => (e as HTMLImageElement).currentSrc || e.getAttribute('src') || e.getAttribute('srcset') || '').filter(Boolean))],
    );
    note(`${scheme}: ${srcs.join(', ')}`);
    expect(srcs.length).toBeGreaterThan(0);
    for (const s of srcs) expect(s, 'A checked marketing photo').toMatch(checked);
  }
});

test('CON-04 Was-prices are genuine', { tag: tagsFor('CON-04') }, async () => {
  const history = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'scripts/stock-history.json'), 'utf8')) as Record<string, { prices: { price: number; since: string }[] }>;
  const bad: string[] = [];
  const good: string[] = [];
  for (const v of STOCK.filter((c) => c.previousPrice)) {
    const ps = history[v.id]?.prices ?? [];
    let days = -1;
    for (let i = 0; i < ps.length - 1; i++) {
      if (ps[i].price === v.previousPrice && ps[i + 1].price === v.price) days = Math.floor((Date.parse(ps[i + 1].since) - Date.parse(ps[i].since)) / 86_400_000);
    }
    (days >= 28 ? good : bad).push(`${v.id} was £${v.previousPrice} for ${days < 0 ? 'no recorded' : days} days`);
  }
  note(`Genuine: ${good.join('; ')}${bad.length ? ` | NOT: ${bad.join('; ')}` : ''}`);
  expect(bad).toEqual([]);
});

test('CON-05 Social media icons', { tag: tagsFor('CON-05') }, async ({ page, site }) => {
  const found: string[] = [];
  for (const p of ['/', '/contact']) {
    await site.go(p);
    const links = await page.locator('header a, footer a, main a').evaluateAll((as) =>
      as.map((a) => a.getAttribute('href') ?? '').filter((h) => /facebook|instagram|twitter|x\.com|tiktok|youtube/i.test(h) || h === '#'),
    );
    found.push(...links.map((h) => `${p}: ${h}`));
  }
  note(found.length ? found.join(', ') : 'No social icons shown');
  for (const f of found) expect(f, 'No placeholder social link').not.toMatch(/: #$|facebook\.com\/?$|instagram\.com\/?$|x\.com\/?$|twitter\.com\/?$/);
});

test('CON-06 Spelling and UK English', { tag: tagsFor('CON-06') }, async ({ page, site }) => {
  const US = /\b(color|colors|favorite|favorites|center|centers|customize|organize|organization|realize|recognize|analyze|inquiry|inquiries|behavior|neighbor|catalog|tire|tires|license plate|aluminum|gray|traveler|labeled|canceled|fulfill|meter|liter|liters)\b/gi;
  const found: string[] = [];
  for (const p of ['/', '/cars', '/vehicle/10475', '/finance', '/warranty', '/sell-your-car', '/part-exchange', '/delivery', '/mot-check', '/faq', '/reviews', '/contact']) {
    await site.go(p);
    // Stock descriptions and reviews are the dealer's and customers' own words: leave them out
    const text = await page.locator('main').evaluate((m) => {
      const c = m.cloneNode(true) as HTMLElement;
      c.querySelectorAll('[class*=description], [class*=review], blockquote, app-vehicle-card, .vehicle-information p').forEach((e) => e.remove());
      return c.innerText;
    });
    for (const m of text.matchAll(US)) found.push(`${p}: “${text.slice(Math.max(0, m.index! - 30), m.index! + 30).replace(/\s+/g, ' ')}”`);
  }
  note(found.length ? found.join(' | ') : 'No US spellings found');
  expect(found).toEqual([]);
});

test('CON-07 Prices and details match the dealer\'s adverts', { tag: tagsFor('CON-07') }, async ({ request }) => {
  const ua = { 'User-Agent': 'Mozilla/5.0 (compatible; DriveLineStockCheck/1.0)', Accept: 'application/json' };
  const sample = [...STOCK].sort((a, b) => b.price - a.price).filter((_, i) => i % 13 === 0).slice(0, 5);
  const rows: string[] = [];
  const bad: string[] = [];
  for (const v of sample) {
    const r = await request.get(`${DEALER}/v1/vehicles/stock/${v.id}`, { headers: ua });
    if (!r.ok()) { bad.push(`${v.id} not on the dealer's site (${r.status()}): sold? the next stock sync removes it`); continue; }
    const api = (await r.json()) as Record<string, unknown>;
    const price = Math.round(Number(api.price));
    const miles = Math.round(Number(api.mileage));
    const year = Number(String(api.year ?? api.registration_year ?? api.manufacture_year ?? '').slice(0, 4)) || undefined;
    rows.push(`${v.id} ${v.make} ${v.model}: £${v.price}/${price}, ${v.mileage}/${miles} mi, ${v.year}/${year ?? '?'}`);
    if (price !== v.price) bad.push(`${v.id} price £${v.price} here, £${price} on the advert`);
    if (miles !== v.mileage) bad.push(`${v.id} mileage ${v.mileage} here, ${miles} on the advert`);
    if (year && year !== v.year) bad.push(`${v.id} year ${v.year} here, ${year} on the advert`);
  }
  note(`Site/advert: ${rows.join(' | ')}${bad.length ? ` || Differences: ${bad.join('; ')}` : ''}`);
  expect(bad).toEqual([]);
});
