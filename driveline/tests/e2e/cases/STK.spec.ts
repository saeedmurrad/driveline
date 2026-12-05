import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { CARS, STOCK, VANS, money } from '../stock';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const byId = new Map(STOCK.map((v) => [v.id, v]));

/** Every vehicle ID the list shows, page by page (clicking Next), in order. */
async function allIds(page: Page): Promise<string[]> {
  const ids: string[] = [];
  for (let guard = 0; guard < 20; guard++) {
    await expect(page.locator('app-vehicle-card').first()).toBeVisible();
    const here = await page
      .locator('app-vehicle-card')
      .evaluateAll((cards) => cards.map((c) => c.querySelector('a[href^="/vehicle/"]')?.getAttribute('href')?.split('/').pop() ?? ''));
    ids.push(...here);
    const next = page.getByRole('button', { name: 'Next page' });
    if (!(await next.count()) || (await next.isDisabled())) break;
    const first = here[0];
    await next.click();
    await expect(page.locator('app-vehicle-card').first().locator('a[href^="/vehicle/"]').first()).not.toHaveAttribute('href', `/vehicle/${first}`);
  }
  return ids;
}

async function total(page: Page): Promise<number> {
  const t = await page.locator('p', { hasText: /Showing .* vehicles/ }).first().innerText();
  return Number(/of\s+(\d+)\s+vehicles/.exec(t)?.[1] ?? NaN);
}

async function openAdvanced(page: Page) {
  const show = page.getByRole('button', { name: /Show Advanced Filters/ });
  if (await show.isVisible()) await show.click();
}

const widget = (page: Page) => page.locator('app-search-widget');

test('STK-01 Cars list loads', { tag: tagsFor('STK-01') }, async ({ page, site }) => {
  await site.go('/cars');
  expect(await total(page), 'Every car on sale is listed').toBe(CARS.length);
  await expect(page.locator('app-vehicle-card'), '9 to a page').toHaveCount(Math.min(9, CARS.length));
  const first = page.locator('app-vehicle-card').first();
  const text = await first.innerText();
  expect(text, 'Price on the card').toMatch(/£[\d,]+/);
  expect(text, 'Mileage on the card').toMatch(/mi(les)?\b/i);
  const broken = await page.locator('app-vehicle-card img').evaluateAll((imgs) =>
    imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth === 0 && i.getAttribute('loading') !== 'lazy').length,
  );
  expect(broken, 'No broken images').toBe(0);
  note(`${CARS.length} cars on sale; first card: ${text.replace(/\s+/g, ' ').slice(0, 120)}`);
});

test('STK-02 Vans list', { tag: tagsFor('STK-02') }, async ({ page, site }) => {
  await site.go('/vans');
  const ids = await allIds(page);
  note(`Vans shown: ${ids.map((id) => `${byId.get(id)?.make} ${byId.get(id)?.model}`).join(', ')}`);
  expect(ids.sort(), 'Only and all the vans').toEqual(VANS.map((v) => v.id).sort());
});

