import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { STOCK, money } from '../stock';
import type { Page } from '@playwright/test';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const car = (id: string) => STOCK.find((v) => v.id === id)!;
const gbp = (n: number) => `£${n.toLocaleString('en-GB')}`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;
const tab = (page: Page, name: string) => page.locator('.vehicle-information button', { hasText: name }).first();
const priceCard = (page: Page) => page.locator('.price-card');

/** With a pop-up open the page behind must not scroll: the window's own scrolling is switched off, and a mouse
 *  wheel over the pop-up (computers) leaves the page where it was. */
async function behindStaysStill(page: Page, what: string) {
  const y0 = await page.evaluate(() => window.scrollY);
  const lock = await page.evaluate(() => getComputedStyle(document.documentElement).overflowY);
  if (!isPhone(page)) {
    const vp = page.viewportSize()!;
    await page.mouse.move(vp.width / 2, vp.height - 40);
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(400);
  }
  const y1 = await page.evaluate(() => window.scrollY);
  note(`${what}: window overflow ${lock}; page scroll ${y0} → ${y1}`);
  expect(lock, 'Window scrolling switched off behind the pop-up').toBe('hidden');
  expect(y1, 'The page behind did not move').toBe(y0);
}

test('CAR-01 Car page shows the right details', { tag: tagsFor('CAR-01') }, async ({ page, site }) => {
  const v = car('10475');
  await site.go('/vehicle/10475');
  const h1 = (await page.locator('h1').first().innerText()).replace(/\s+/g, ' ').trim();
  note(`Title: ${h1}`);
  expect(h1, 'Year, make, model and derivative').toContain(`${v.year} ${v.make} ${v.model}`);
  expect(h1).toContain(v.derivative.split(' ')[0]);
  const card = (await priceCard(page).innerText()).replace(/\s+/g, ' ');
  expect(card, 'Cash price').toContain(gbp(v.price));
  if (v.previousPrice) expect(card, 'Was price and saving').toMatch(new RegExp(`Was ${gbp(v.previousPrice)}.*you save ${gbp(v.previousPrice - v.price)}`));
  expect(card, 'Registration and stock ref under the price').toMatch(new RegExp(`Reg ${v.registration?.replace(/\s/g, '')}.*Stock ref ${v.id}`));
  const facts = (await page.getByRole('list', { name: 'Key facts' }).innerText()).replace(/\s+/g, ' ');
  note(`Key facts: ${facts}`);
  for (const want of [String(v.year), v.mileage.toLocaleString('en-GB'), v.fuelType, v.transmission]) expect(facts.toLowerCase()).toContain(want.toLowerCase());
  expect(facts, 'Engine size').toMatch(/\d\.\dL/);
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await crumbs.getByRole('link', { name: 'Cars' }).click();
  await expect(page, 'Breadcrumb goes back to Cars').toHaveURL(/\/cars/);
});

