import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { CARS, REVIEWS, STOCK, VANS, money } from '../stock';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const nonVan = (title: string) => CARS.filter((v) => `${v.make} ${v.model}` === title.trim());

test('HOM-02 Hero on a phone', { tag: tagsFor('HOM-02') }, async ({ page, site }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await site.go('/');
  const hero = page.locator('.pf-hero');
  const bg = page.locator('.pf-hero-bg');
  const box = await bg.boundingBox();
  const heroBox = await hero.boundingBox();
  note(`Hero photo box ${JSON.stringify(box)}; hero ${JSON.stringify(heroBox)}`);
  expect(box && heroBox && box.y - heroBox.y, 'No empty band above the photo').toBeLessThanOrEqual(2);
  const img = page.locator('.pf-hero-bg picture.on img').first();
  await expect(img, 'A showroom photo shows').toBeVisible();
  const fit = await img.evaluate((el) => getComputedStyle(el).objectFit);
  note(`Phone hero photo object-fit: ${fit}`);
  expect(['contain', 'fill', 'scale-down', 'cover']).toContain(fit);
  await expect(page.locator('.pf-title').first(), 'The headline is visible').toBeVisible();
  await expect(page.locator('.pf-actions a').first(), 'The buttons are visible').toBeVisible();
});

test('HOM-03 Hero figures come from real data', { tag: tagsFor('HOM-03') }, async ({ page, site }) => {
  await site.go('/');
  await page.waitForTimeout(3500); // let the numbers finish counting up
  const stats = page.locator('.pf-stats');
  const dd = async (label: RegExp) => (await stats.locator('div', { has: page.locator('dt', { hasText: label }) }).locator('dd').innerText()).trim();
  const years = await dd(/Years trading/);
  const inStock = await dd(/In stock now/);
  const avg = await dd(/reviews/);
  const reviewsLabel = (await stats.locator('dt', { hasText: /reviews/ }).innerText()).trim();
  const wantAvg = (REVIEWS.reduce((s, r) => s + r.rating, 0) / REVIEWS.length).toFixed(1);
  note(`Hero: ${years} years, ${inStock} in stock, ${reviewsLabel} ${avg}. Data: ${STOCK.length} vehicles (${CARS.length} cars, ${VANS.length} vans), ${REVIEWS.length} reviews averaging ${wantAvg}`);
  expect(Number(years), 'Years trading since 2006').toBe(new Date().getFullYear() - 2006);
  expect(Number(inStock), 'In stock now = every vehicle on sale').toBe(STOCK.length);
  expect(reviewsLabel.toLowerCase(), 'Reviews count').toBe(`${REVIEWS.length} reviews`);
  expect(avg, 'Reviews average').toBe(wantAvg);
  await expect(page.locator('.pf-lead').first(), 'The sentence adds up').toContainText(`${CARS.length} cars and ${VANS.length} vans in stock`);
});

test('HOM-04 Hero buttons', { tag: tagsFor('HOM-04') }, async ({ page, site }) => {
  await site.go('/');
  await page.locator('.pf-actions').getByRole('link', { name: /Browse \d+ cars/ }).click();
  await expect(page, 'Browse cars opens /cars').toHaveURL(/\/cars$/);
  await page.goBack();
  await page.locator('.pf-actions').getByRole('link', { name: 'Value my car' }).click();
  await expect(page, 'Value my car opens /sell-your-car').toHaveURL(/\/sell-your-car$/);
});

test('HOM-05 Quick search', { tag: tagsFor('HOM-05') }, async ({ page, site }) => {
  await site.go('/');
  const form = page.getByRole('form', { name: 'Search our stock' });
  await form.locator('select[name=make]').selectOption('Audi');
  await form.locator('select[name=maxPrice]').selectOption('15000');
  await form.getByRole('button', { name: 'Search cars' }).click();
  await expect(page, 'The list opens with the filters').toHaveURL(/\/cars\?.*make=Audi.*maxPrice=15000|\/cars\?.*maxPrice=15000.*make=Audi/);
  const want = CARS.filter((v) => v.make === 'Audi' && v.price <= 15000);
  await expect(page.locator('app-vehicle-card').first()).toBeVisible();
  const cards = await page.locator('app-vehicle-card').allInnerTexts();
  note(`Audi up to £15,000: ${cards.length} card(s) on page 1, ${want.length} in the data`);
  expect(cards.every((t) => /audi/i.test(t)), 'Every car shown is an Audi').toBe(true);
  expect(cards.length, 'The count matches').toBe(Math.min(want.length, 9));
  await expect(page.locator('body'), 'The total is stated').toContainText(new RegExp(`\\b${want.length}\\b`));
});

test('HOM-06 Car driving across the road band', { tag: tagsFor('HOM-06') }, async ({ page, site }) => {
  await site.go('/');
  const car = page.locator('.pf-car');
  const road = page.locator('.pf-road');
  await road.scrollIntoViewIfNeeded();
  const xs: number[] = [];
  for (let i = 0; i < 4; i++) {
    await page.evaluate(() => window.scrollBy(0, 180));
    await page.waitForTimeout(350);
    xs.push(Math.round((await car.boundingBox())?.x ?? NaN));
  }
  note(`Car x while scrolling: ${xs.join(', ')}`);
  expect(new Set(xs).size, 'The car moves as the page scrolls').toBeGreaterThan(1);
  await expect(page.locator('.pf-car-photo').first(), 'DriveLine’s own SQ7 photo').toHaveAttribute('href', /driveline-suv/);
});