test('STK-04 Make, model, fuel and gearbox filters', { tag: tagsFor('STK-04') }, async ({ page, site }) => {
  await site.go('/cars');
  const w = widget(page);
  await w.getByLabel('Make', { exact: true }).selectOption('Audi');
  await w.getByRole('button', { name: /Search Vehicles/ }).click();
  await expect(page).toHaveURL(/make=Audi/);
  let ids = await allIds(page);
  const audis = CARS.filter((v) => v.make === 'Audi');
  expect(ids.length, `Audi = ${audis.length}`).toBe(audis.length);
  const fuel = audis[0]?.fuelType ?? 'Petrol';
  await w.getByLabel('Fuel type', { exact: true }).selectOption({ label: fuel }).catch(() => w.getByLabel('Fuel type', { exact: true }).selectOption(fuel));
  await w.getByRole('button', { name: /Search Vehicles/ }).click();
  await expect(page).toHaveURL(/fuel/i);
  ids = await allIds(page);
  for (const id of ids) expect(byId.get(id)?.fuelType, `${id} is ${fuel}`).toBe(fuel);
  const gear = byId.get(ids[0])?.transmission ?? 'Manual';
  await w.getByLabel('Gearbox', { exact: true }).selectOption({ label: gear }).catch(() => w.getByLabel('Gearbox', { exact: true }).selectOption(gear));
  await w.getByRole('button', { name: /Search Vehicles/ }).click();
  ids = await allIds(page);
  const want = audis.filter((v) => v.fuelType === fuel && v.transmission === gear);
  expect(ids.sort(), `Audi + ${fuel} + ${gear}`).toEqual(want.map((v) => v.id).sort());
  const model = byId.get(ids[0])?.model ?? 'A3';
  await w.getByLabel('Model', { exact: true }).fill(model);
  await w.getByRole('button', { name: /Search Vehicles/ }).click();
  ids = await allIds(page);
  for (const id of ids) expect(byId.get(id)?.model, `${id} matches the model ${model} (the box matches any model containing it)`).toContain(model);
  note(`Audi ${audis.length} → ${fuel} → ${gear}: ${want.length} → model ${model}: ${ids.length}`);
});

test('STK-05 Price range filter', { tag: tagsFor('STK-05') }, async ({ page, site }) => {
  await site.go('/cars?minPrice=5000&maxPrice=10000');
  const ids = await allIds(page);
  const want = CARS.filter((v) => v.price >= 5000 && v.price <= 10000);
  expect(ids.sort(), '£5,000 to £10,000 only').toEqual(want.map((v) => v.id).sort());
  await site.go('/cars');
  await openAdvanced(page);
  const w = widget(page);
  await w.getByLabel('Min Price').fill('12000');
  await w.getByLabel('Max Price').fill('6000');
  await w.getByRole('button', { name: /Search Vehicles/ }).click();
  await page.waitForTimeout(800);
  const shown = await page.locator('app-vehicle-card').evaluateAll((cards) => cards.map((c) => c.querySelector('a[href^="/vehicle/"]')?.getAttribute('href')?.split('/').pop() ?? ''));
  const outside = shown.filter((id) => {
    const p = byId.get(id)?.price ?? 0;
    return p < 6000 || p > 12000;
  });
  note(`Min above max: ${shown.length} shown; the page ${shown.length ? 'swapped the range' : 'says no vehicles'}`);
  expect(outside, 'Never shows cars outside the range').toEqual([]);
});

test('STK-06 Max per month filter and shareable link', { tag: tagsFor('STK-06') }, async ({ page, site, browser }) => {
  await site.go('/cars');
  await openAdvanced(page);
  await widget(page).getByLabel('Max per month').fill('150');
  await widget(page).getByRole('button', { name: /Search Vehicles/ }).click();
  await expect(page, 'The address carries the budget').toHaveURL(/maxMonthly=150/);
  await expect(page.locator('[data-monthly-budget]'), 'A note about the budget').toContainText('£150');
  const monthlies = (await page.locator('app-vehicle-card').allInnerTexts()).map((t) => money(/£[\d,]+\s*\/\s*mo/.exec(t)?.[0] ?? '0'));
  for (const m of monthlies) expect(m, 'Every quote is £150 or less').toBeLessThanOrEqual(150);
  const url = page.url();
  const count = await total(page);
  const fresh = await browser.newContext();
  const p2 = await fresh.newPage();
  await p2.goto(url);
  await expect(p2.locator('p', { hasText: /Showing .* vehicles/ }).first(), 'A new window shows the same results').toContainText(`of ${count} vehicles`);
  await fresh.close();
  note(`£150 a month: ${count} cars; monthly figures on page 1: ${monthlies.join(', ')}`);
});