test('CAR-02 Photos are complete and branded', { tag: tagsFor('CAR-02') }, async ({ page, site, request }) => {
  for (const id of ['10441', '10475']) {
    const v = car(id);
    const bad: string[] = [];
    for (const src of v.images) {
      const url = new URL(src.replace(/^\//, ''), String(test.info().project.use.baseURL ?? 'https://drivelinecarsales.co.uk/').replace(/\/?$/, '/')).href;
      const res = await request.get(url);
      const type = res.headers()['content-type'] ?? '';
      const len = (await res.body()).length;
      if (!res.ok() || !type.startsWith('image/') || len < 5000) bad.push(`${src} ${res.status()} ${type} ${len}B`);
    }
    note(`${id}: ${v.images.length} photos checked, ${bad.length} bad${bad.length ? `: ${bad.join(', ')}` : ''}`);
    expect(bad, `Every photo of ${id} loads`).toEqual([]);
    expect(v.images.every((s) => !/fengate/i.test(s)), 'No Fengate in photo addresses').toBe(true);
    // In the page: the viewer shows every photo without a broken one
    await site.go(`/vehicle/${id}`);
    await page.getByRole('button', { name: /^Open photo 1 of/ }).click();
    const viewer = page.getByRole('dialog', { name: /photos$/ });
    await expect(viewer).toBeVisible();
    await expect(viewer, 'Viewer counts every photo').toContainText(`1 / ${v.images.length}`);
    await page.keyboard.press('Escape');
  }
});

test('CAR-03 Photo viewer covers the whole screen', { tag: tagsFor('CAR-03') }, async ({ page, site }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await site.go('/vehicle/10475');
    await page.evaluate(() => window.scrollTo(0, 150));
    const opener = page.getByRole('button', { name: /^Open photo 1 of/ });
    await opener.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => window.scrollY);
    await opener.click();
    const viewer = page.getByRole('dialog', { name: /photos$/ });
    await expect(viewer).toBeVisible();
    await page.waitForTimeout(500);
    const vp = page.viewportSize()!;
    const box = (await viewer.boundingBox())!;
    note(`${scheme}: viewer ${Math.round(box.width)}×${Math.round(box.height)} at ${Math.round(box.x)},${Math.round(box.y)}; screen ${vp.width}×${vp.height}`);
    expect(box.x).toBeLessThanOrEqual(1);
    expect(box.y).toBeLessThanOrEqual(1);
    expect(box.width).toBeGreaterThanOrEqual(vp.width - 1);
    expect(box.height).toBeGreaterThanOrEqual(vp.height - 1);
    const close = viewer.getByRole('button', { name: 'Close photos' });
    await expect(close, 'Close button in view').toBeInViewport();
    await behindStaysStill(page, `Viewer (${scheme})`);
    const img = viewer.locator('.viewer-stage img').first();
    await expect(img).toBeVisible();
    const ib = (await img.boundingBox())!;
    note(`${scheme}: photo ${Math.round(ib.width)}×${Math.round(ib.height)} at ${Math.round(ib.x)},${Math.round(ib.y)}`);
    expect(ib.width, 'The photo uses the screen width (no half photo)').toBeGreaterThan(vp.width * (isPhone(page) ? 0.9 : 0.4));
    expect(ib.x + ib.width, 'Photo not cut on the right').toBeLessThanOrEqual(vp.width + 1);
    expect(await img.evaluate((i) => (i as HTMLImageElement).naturalWidth), 'The photo loaded').toBeGreaterThan(0);
    const counter = viewer.locator('.viewer-bar p').nth(1);
    await viewer.getByRole('button', { name: 'Next photo' }).click();
    await expect(counter, 'Arrow moves to the next photo').toContainText(/^2 \//);
    await close.click();
    await expect(viewer).toBeHidden();
    const after = await page.evaluate(() => window.scrollY);
    note(`${scheme}: scroll before ${before}, after closing ${after}`);
    expect(Math.abs(after - before), 'Closing returns to the same place').toBeLessThanOrEqual(5);
  }
});

test('CAR-04 Photo viewer keyboard and swipe', { tag: tagsFor('CAR-04') }, async ({ page, site, browserName }) => {
  await site.go('/vehicle/10475');
  await page.getByRole('button', { name: /^Open photo 1 of/ }).click();
  const viewer = page.getByRole('dialog', { name: /photos$/ });
  const counter = viewer.locator('.viewer-bar p').nth(1);
  await expect(counter).toContainText(/^1 \//);
  if (isPhone(page) && browserName === 'chromium') {
    const stage = viewer.locator('.viewer-stage');
    const b = (await stage.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number) => {
      const y = Math.round(b.y + b.height / 2);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + ((to - from) * i) / 8, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await swipe(b.x + b.width * 0.8, b.x + b.width * 0.2);
    await expect(counter, 'Swipe left shows the next photo').toContainText(/^2 \//);
    await page.waitForTimeout(700); // let the slide finish before the next swipe, as a finger would
    await swipe(b.x + b.width * 0.2, b.x + b.width * 0.8);
    await expect(counter, 'Swipe right goes back').toContainText(/^1 \//);
  } else if (isPhone(page)) {
    note('WebKit phone: Playwright cannot drive a touch swipe in WebKit, so the arrow buttons are checked here; the swipe itself is checked with real touch events in Chrome phone');
    await viewer.getByRole('button', { name: 'Next photo' }).click();
    await expect(counter).toContainText(/^2 \//);
    await viewer.getByRole('button', { name: 'Previous photo' }).click();
    await expect(counter).toContainText(/^1 \//);
  } else {
    await page.keyboard.press('ArrowRight');
    await expect(counter, 'Right shows the next photo').toContainText(/^2 \//);
    await page.keyboard.press('ArrowLeft');
    await expect(counter, 'Left goes back').toContainText(/^1 \//);
  }
  await page.keyboard.press('Escape');
  await expect(viewer, 'Esc closes the viewer').toBeHidden();
});

test('CAR-05 Tabs', { tag: tagsFor('CAR-05') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const heads: Record<string, RegExp> = {
    Overview: /./,
    'Features & Equipment': /./,
    Finance: /Make it yours on finance/,
    'Running costs': /What it costs to run/,
    'MOT history': /MOT history/,
  };
  const panel = page.locator('.vehicle-information > div:nth-child(2) > div').last();
  let prev = '';
  for (const [name, head] of Object.entries(heads)) {
    await tab(page, name).click();
    await page.waitForTimeout(300);
    const t = (await panel.innerText()).replace(/\s+/g, ' ');
    expect(t, `${name} shows its content`).toMatch(head);
    expect(t, `${name} differs from the tab before`).not.toBe(prev);
    prev = t;
  }
  // Labels on one line, none cut off: each label's text fits its button
  const clipped = await page.locator('.vehicle-information button').evaluateAll((bs) =>
    bs.slice(0, 5).filter((b) => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().height > 70).map((b) => b.textContent?.trim()),
  );
  note(`Tab labels cut off or wrapped: ${clipped.length ? clipped.join(', ') : 'none'}`);
  expect(clipped).toEqual([]);
  const boxes = await page.locator('.vehicle-information button').evaluateAll((bs) => bs.slice(0, 5).map((b) => b.getBoundingClientRect()).map((r) => [r.left, r.right]));
  for (let i = 1; i < boxes.length; i++) expect(boxes[i][0], 'Tab labels do not overlap').toBeGreaterThanOrEqual(boxes[i - 1][1] - 1);
});

test('CAR-08 Same monthly price everywhere', { tag: tagsFor('CAR-08') }, async ({ page, site }) => {
  let id = '10475';
  let homeMonthly: number | null = null;
  if (!isPhone(page)) {
    await site.go('/');
    const c = page.locator('.pf-grid .pf-card').first();
    await c.scrollIntoViewIfNeeded();
    await c.hover();
    const panel = page.getByRole('complementary', { name: 'Finance estimate' });
    await panel.getByRole('group', { name: 'Finance term' }).getByRole('button', { name: /60/ }).click();
    // Read the car and its figure together, after the click: the pointer may cross another card on the way
    const href = await panel.getByRole('link', { name: 'View this car' }).getAttribute('href');
    id = /vehicle\/([^/?#]+)/.exec(href ?? '')?.[1] ?? id;
    const m = /£([\d,]+)\s*\/\s*mo/i.exec((await panel.innerText()).replace(/\s+/g, ' '));
    homeMonthly = m ? money(m[1]) : null;
  }
  const v = car(id);
  await site.go('/vehicle/' + id);
  const pc = /Finance from\s*£([\d,]+)\/mo/i.exec((await priceCard(page).innerText()).replace(/\s+/g, ' '));
  await tab(page, 'Finance').click();
  // The calculator's code loads just after the page (a @defer block): wait for its figures
  await expect(page.locator('app-finance-calculator'), 'The finance calculator shows its figures').toContainText(/60 payments/i);
  const fin = /£([\d,]+)\/mo\s*60 payments/i.exec((await page.locator('app-finance-calculator').innerText()).replace(/\s+/g, ' '));
  // Stock card on /cars
  await site.go(`/cars?make=${encodeURIComponent(v.make)}`);
  const cardEl = page.locator('app-vehicle-card', { has: page.locator(`a[href="/vehicle/${id}"]`) });
  for (let i = 0; i < 10 && !(await cardEl.count()); i++) {
    const next = page.getByRole('button', { name: 'Next page' });
    if (!(await next.isEnabled().catch(() => false))) break;
    const first = await page.locator('app-vehicle-card a[href^="/vehicle/"]').first().getAttribute('href');
    await next.click();
    await expect(page.locator('app-vehicle-card a[href^="/vehicle/"]').first()).not.toHaveAttribute('href', first!);
  }
  const cm = /£([\d,]+)\s*\/\s*mo/i.exec((await cardEl.first().innerText()).replace(/\s+/g, ' '));
  const figures = { card: cm && money(cm[1]), home: homeMonthly, priceCard: pc && money(pc[1]), financeTab: fin && money(fin[1]) };
  note(`Car ${id}: ${JSON.stringify(figures)}`);
  expect(figures.priceCard).toBeTruthy();
  expect(figures.financeTab).toBe(figures.priceCard);
  expect(figures.card).toBe(figures.priceCard);
  if (homeMonthly !== null) expect(figures.home).toBe(figures.priceCard);
});

test('CAR-09 Running costs', { tag: tagsFor('CAR-09') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  await tab(page, 'Running costs').click();
  const rc = page.locator('app-running-costs');
  const read = async () => (await rc.innerText()).replace(/\s+/g, ' ');
  const fuelYear = async () => money(/FUEL \/ YEAR\s*£([\d,]+)/i.exec(await read())![1]);
  const tax = async () => money(/ROAD TAX \/ YEAR\s*£([\d,]+)/i.exec(await read())![1]);
  const start = await fuelYear();
  const t0 = await tax();
  const miles = page.locator('#rc-miles');
  await miles.fill('16000');
  await miles.dispatchEvent('input');
  await expect.poll(fuelYear, { message: 'Doubling the miles roughly doubles fuel' }).toBeGreaterThan(start * 1.8);
  const atDouble = await fuelYear();
  const ppl = page.locator('#rc-ppl');
  await ppl.fill('200');
  await ppl.dispatchEvent('input');
  await expect.poll(fuelYear, { message: 'A dearer litre costs more' }).toBeGreaterThan(atDouble);
  const text = await read();
  note(`Start fuel/year £${start}, tax £${t0}; at 16,000 mi £${atDouble}; then at 200p: ${text.slice(0, 260)}`);
  // 47 mpg diesel at 8,000 miles and 142p: 8000/47*4.546*1.42 ≈ £1,099
  expect(Math.abs(start - (8000 / 47) * 4.54609 * 1.42), 'Fuel figure is sensible for 47 mpg').toBeLessThan(30);
  expect(t0, 'Road tax a sensible yearly figure').toBeGreaterThan(0);
  expect(t0).toBeLessThan(700);
});

test('CAR-10 MOT history tab', { tag: tagsFor('CAR-10') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  await tab(page, 'MOT history').click();
  const mot = page.locator('app-mot-history');
  await expect(mot, 'MOT records load').toContainText(/PASS|FAIL/i, { timeout: 20000 });
  const t = (await mot.innerText()).replace(/\s+/g, ' ');
  note(t.slice(0, 500));
  expect(t, 'Date the MOT runs out').toMatch(/MOT VALID UNTIL \d{1,2} \w{3} \d{4}/i);
  expect(t, 'Mileage record').toMatch(/MILEAGE RECORD/i);
  const tests = t.match(/(PASS|FAIL)\s*\d{1,2} \w{3} \d{4}\s*[\d,]+ miles/gi) ?? [];
  expect(tests.length, 'Each MOT with date, result and mileage').toBeGreaterThanOrEqual(1);
  expect(t, 'Advisories line for each test').toMatch(/advisor(y|ies)/i);
  // Compare with the DVSA record the site reads (same worker as GOV.UK's data)
  expect(t, 'Matches the official record (latest test 4 Jun 2026, 151,652 miles)').toContain('151,652');
});

test('CAR-11 Official records panel', { tag: tagsFor('CAR-11') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const oc = page.locator('app-official-check');
  await expect(oc).toContainText('Checked against official records');
  const t = (await oc.innerText()).replace(/\s+/g, ' ');
  note(t);
  expect(t, 'DVLA details agree with the advert').toMatch(/Make, colour, fuel and year match the DVLA record/i);
  expect(t, 'MOT status').toMatch(/MOT valid until/i);
  expect(t, 'Mileage reading shown as information').toMatch(/For information:.*Last MOT reading/i);
  expect(t).not.toMatch(/does not match|mismatch/i);
});

test('CAR-12 Will it fit?', { tag: tagsFor('CAR-12') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const bf = page.locator('app-boot-fit');
  const [w, h, d] = [bf.getByLabel('width'), bf.getByLabel('height'), bf.getByLabel('depth')];
  const verdict = bf.locator('.boot-fit-verdict').first();
  await expect(verdict, 'Asks for all three sizes at first').toContainText('Enter all three sizes');
  await w.fill('100'); await h.fill('50'); await d.fill('40');
  await expect(verdict).toContainText(/may fit/i);
  const small = (await bf.innerText()).replace(/\s+/g, ' ');
  note(`100×50×40: ${small.slice(0, 400)}`);
  expect(small, 'About 200 litres').toMatch(/200\s*(l|litres)/i);
  expect(small, 'Against a 565-litre boot').toMatch(/565/);
  expect(small, 'Boot opening not tape-measured yet').toMatch(/measur/i);
  await w.fill('200'); await h.fill('150'); await d.fill('120');
  await expect(verdict).toContainText(/will not fit/i);
  const big = (await bf.innerText()).replace(/\s+/g, ' ');
  note(`200×150×120: ${big.slice(0, 300)}`);
  expect(big).toMatch(/3,?600/);
  await d.fill('');
  await expect(verdict, 'A missing size asks for all three').toContainText('Enter all three sizes');
});

test('CAR-13 How far are you from us?', { tag: tagsFor('CAR-13') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const dc = page.locator('app-delivery-check');
  const pc = dc.getByLabel('Your postcode');
  const check = async (code: string) => {
    await pc.fill(code);
    await dc.getByRole('button', { name: 'Check' }).click();
    await page.waitForTimeout(400);
    await expect(dc.locator('form ~ *').first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(800);
    return (await dc.innerText()).replace(/\s+/g, ' ');
  };
  const local = await check('PE1 5BH');
  note(`PE1 5BH: ${local}`);
  expect(local).toMatch(/local/i);
  expect(local, 'About 0–1 mile, worded correctly').toMatch(/About [01] mile\b|less than a mile|under a mile/i);
  const london = await check('SW1A 1AA');
  note(`SW1A 1AA: ${london}`);
  const miles = Number(/(\d+) miles/.exec(london)?.[1]);
  expect(miles).toBeGreaterThanOrEqual(70);
  expect(miles).toBeLessThanOrEqual(85);
  expect(london).toMatch(/deliver across the UK/i);
  await expect(dc.getByRole('link', { name: /WhatsApp/i }), 'WhatsApp quote link').toHaveAttribute('href', /wa\.me|whatsapp/);
  const bad = await check('ZZ99 9ZZ');
  note(`ZZ99 9ZZ: ${bad}`);
  expect(bad).toMatch(/not (find|recognise)|could ?n.t|check the postcode|valid postcode|isn.t a/i);
});

test('CAR-14 Price card and buttons', { tag: tagsFor('CAR-14') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const pc = priceCard(page);
  const t = (await pc.innerText()).replace(/\s+/g, ' ');
  for (const want of [/CASH PRICE/i, /Finance from\s*£[\d,]+\/mo/i, /Subject to status/i, /Book a test drive/i, /WhatsApp/, /Call/, /Reserve it/, /Video viewing/, /Part exchange/, /Save/, /Compare/, /Share/, /Print/]) expect(t).toMatch(want);
  const facts = (await page.getByRole('list', { name: 'Key facts' }).boundingBox())!;
  const card = (await pc.boundingBox())!;
  if (isPhone(page)) {
    note(`Phone: price card top ${Math.round(card.y)}, key facts top ${Math.round(facts.y)}`);
    const tabsBox = (await page.locator('.vehicle-information').boundingBox())!;
    expect(card.y, 'Price card comes before the details').toBeLessThan(tabsBox.y);
  } else {
    await page.evaluate(() => window.scrollTo(0, 1400));
    await page.waitForTimeout(400);
    const after = (await pc.boundingBox())!;
    note(`Desktop: card at y=${Math.round(card.y)}, after scrolling 1400px y=${Math.round(after.y)}`);
    expect(after.y, 'Stays pinned beside the details').toBeGreaterThanOrEqual(0);
    expect(after.y).toBeLessThan(300);
  }
});

test('CAR-15 Pop-ups open and close', { tag: tagsFor('CAR-15') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const pops: [string, RegExp][] = [
    ['Book a test drive', /Book a test drive/],
    ['Reserve it', /Reserve this vehicle/],
    ['Video viewing', /Live video viewing/],
    ['Part exchange', /Part exchange/i],
  ];
  for (const [button, title] of pops) {
    for (const how of ['x', 'esc'] as const) {
      await priceCard(page).getByRole('button', { name: button, exact: true }).first().click();
      const dlg = page.getByRole('dialog').filter({ hasText: title }).last();
      await expect(dlg, `${button} opens`).toBeVisible();
      const heading = dlg.getByRole('heading').first();
      await expect(heading).toHaveText(title);
      const close = dlg.getByRole('button', { name: /^Close/ }).first();
      await expect(close, 'Close button in view').toBeInViewport();
      const y0 = await page.evaluate(() => window.scrollY);
      await behindStaysStill(page, `${button} (${how})`);
      const panel = (await dlg.boundingBox())!;
      const vp = page.viewportSize()!;
      expect(panel.width, 'Covers the screen properly').toBeLessThanOrEqual(vp.width + 1);
      if (how === 'x') await close.click();
      else await page.keyboard.press('Escape');
      await expect(dlg, `${button} closes with ${how}`).toBeHidden();
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - y0), 'Back at the same place').toBeLessThanOrEqual(5);
    }
  }
});

test('CAR-16 WhatsApp and Call about this car', { tag: tagsFor('CAR-16') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const wa = priceCard(page).getByRole('link', { name: /WhatsApp/ }).first();
  const href = (await wa.getAttribute('href')) ?? '';
  note(`WhatsApp: ${decodeURIComponent(href)}`);
  expect(href).toMatch(/wa\.me\/447423374244|phone=447423374244/);
  expect(decodeURIComponent(href), 'Message names this car').toMatch(/Audi A6/);
  const call = priceCard(page).getByRole('link', { name: /Call/ }).first();
  const tel = (await call.getAttribute('href')) ?? '';
  note(`Call: ${tel}`);
  expect(tel.replace(/[\s-]/g, '')).toMatch(/^tel:(\+44|0)1733563559$/);
});

test('CAR-17 Share and Print', { tag: tagsFor('CAR-17') }, async ({ page, site, browserName }) => {
  if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    (window as unknown as { __shared: unknown[] }).__shared = [];
    if ('share' in navigator || /Mobile/.test(navigator.userAgent)) {
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: unknown) => { (window as unknown as { __shared: unknown[] }).__shared.push(d); } });
    }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => { (window as unknown as { __shared: unknown[] }).__shared.push({ copied: s }); } } });
    window.print = () => { (window as unknown as { __printed: boolean }).__printed = true; };
  });
  await site.go('/vehicle/10475');
  await priceCard(page).getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Link copied|Thanks for sharing/ })).toBeVisible();
  const shared = JSON.stringify(await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared));
  note(`Shared: ${shared}`);
  expect(shared, 'The car link is shared or copied').toContain('/vehicle/10475');
  await priceCard(page).getByRole('button', { name: 'Print' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: boolean }).__printed), { message: 'Print opens', timeout: 8000 }).toBe(true);
  await page.emulateMedia({ media: 'print' });
  const sheet = page.locator('.vehicle-print-sheet');
  await expect(sheet, 'Print sheet shows').toBeVisible();
  const st = (await sheet.innerText()).replace(/\s+/g, ' ');
  note(`Print sheet: ${st.slice(0, 300)}`);
  expect(st).toContain('£10,950');
  expect(st).toMatch(/2019/);
  await expect(sheet.locator('img.veh-print-hero-img'), 'Photo on the sheet').toBeVisible();
  const qr = sheet.locator('img[src*="qr"]');
  await expect(qr, 'QR code on the sheet').toHaveCount(1);
  expect(decodeURIComponent((await qr.getAttribute('src')) ?? ''), 'QR opens this car').toContain('/vehicle/10475');
  await expect(page.locator('.price-card'), 'Screen parts hidden in print').toBeHidden();
});