test('HOM-07 Forecourt filter chips', { tag: tagsFor('HOM-07') }, async ({ page, site }) => {
  await site.go('/');
  const chips = page.getByRole('group', { name: 'Filter stock' });
  const labels = (await chips.getByRole('button').allInnerTexts()).map((t) => t.replace(/\d+/g, '').trim());
  note(`Chips: ${labels.join(', ')} (the Reduced chip was removed on purpose on 5 Dec, commit 102c2879)`);
  const tests: Record<string, (v: (typeof STOCK)[number]) => boolean> = {
    All: (v) => v.category !== 'van',
    SUV: (v) => /suv|4x4/i.test(v.bodyType),
    Hatchback: (v) => /hatch/i.test(v.bodyType),
    Estate: (v) => /estate/i.test(v.bodyType),
    Automatic: (v) => v.transmission === 'Automatic',
    'Under £k': (v) => v.price < 10000,
  };
  for (const [label, ok] of Object.entries(tests)) {
    await test.step(`Chip ${label}`, async () => {
      await chips.getByRole('button', { name: new RegExp(`^${label.replace('£k', '£10k')}`) }).click();
      await page.waitForTimeout(400);
      const titles = await page.locator('.pf-grid .pf-card-title').allInnerTexts();
      expect(titles.length, `${label}: some cards show`).toBeGreaterThan(0);
      for (const t of titles) expect(nonVan(t).some(ok), `${label}: ${t} matches`).toBe(true);
    });
  }
  await chips.getByRole('button', { name: /^Vans/ }).click();
  await page.waitForTimeout(400);
  const vans = await page.locator('.pf-grid .pf-card-title').allInnerTexts();
  note(`Vans chip: ${vans.join(', ')}`);
  for (const t of vans) expect(VANS.some((v) => `${v.make} ${v.model}` === t.trim()), `${t} is a van`).toBe(true);
});