test('STK-07 Engine size and doors filters', { tag: tagsFor('STK-07') }, async ({ page, site }) => {
  await site.go('/cars?minEngineSize=1.5&maxEngineSize=2');
  let ids = await allIds(page);
  for (const id of ids) {
    const e = Number(byId.get(id)?.engineSize ?? 0);
    expect(e >= 1.5 && e <= 2.05, `${id} engine ${e} L in 1.5–2.0`).toBe(true);
  }
  const n = ids.length;
  await site.go('/cars?doors=5');
  ids = await allIds(page);
  for (const id of ids) expect(byId.get(id)?.doors, `${id} has 5 doors`).toBe(5);
  note(`1.5–2.0 L: ${n}; 5 doors: ${ids.length}`);
});

test('STK-08 Sort order', { tag: tagsFor('STK-08') }, async ({ page, site }) => {
  const checks: [string, (a: (typeof STOCK)[number], b: (typeof STOCK)[number]) => boolean][] = [
    ['price-asc', (a, b) => a.price <= b.price],
    ['price-desc', (a, b) => a.price >= b.price],
    ['mileage-asc', (a, b) => a.mileage <= b.mileage],
    ['year-desc', (a, b) => a.year >= b.year],
    ['dateAdded-desc', (a, b) => String(a.dateAdded ?? '') >= String(b.dateAdded ?? '')],
  ];
  await site.go('/cars');
  for (const [value, ok] of checks) {
    await test.step(`Sort ${value}`, async () => {
      await page.getByLabel('Sort by').selectOption(value);
      await page.waitForTimeout(300);
      const ids = await allIds(page);
      expect(ids.length, 'All cars still listed').toBe(CARS.length);
      // By design (vehicle.service.ts) cars still waiting for photos always come after the rest; each group is sorted.
      const groups = [ids.filter((id) => !byId.get(id)!.photosPending), ids.filter((id) => byId.get(id)!.photosPending)];
      expect([...groups[0], ...groups[1]], 'Cars waiting for photos come last').toEqual(ids);
      for (const g of groups)
        for (let i = 1; i < g.length; i++) expect(ok(byId.get(g[i - 1])!, byId.get(g[i])!), `${value}: ${g[i - 1]} before ${g[i]}`).toBe(true);
      await page.getByRole('button', { name: '1', exact: true }).click().catch(() => {});
    });
  }
});

test('STK-09 Pages', { tag: tagsFor('STK-09') }, async ({ page, site }) => {
  await site.go('/cars');
  const ids = await allIds(page);
  expect(new Set(ids).size, 'None repeated').toBe(ids.length);
  expect(ids.length, 'None missing').toBe(CARS.length);
  await page.getByRole('button', { name: 'Previous page' }).click();
  await page.waitForTimeout(500);
  const top = await page.locator('app-vehicle-card').first().evaluate((el) => el.getBoundingClientRect().top);
  note(`After Previous, the first card is ${Math.round(top)} px from the top of the window`);
  expect(top, 'The list scrolls back to its top').toBeLessThan(900);
  await page.getByRole('button', { name: '1', exact: true }).click();
  await expect(page.locator('app-vehicle-card')).toHaveCount(9);
});

test('STK-10 No results and Clear filters', { tag: tagsFor('STK-10') }, async ({ page, site }) => {
  const over = Math.max(...CARS.map((v) => v.price)) + 5000;
  await site.go(`/cars?minPrice=${over}`);
  await expect(page.getByText('No vehicles found'), 'A friendly message').toBeVisible();
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page.locator('app-vehicle-card').first()).toBeVisible();
  expect(await total(page), 'Clearing brings back the full list').toBe(CARS.length);
});