test('CAR-18 Similar and recently viewed cars', { tag: tagsFor('CAR-18') }, async ({ page, site }) => {
  const ids = STOCK.filter((v) => v.category !== 'van' && !v.photosPending).slice(0, 3).map((v) => v.id);
  for (const id of ids) await site.go('/vehicle/' + id);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const similar = page.locator('section[aria-labelledby="similar-heading"]');
  await expect(similar.locator('a[href^="/vehicle/"]').first(), 'Similar cars shown').toBeVisible({ timeout: 10000 });
  const recent = page.locator('section[aria-labelledby="recent-heading"]');
  await expect(recent).toBeVisible();
  const recentHrefs = await recent.locator('a[href^="/vehicle/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')))]);
  note(`Visited ${ids.join(', ')}; recently viewed ${recentHrefs.join(', ')}`);
  for (const id of ids.slice(0, 2)) expect(recentHrefs, `Recently viewed lists ${id}`).toContain(`/vehicle/${id}`);
  await recent.locator(`a[href="/vehicle/${ids[0]}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/vehicle/${ids[0]}`));
});

test('CAR-19 Car with photos still to come', { tag: tagsFor('CAR-19') }, async ({ page, site }) => {
  const pending = STOCK.find((v) => v.photosPending);
  if (!pending) { note('No car waiting for photos today'); test.skip(); return; }
  await site.go('/vehicle/' + pending.id);
  await expect(page.getByText(/Photos coming soon/i).first()).toBeVisible();
  const broken = await page.locator('main img, app-root img').evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth === 0 && (i as HTMLImageElement).getBoundingClientRect().width > 0).length);
  note(`${pending.id}: broken visible images ${broken}`);
  expect(broken).toBe(0);
  await expect(priceCard(page)).toContainText(gbp(pending.price));
  await tab(page, 'Finance').click();
  await expect(page.locator('app-finance-calculator')).toContainText('/mo');
});