test('HOM-08 Forecourt finance panel', { tag: tagsFor('HOM-08') }, async ({ page, site }) => {
  await site.go('/');
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    // The finance panel is a wide-screen feature (prestige-home.css shows it from 1024px); on a phone a card
    // opens the car page, where the same finance calculator sits.
    note('Phone: the panel is shown on wide screens only by design; tapping a card opens the car page with its calculator');
    await page.locator('.pf-grid .pf-card a').first().click();
    await expect(page).toHaveURL(/\/vehicle\//);
    await expect(page.getByText(/9\.9%\s*APR/i).first(), 'The car page has the finance quote').toBeAttached();
    return;
  }
  const card = page.locator('.pf-grid .pf-card').nth(1);
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  const title = (await card.locator('.pf-card-title').innerText()).trim();
  const panel = page.getByRole('complementary', { name: 'Finance estimate' });
  await expect(panel, 'The panel follows the car').toContainText(title);
  const terms = (await panel.getByRole('group', { name: 'Finance term' }).getByRole('button').allInnerTexts()).join(' ');
  note(`${title}: terms ${terms.replace(/\s+/g, ' ')}`);
  for (const t of ['36', '48', '60']) expect(terms, `${t} months offered`).toContain(t);
  const text = (await panel.innerText()).replace(/\s+/g, ' ');
  expect(text, '9.9% APR representative').toMatch(/9\.9%\s*APR/i);
  expect(text, 'Subject to status note').toMatch(/subject to status/i);
  expect(text, 'Illustrative HP note').toMatch(/illustrative/i);
  await panel.getByRole('link', { name: 'View this car' }).click();
  await expect(page, 'View this car opens its page').toHaveURL(/\/vehicle\//);
  await page.goBack();
  await page.getByRole('complementary', { name: 'Finance estimate' }).getByRole('link', { name: /Apply for finance/ }).click();
  await expect(page, 'Apply for finance opens /finance').toHaveURL(/\/finance/);
  await expect(page.locator('form').first(), 'The finance page has the enquiry form').toBeVisible();
});

test('HOM-09 Free vehicle check band', { tag: tagsFor('HOM-09') }, async ({ page, site }) => {
  const reg = STOCK.find((v) => v.registration)?.registration ?? 'AB12CDE';
  await site.go('/');
  const band = page.locator('app-vehicle-check-band').first();
  await band.locator('input').fill(reg);
  await band.getByRole('button', { name: /Check vehicle/ }).click();
  await expect(page, '/mot-check opens with the reg').toHaveURL(new RegExp(`/mot-check\\?reg=${reg.replace(/\s/g, '')}`, 'i'));
  await expect(page.locator('body'), 'DVLA details show').toContainText(/make|colour|MOT/i, { timeout: 20_000 });
  note(`Checked ${reg}`);
});

test('HOM-10 Why-us cards and three steps', { tag: tagsFor('HOM-10') }, async ({ page, site }) => {
  await site.go('/');
  const rows = page.getByRole('region', { name: 'Why buy from DriveLine' }).locator('a.pf-row');
  const hrefs = await rows.evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  note(`Why-us links: ${hrefs.join(', ')}`);
  expect(hrefs).toEqual(['/faq', '/warranty', '/finance', '/delivery']);
  await rows.nth(1).click();
  await expect(page).toHaveURL(/\/warranty$/);
  await page.goBack();
  await page.locator('.pf-steps').scrollIntoViewIfNeeded();
  await expect(page.locator('.pf-steps .pf-num')).toHaveCount(3);
  const nums = (await page.locator('.pf-steps .pf-num').allTextContents()).map((t) => t.trim());
  expect(nums, 'Steps 01, 02, 03').toEqual(['01', '02', '03']);
});

test('HOM-11 Shop by type tiles', { tag: tagsFor('HOM-11') }, async ({ page, site }) => {
  await site.go('/');
  const tiles = page.locator('a.pf-type');
  const n = await tiles.count();
  expect(n, 'Some tiles').toBeGreaterThan(2);
  const seen: string[] = [];
  for (let i = 0; i < n; i++) {
    const tile = tiles.nth(i);
    const count = Number((await tile.locator('.pf-type-count').innerText()).replace(/\D/g, ''));
    const nameEl = await tile.locator('.pf-type-name').innerText();
    const [name, fromText] = nameEl.split(/\n|From/i).map((s) => s.trim()).filter(Boolean);
    const list = /^vans$/i.test(name) ? VANS : CARS.filter((v) => v.bodyType.toLowerCase() === name.toLowerCase());
    seen.push(`${name} ${count} from ${fromText}`);
    expect(count, `${name}: count matches the stock`).toBe(list.length);
    expect(money(fromText ?? ''), `${name}: lowest price matches`).toBe(Math.min(...list.map((v) => v.price)));
  }
  note(`Tiles: ${seen.join(' · ')}`);
  await page.locator('a.pf-type', { hasText: 'SUV' }).click();
  await expect(page, 'The SUV tile opens the filtered list').toHaveURL(/\/cars\?bodyType=SUV/);
  const suvs = CARS.filter((v) => v.bodyType === 'SUV').length;
  await expect(page.locator('body')).toContainText(new RegExp(`\\b${suvs}\\b`));
});

test('HOM-12 Reviews strip and FAQ', { tag: tagsFor('HOM-12') }, async ({ page, site }) => {
  await site.go('/');
  const reviews = page.locator('.pf-review');
  await expect(reviews, 'Three reviews').toHaveCount(3);
  await expect(reviews.first().locator('.pf-stars'), 'With stars').toBeAttached();
  await expect(reviews.first(), 'With their source').toContainText(/review/i);
  await page.getByRole('link', { name: 'Read all reviews' }).click();
  await expect(page).toHaveURL(/\/reviews$/);
  await page.goBack();
  const items = page.locator('.pf-faq-item button');
  const count = await items.count();
  await expect(items.first(), 'The first answer starts open').toHaveAttribute('aria-expanded', 'true');
  for (let i = 0; i < count; i++) {
    const b = items.nth(i);
    const before = await b.getAttribute('aria-expanded');
    await b.click();
    await expect(b, `Question ${i + 1} toggles`).toHaveAttribute('aria-expanded', before === 'true' ? 'false' : 'true');
    if (before !== 'true') {
      await expect(page.locator(`#pf-faq-${i}`), `Answer ${i + 1} shows`).toBeVisible();
      await b.click();
    }
  }
  await page.getByRole('link', { name: /All questions/ }).click();
  await expect(page).toHaveURL(/\/faq$/);
});

test('HOM-13 Premium motion effects', { tag: tagsFor('HOM-13') }, async ({ page, site }) => {
  await site.go('/');
  await page.mouse.move(400, 300);
  await page.mouse.move(700, 350, { steps: 8 });
  await expect(page.locator('.pf-gold').first(), 'The gold words exist').toBeVisible();
  // Scroll down the page the way a person does and, at each stop, check that every animated block on screen has
  // appeared (blocks scrolled past at speed may still be waiting off screen, which nobody sees).
  const height = await page.evaluate(() => document.body.scrollHeight);
  const hidden: string[] = [];
  for (let y = 0; y < height; y += 300) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(900);
    hidden.push(
      ...(await page.evaluate(() =>
        [...document.querySelectorAll('.reveal-init, .reveal-visible')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const onScreen = r.height > 0 && r.top < innerHeight * 0.85 && r.bottom > innerHeight * 0.15;
            return onScreen && Number(getComputedStyle(el).opacity) < 0.5;
          })
          .map((el) => `${el.className.toString().slice(0, 50)} at ${Math.round(scrollY)}`),
      )),
    );
  }
  note(`Animated blocks still hidden while on screen: ${hidden.length}`);
  expect(hidden, 'Nothing stays hidden after it should have appeared').toEqual([]);
});