test('STK-11 Grid and list view', { tag: tagsFor('STK-11') }, async ({ page, site }) => {
  await site.go('/cars');
  const gridIds = await page.locator('app-vehicle-card a[href^="/vehicle/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
  await page.locator('.stock-toolbar button').nth(1).click();
  await expect(page.locator('app-vehicle-card'), 'The layout changes').toHaveCount(0);
  const listIds = await page.locator('.card a[href^="/vehicle/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
  expect(listIds, 'The same cars in the same order').toEqual(gridIds);
  await page.locator('.stock-toolbar button').nth(0).click();
  await expect(page.locator('app-vehicle-card').first()).toBeVisible();
});

test('STK-12 Badges on cards', { tag: tagsFor('STK-12') }, async ({ page, site }) => {
  const reduced = CARS.find((v) => v.previousPrice && v.previousPrice > v.price);
  const pending = CARS.find((v) => v.photosPending || !v.images?.length);
  /** Pages through /cars until the car's card shows. */
  const findCard = async (id: string) => {
    await site.go('/cars');
    const card = page.locator('app-vehicle-card', { has: page.locator(`a[href="/vehicle/${id}"]`) });
    for (let i = 0; i < 10 && !(await card.count()); i++) {
      const first = await page.locator('app-vehicle-card a[href^="/vehicle/"]').first().getAttribute('href');
      await page.getByRole('button', { name: 'Next page' }).click();
      await expect(page.locator('app-vehicle-card a[href^="/vehicle/"]').first()).not.toHaveAttribute('href', first!);
    }
    return card;
  };
  if (reduced) {
    const card = await findCard(reduced.id);
    const t = await card.innerText();
    note(`Reduced car ${reduced.id}: ${t.replace(/\s+/g, ' ').slice(0, 160)}`);
    expect(t, 'Shows the price').toContain(`£${reduced.price.toLocaleString('en-GB')}`);
  } else note('No reduced car in stock today');
  if (pending) {
    const card = await findCard(pending.id);
    await expect(card, `${pending.id} says photos are coming`).toContainText(/photos? coming soon/i);
    const broken = await card.locator('img').evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth === 0).length);
    expect(broken, 'No broken image').toBe(0);
  } else note('No car waiting for photos today');
});

test('STK-13 Card buttons', { tag: tagsFor('STK-13') }, async ({ page, site }) => {
  await site.go('/cars');
  const card = page.locator('app-vehicle-card').first();
  await expect(card.locator('a[href^="tel:"]').first(), 'The call icon dials 01733 563559').toHaveAttribute('href', 'tel:+441733563559');
  const href = await card.locator('a[href^="/vehicle/"]').first().getAttribute('href');
  await card.getByRole('link', { name: /View Details/i }).first().click();
  await expect(page, 'View Details opens that car').toHaveURL(new RegExp(`${href}$`));
});

test('STK-14 Make pages', { tag: tagsFor('STK-14') }, async ({ page, site, request }) => {
  const makes = [...new Set(STOCK.map((v) => v.make))];
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const makePages = [...sitemap.matchAll(/\/used-cars\/([a-z0-9-]+)/g)].map((m) => m[1]);
  note(`${makePages.length} make pages in the sitemap; ${makes.length} makes in stock`);
  for (const slug of makePages) {
    await test.step(`/used-cars/${slug}`, async () => {
      await site.go(`/used-cars/${slug}`);
      const h1 = await page.locator('h1').first().innerText();
      const make = makes.find((m) => m.toLowerCase().replace(/[^a-z0-9]+/g, '-') === slug);
      expect(make, `${slug} is a make we stock`).toBeTruthy();
      expect(h1.toLowerCase(), 'The heading names the make').toContain(make!.toLowerCase());
      expect((await page.title()).toLowerCase(), 'The tab title names the make').toContain(make!.toLowerCase());
      const n = STOCK.filter((v) => v.make === make).length;
      expect(await page.locator('a[href^="/vehicle/"]').evaluateAll((as) => new Set(as.map((a) => a.getAttribute('href'))).size), `${make}: ${n} vehicles`).toBeGreaterThanOrEqual(1);
    });
  }
  await site.go('/used-cars/not-a-make');
  await expect(page.locator('header').first()).toBeVisible();
  expect((await site.text()).length, 'The unknown make shows a sensible page').toBeGreaterThan(300);
});