test('CAR-20 Van page', { tag: tagsFor('CAR-20') }, async ({ page, site }) => {
  await site.go('/vehicle/10515');
  await expect(page.locator('h1').first()).toContainText(/2022 Peugeot Boxer/);
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(crumbs.getByRole('link', { name: 'Vans' })).toHaveAttribute('href', /\/vans/);
  await expect(crumbs.getByRole('link', { name: 'Cars' })).toHaveCount(0);
  const similar = page.getByRole('link', { name: /See similar|similar/i });
  const n = await similar.count();
  const hrefs = n ? await similar.evaluateAll((as) => as.map((a) => a.getAttribute('href'))) : [];
  note(`Similar links: ${hrefs.join(', ') || 'none'}`);
  for (const h of hrefs) expect(h, 'Similar leads to vans').not.toMatch(/^\/cars/);
});

test('CAR-21 Car that does not exist', { tag: tagsFor('CAR-21') }, async ({ page, site }) => {
  await site.go('/vehicle/99999');
  await expect(page.getByRole('heading', { name: 'Vehicle Not Found' })).toBeVisible();
  await page.getByRole('link', { name: 'Browse All Cars' }).click();
  await expect(page).toHaveURL(/\/cars/);
});

test('CAR-22 Sold and reserved cars', { tag: tagsFor('CAR-22') }, async ({ site }) => {
  const sold = STOCK.find((v) => /sold|reserved/i.test(String(v.status ?? '')));
  if (!sold) { note('No car is sold or reserved in the stock today: N/A until one is'); test.skip(); return; }
  await site.go('/vehicle/' + sold.id);
});

test('CAR-23 Links to official checkers', { tag: tagsFor('CAR-23') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const tfl = page.getByRole('link', { name: /Confirm on the TfL vehicle checker/ });
  const gov = page.getByRole('link', { name: /Check the MOT history on GOV\.UK/ });
  for (const [l, host] of [[tfl, /tfl\.gov\.uk/], [gov, /gov\.uk\/check-mot-history|check-mot\.service\.gov\.uk/]] as const) {
    const href = (await l.getAttribute('href')) ?? '';
    note(`${await l.innerText()}: ${href}`);
    expect(href).toMatch(host);
    await expect(l).toHaveAttribute('target', '_blank');
    await expect(l).toHaveAttribute('rel', /noopener/);
  }
});
