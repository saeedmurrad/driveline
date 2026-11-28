/**
 * End-to-end check of the Hub admin panel (stock, website settings, multi-dealer) and of
 * a dealer website that reads from it. Runs ONLY against the local Firebase emulators
 * with made-up dealers; nothing reaches the real project.
 *
 * Needs four things running:
 *   1. Emulators:   npx firebase emulators:start --only auth,firestore,storage --project driveline-car-sales   (Java 21)
 *   2. Test data:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node scripts/hub-seed-emulator.mjs
 *   3. Lookup mock: node scripts/mock-vehicle-apis.mjs
 *   4. The site:    npx ng serve --configuration tenant --port 4210
 * Then:  node scripts/hub-admin-check.mjs            (ENGINE=webkit for Safari's engine)
 *
 * Start from freshly seeded emulators each time: the check adds and changes test data.
 */
import { chromium, webkit } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BASE = process.env.BASE_URL || 'http://localhost:4210';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error('This check only runs against a local site using the emulators.');
  process.exit(1);
}
const ENGINE = process.env.ENGINE || 'chrome';
const SHOTS = process.env.SHOTS_DIR || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PASSWORD = 'test-only-pw';
const WIDTHS = [320, 375, 768, 1280];

let failed = 0;
let passed = 0;
function check(label, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}

/** A plain-colour PNG, standing in for a phone photo. */
function png(width, height, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const photo = (name, colour) => ({ name, mimeType: 'image/png', buffer: png(2400, 1800, colour) });

const browser = ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });

async function open(width = 375) {
  const context = await browser.newContext({ viewport: { width, height: 812 } });
  const page = await context.newPage();
  const errors = [];
  // WebKit reports Firestore's long-lived connection being cut by a page change as an error; it is not one.
  const noise = /Fetch API cannot load .*Firestore\/(Listen|Write)\/channel/;
  page.on('pageerror', (e) => {
    if (!noise.test(String(e))) errors.push(String(e).slice(0, 200));
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|ERR_|Failed to load resource|postcodes\.io|Fetch API cannot load .*Firestore\/(Listen|Write)\/channel/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  page.on('dialog', (d) => d.accept());
  return { context, page, errors };
}

async function signIn(page, email) {
  await page.goto(`${BASE}/hub?emulators=1`, { waitUntil: 'load' });
  await page.fill('#hub-email', email);
  await page.fill('#hub-password', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-hub-dealer-name]', { timeout: 20000 });
}

const text = (page, sel = 'body') => page.locator(sel).innerText();
const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${ENGINE}-${name}.png`, fullPage: true });
};
/**
 * Nothing sticks out past the edge of the screen. Rows that are meant to be swiped
 * sideways (the section links and filter chips) are allowed to run on.
 */
const fits = (page) =>
  page.evaluate(() => {
    const width = window.innerWidth;
    if (document.documentElement.scrollWidth > width + 1) return false;
    const swipeable = (el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return true;
      }
      return false;
    };
    return ![...document.querySelectorAll('main *')].some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > width + 1 || r.left < -1) && !swipeable(el) && !el.classList.contains('sr-only');
    });
  });

/** Waits (up to 8 seconds) for something to become true; the screen updates a moment after a tap. */
async function until(fn) {
  const end = Date.now() + 8000;
  for (;;) {
    let value = false;
    try {
      value = await fn();
    } catch {
      // not ready yet
    }
    if (value || Date.now() > end) return !!value;
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function step(name, fn) {
  console.log(`\n— ${name}`);
  try {
    await fn();
  } catch (e) {
    check(`${name}: ran without an error`, false, String(e).split('\n')[0].slice(0, 220));
  }
}

// ---------------------------------------------------------------- 1. Stock
await step('Stock: add a car with lookup and photos, edit, sell, plan limit', async () => {
  const { context, page, errors } = await open(375);
  await signIn(page, 'demo@example.test');
  await page.waitForSelector('a[href="/hub/stock"]');
  check('dealer login shows its own name', /Demo Motors Hub/i.test(await text(page, '[data-hub-dealer-name]')), await text(page, '[data-hub-dealer-name]'));
  await page.click('a[href="/hub/stock"]');
  await page.waitForSelector('[data-vehicle]');
  check('stock list shows the plan count', /13 of 15 on sale/.test(await text(page, '[data-stock-count]')), await text(page, '[data-stock-count]'));
  check('warning appears near the limit', /2 places left/.test(await text(page, '[data-limit-warning]')));
  check('drafts are not counted as on sale', (await page.locator('[data-vehicle]').count()) === 13);

  // Add with registration lookup
  await page.click('[data-add-vehicle]');
  await page.waitForSelector('[data-stock-editor]');
  await page.fill('input[name=registration]', 'lb15 wma');
  await page.click('[data-reg-lookup]');
  await page.waitForSelector('[data-lookup-note]');
  const val = (name) => page.inputValue(`[name=${name}]`);
  check('lookup fills make', (await val('make')) === 'Mini', await val('make'));
  check('lookup fills model', (await val('model')) === 'Countryman', await val('model'));
  check('lookup fills year', (await val('year')) === '2015');
  check('lookup fills fuel', (await val('fuelType')) === 'Diesel', await val('fuelType'));
  check('lookup fills colour', (await val('colour')) === 'Green');
  check('lookup fills engine', (await val('engineSize')) === '2', await val('engineSize'));
  check('lookup fills MOT date', (await val('motExpiry')) === '2026-07-20', await val('motExpiry'));

  await page.fill('input[name=price]', '8995');
  await page.fill('input[name=mileage]', '86812');
  await page.selectOption('[name=transmission]', 'Automatic');
  await page.selectOption('[name=bodyType]', 'SUV');
  await page.fill('input[name=previousOwners]', '2');
  await page.fill('textarea[name=description]', 'Test description.');
  await page.fill('textarea[name=features]', 'Heated seats\nParking sensors\n\nSat nav');

  // Photos: three at once, reorder, choose the main one
  await page.setInputFiles('[data-photo-input]', [photo('red.png', [200, 30, 30]), photo('green.png', [30, 160, 60]), photo('blue.png', [30, 60, 200])]);
  await page.waitForFunction(() => document.querySelectorAll('[data-photo]').length === 3 && /Add photos/.test(document.querySelector('[data-add-photos]').textContent), null, { timeout: 30000 });
  const srcs = () => page.locator('[data-photo] img').evaluateAll((els) => els.map((e) => e.getAttribute('src')));
  const before = await srcs();
  check('three photos uploaded', before.length === 3 && before.every((s) => /^http/.test(s)));
  const size = await page.locator('[data-photo] img').first().evaluate(async (img) => {
    if (!img.complete) await new Promise((r) => (img.onload = r));
    return [img.naturalWidth, img.naturalHeight];
  });
  check('photos are shrunk for the web', size[0] === 1600 && size[1] === 1200, size.join('x'));
  await page.locator('[data-photo]').nth(2).getByRole('button', { name: /main photo/ }).click();
  check('"Main" moves a photo to the front', await until(async () => (await srcs()).join() === [before[2], before[0], before[1]].join()));
  await page.locator('[data-photo]').nth(1).getByRole('button', { name: /later/ }).click();
  check('arrows reorder photos', await until(async () => (await srcs()).join() === [before[2], before[1], before[0]].join()));
  check('editor fits a 375px phone', await fits(page));
  await shot(page, 'stock-editor-375');

  await page.click('[data-save]');
  await page.waitForSelector('[data-notice]');
  check('saved and back on the list', /Mini Countryman saved/.test(await text(page, '[data-notice]')));
  check('count goes up', await until(async () => /14 of 15 on sale/.test(await text(page, '[data-stock-count]'))));
  const row = page.locator('[data-vehicle]', { hasText: 'Mini Countryman' });
  check('new car shows its main photo', (await row.locator('img').getAttribute('src')) === before[2]);
  await shot(page, 'stock-list-375');

  // Change the price
  await row.locator('[data-edit]').click();
  await page.waitForSelector('[data-stock-editor]');
  check('extra fields were kept', (await val('transmission')) === 'Automatic' && (await val('bodyType')) === 'SUV' && (await val('previousOwners')) === '2');
  check('features kept, blank lines dropped', (await val('features')) === 'Heated seats\nParking sensors\nSat nav', JSON.stringify(await val('features')));
  await page.fill('input[name=price]', '8495');
  await page.click('[data-save]');
  await page.waitForSelector('[data-notice]');
  check('price change shows in the list', await until(async () => /£8,495/.test(await page.locator('[data-vehicle]', { hasText: 'Mini Countryman' }).innerText())));

  // One-tap sold, and undo
  await page.locator('[data-vehicle]', { hasText: 'Mini Countryman' }).locator('[data-mark-sold]').click();
  await page.waitForFunction(() => /13 of 15/.test(document.querySelector('[data-stock-count]')?.textContent ?? ''));
  check('one tap marks a car as sold', /marked as sold/.test(await text(page, '[data-notice]')));
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(() => /14 of 15/.test(document.querySelector('[data-stock-count]')?.textContent ?? ''));
  check('undo puts it back on sale', true);

  // Reach the limit
  await page.click('[data-add-vehicle]');
  await page.fill('input[name=make]', 'Testmake');
  await page.fill('input[name=model]', 'Fifteenth');
  await page.click('[data-save]');
  await page.waitForFunction(() => /15 of 15/.test(document.querySelector('[data-stock-count]')?.textContent ?? ''));
  check('at the limit the warning says so', /reached the 15 vehicles/.test(await text(page, '[data-limit-warning]')));
  await page.click('[data-add-vehicle]');
  await page.fill('input[name=make]', 'Testmake');
  await page.fill('input[name=model]', 'Sixteenth');
  check('past the limit a new car starts as a draft', (await page.getByRole('radio', { name: /Draft/ }).getAttribute('aria-checked')) === 'true');
  await page.getByRole('radio', { name: 'On sale' }).click();
  await until(async () => (await page.getByRole('radio', { name: 'On sale' }).getAttribute('aria-checked')) === 'true');
  await page.click('[data-save]');
  await page.waitForSelector('[data-form-error]');
  check('past the limit a car cannot go on sale', /allows 15 vehicles/.test(await text(page, '[data-form-error]')));
  await page.getByRole('radio', { name: /Draft/ }).click();
  await until(async () => (await page.getByRole('radio', { name: /Draft/ }).getAttribute('aria-checked')) === 'true');
  await page.click('[data-save]');
  await page.waitForSelector('[data-notice]');
  check('it can still be saved as a draft', /15 of 15/.test(await text(page, '[data-stock-count]')));
  await page.getByRole('button', { name: /^Drafts/ }).click();
  await page.locator('[data-vehicle]', { hasText: 'Sixteenth' }).locator('[data-put-on-sale]').click();
  await page.waitForSelector('[data-error]');
  check('a draft cannot be put on sale past the limit', /allows 15 vehicles/.test(await text(page, '[data-error]')));

  // Remove a photo, then delete a car
  await page.getByRole('button', { name: /^On sale/ }).click();
  await page.locator('[data-vehicle]', { hasText: 'Mini Countryman' }).locator('[data-edit]').click();
  await page.waitForSelector('[data-photo]');
  await page.locator('[data-photo]').nth(2).getByRole('button', { name: /Remove photo/ }).click();
  await until(async () => (await page.locator('[data-photo]').count()) === 2);
  await page.click('[data-save]');
  await page.waitForSelector('[data-notice]');
  await page.locator('[data-vehicle]', { hasText: 'Mini Countryman' }).locator('[data-edit]').click();
  await page.waitForSelector('[data-photo]');
  check('a removed photo stays removed', (await page.locator('[data-photo]').count()) === 2);
  const status = (url) => page.evaluate(async (u) => (await fetch(u)).status, url);
  check('the removed photo file is deleted from storage', await until(async () => (await status(before[0])) === 404), String(await status(before[0])));
  await page.getByRole('button', { name: 'Cancel' }).first().click();
  await page.waitForSelector('[data-vehicle]');
  await page.locator('[data-vehicle]', { hasText: 'Fifteenth' }).locator('[data-edit]').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.waitForFunction(() => /14 of 15/.test(document.querySelector('[data-stock-count]')?.textContent ?? ''));
  check('delete removes a car after confirming', !/Fifteenth/.test(await text(page, '[aria-label=Vehicles]')));

  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 812 });
    await page.waitForTimeout(150);
    check(`stock list fits ${w}px`, await fits(page));
    if (w === 320 || w === 1280) await shot(page, `stock-list-${w}`);
    await page.click('[data-add-vehicle]');
    await page.waitForSelector('[data-stock-editor]');
    check(`stock editor fits ${w}px`, await fits(page));
    if (w === 320 || w === 1280) await shot(page, `stock-editor-${w}`);
    await page.getByRole('button', { name: 'Cancel' }).first().click();
    await page.waitForSelector('[data-add-vehicle]');
  }
  check('stock: no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
});

// ---------------------------------------------------------------- 2. Website settings
await step('Website: edit every setting, then see it on the public site', async () => {
  const { context, page, errors } = await open(375);
  await signIn(page, 'demo@example.test');
  await page.waitForSelector('a[href="/hub/site"]');
  await page.click('a[href="/hub/site"]');
  await page.waitForSelector('[data-site-form]');
  const fill = (name, value) => page.fill(`[data-site-form] [name=${name}]`, value);
  await fill('name', 'Demo Motors Leeds');
  await fill('tagline', 'Test strapline');
  await fill('phone', '01632 960777');
  await fill('whatsapp', '07700 900777');
  await fill('email', 'hello@example.test');
  await fill('line1', '7 Sample Street');
  await fill('town', 'Sampleton');
  await fill('postcode', 'SA1 1MP');
  await page.fill('[aria-label="Saturday opens"]', '10:00');
  await page.fill('[aria-label="Saturday closes"]', '16:00');
  await fill('facebook', 'https://facebook.com/example-test');
  await fill('homeHeadline', 'Test headline from the Hub');
  await fill('homeIntro', 'Test introduction from the Hub.');
  await fill('financeText', 'Test finance wording from the Hub.');
  await fill('warrantyText', 'Test warranty wording from the Hub.');
  await page.locator('[data-site-form] [name=brandColour]').evaluate((el) => {
    el.value = '#0f766e';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.setInputFiles('[data-logo-input]', photo('logo.png', [15, 118, 110]));
  await page.waitForSelector('[data-logo]', { timeout: 20000 });
  check('logo uploads', /^http/.test(await page.getAttribute('[data-logo]', 'src')));
  await page.click('[data-add-review]');
  await page.waitForSelector('[data-review]');
  const review = page.locator('[data-review]').first();
  await review.locator('input').nth(0).fill('Test Reviewer');
  await review.locator('textarea').fill('Test review text from the Hub.');
  check('website form fits a 375px phone', await fits(page));
  await shot(page, 'site-375');
  await page.click('[data-site-save]');
  await page.waitForSelector('[data-site-saved]', { timeout: 15000 });
  check('website settings save', true);
  check('header shows the new dealer name', await until(async () => /Demo Motors Leeds Hub/i.test(await text(page, '[data-hub-dealer-name]'))));
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 812 });
    await page.waitForTimeout(150);
    check(`website form fits ${w}px`, await fits(page));
    if (w === 320 || w === 1280) await shot(page, `site-${w}`);
  }
  check('website form: no page errors', errors.length === 0, errors.join(' | '));
  await context.close();

  // The public website for this dealer
  const pub = await open(375);
  const p = pub.page;
  await p.goto(`${BASE}/?dealer=demo-motors&emulators=1`, { waitUntil: 'load' });
  check('public: home headline comes from the Hub', await until(async () => /Test headline from the Hub/.test(await text(p, '[data-home-headline]'))));
  check('public: home introduction comes from the Hub', /Test introduction from the Hub/.test(await text(p, '[data-home-intro]')));
  check('public: dealer name in the header (as the logo\'s label on phones)', (await p.getAttribute('app-header [data-dealer-logo]', 'alt')) === 'Demo Motors Leeds');
  check('public: dealer logo in the header', /^http/.test((await p.getAttribute('app-header [data-dealer-logo]', 'src')) ?? ''));
  const hrefs = await p.locator('a').evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''));
  check('public: phone links use the dealer number', hrefs.includes('tel:01632960777') && !hrefs.some((h) => /01733563559/.test(h)));
  check('public: WhatsApp links use the dealer number', hrefs.some((h) => h.startsWith('https://wa.me/447700900777')) && !hrefs.some((h) => /447423374244/.test(h)));
  check('public: brand colour applied', (await p.evaluate(() => document.documentElement.style.getPropertyValue('--dl-brand-rgb'))).trim().length > 0);
  const footer = await text(p, 'app-footer');
  check('public: footer has the address and email', /7 Sample Street/.test(footer) && /Sampleton/.test(footer) && /hello@example\.test/.test(footer), footer.slice(0, 80));
  check('public: Reviews link appears once a review exists', hrefs.includes('/reviews'));
  check('public: home fits a 375px phone', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check('public: the menu button stays on screen at 375px', await p.evaluate(() => {
    const r = document.querySelector('app-header button[aria-label="Toggle menu"]')?.getBoundingClientRect();
    return !!r && r.right <= window.innerWidth + 1;
  }));
  await shot(p, 'public-home-375');

  await p.goto(`${BASE}/cars`, { waitUntil: 'load' });
  check('public: stock list shows the Hub vehicles', await until(async () => /Testmake/.test(await text(p, 'app-vehicles'))));
  const stock = await text(p, 'app-vehicles');
  check('public: drafts are not shown', !/Model 90/.test(stock));
  await p.goto(`${BASE}/finance`, { waitUntil: 'load' });
  check('public: finance wording comes from the Hub', await until(async () => /Test finance wording from the Hub/.test(await text(p, '[data-finance-text]'))));
  check('public: DriveLine\'s FCA statement is not shown for another dealer', !/FCA Registered Dealership/.test(await text(p, 'app-finance')));
  await p.goto(`${BASE}/warranty`, { waitUntil: 'load' });
  check('public: warranty wording comes from the Hub', await until(async () => /Test warranty wording from the Hub/.test(await text(p, '[data-warranty-text]'))));
  await p.goto(`${BASE}/reviews`, { waitUntil: 'load' });
  check('public: reviews come from the Hub', await until(async () => /Test review text from the Hub/.test(await text(p, 'app-reviews'))));

  // A customer enquiry lands with this dealer, not with DriveLine
  await p.goto(`${BASE}/contact`, { waitUntil: 'load' });
  await p.waitForSelector('form [name=firstName]');
  const form = p.locator('form', { has: p.locator('[name=firstName]') }).first();
  const type = async (sel, value) => {
    const el = form.locator(sel).first();
    if (await el.count()) await el.fill(value);
  };
  await type('[name=firstName], #firstName, [formcontrolname=firstName]', 'Hubtest');
  await type('[name=lastName], #lastName, [formcontrolname=lastName]', 'Customer');
  await type('[type=email]', 'hubtest@example.test');
  await type('[type=tel]', '07700 900555');
  await type('textarea', 'Test enquiry sent from the dealer website.');
  await form.locator('button[type=submit]').click();
  await p.waitForTimeout(2500);
  check('public: no page errors', pub.errors.length === 0, pub.errors.join(' | '));
  await pub.context.close();

  const again = await open(375);
  await signIn(again.page, 'demo@example.test');
  check('a website enquiry reaches that dealer\'s Hub', await until(async () => {
    await again.page.getByRole('tab', { name: /^All/ }).click();
    return /Hubtest Customer/.test(await text(again.page, '[aria-label=Enquiries]'));
  }));
  await again.context.close();
});

// ---------------------------------------------------------------- 3. Multi-dealer
await step('Multi-dealer: each login sees only its own dealer; SNA Tech sees all', async () => {
  const other = await open(375);
  await signIn(other.page, 'other@example.test');
  await other.page.waitForSelector('a[href="/hub/stock"]');
  check('second dealer sees its own name', /Other Autos Hub/i.test(await text(other.page, '[data-hub-dealer-name]')));
  await other.page.getByRole('tab', { name: /^All/ }).click();
  const leads = await text(other.page, '[aria-label=Enquiries]');
  check('second dealer sees only its own enquiries', /Other Customer/.test(leads) && !/Demo Customer|Hubtest|DriveLine Test/.test(leads), leads.replace(/\s+/g, ' ').slice(0, 80));
  check('dealer login has no Dealers screen or dealer switch', (await other.page.locator('a[href="/hub/dealers"], [data-hub-dealer-select]').count()) === 0);
  await other.page.click('a[href="/hub/stock"]');
  await other.page.waitForSelector('[data-vehicle]');
  check('second dealer sees only its own stock', (await other.page.locator('[data-vehicle]').count()) === 1 && /1 of 40 on sale · Forecourt plan/.test(await text(other.page, '[data-stock-count]')), await text(other.page, '[data-stock-count]'));
  await other.page.goto(`${BASE}/hub/dealers`, { waitUntil: 'load' });
  check('Dealers screen refuses a dealer login', await until(async () => /SNA Tech only/.test(await text(other.page, 'app-hub-dealers'))));
  await other.context.close();

  const dl = await open(375);
  await signIn(dl.page, 'driveline@example.test');
  await dl.page.waitForSelector('[aria-label=Enquiries] li');
  await dl.page.getByRole('tab', { name: /^All/ }).click();
  const dlLeads = await text(dl.page, '[aria-label=Enquiries]');
  check('DriveLine staff still see DriveLine enquiries only', /DriveLine Test Customer/.test(dlLeads) && !/Demo Customer|Other Customer/.test(dlLeads), dlLeads.replace(/\s+/g, ' ').slice(0, 80));
  check('DriveLine staff see the Hub as before (no new sections until set up)', (await dl.page.locator('[data-hub-nav]').count()) === 0);
  check('DriveLine keeps its Visitors section', (await dl.page.getByRole('button', { name: 'Visitors' }).count()) === 1);
  await dl.context.close();

  const su = await open(1280);
  const sp = su.page;
  await signIn(sp, 'super@example.test');
  await sp.waitForSelector('[data-hub-dealer-select]');
  check('SNA Tech login has the dealer switch and Dealers screen', (await sp.locator('a[href="/hub/dealers"]').count()) === 1);
  await sp.selectOption('[data-hub-dealer-select]', 'other-autos');
  check('SNA Tech can open a dealer', await until(async () => /Other Autos Hub/i.test(await text(sp, '[data-hub-dealer-name]'))));
  check('SNA Tech sees that dealer\'s enquiries', await until(async () => {
    await sp.getByRole('tab', { name: /^All/ }).click();
    return /Other Customer/.test(await text(sp, '[aria-label=Enquiries]'));
  }));
  await sp.click('a[href="/hub/site"]');
  await sp.waitForSelector('[data-site-form]');
  await sp.fill('[data-site-form] [name=tagline]', 'Edited by SNA Tech');
  await sp.click('[data-site-save]');
  await sp.waitForSelector('[data-site-saved]');
  check('SNA Tech can edit a dealer\'s website for them', true);

  await sp.click('a[href="/hub/dealers"]');
  await sp.waitForSelector('[data-dealer]');
  check('Dealers screen lists every dealer', (await sp.locator('[data-dealer]').count()) === 2);
  await sp.fill('[data-new-dealer] [name=name]', 'Third Test Cars');
  await sp.fill('[data-new-dealer] [name=id]', 'third-test');
  await sp.click('[data-new-dealer] button[type=submit]');
  check('SNA Tech can add a dealer', await until(async () => (await sp.locator('[data-dealer]').count()) === 3));
  const third = sp.locator('[data-dealer]', { hasText: 'third-test' });
  await third.locator('select').selectOption('forecourt');
  await third.locator('input').fill('third.example.test, www.third.example.test');
  await third.locator('[data-save-dealer]').click();
  await sp.waitForSelector('[data-dealers-message]');
  await third.locator('[data-open-dealer]').click();
  await sp.waitForSelector('[data-stock-count]');
  check('plan set by SNA Tech takes effect', /0 of 40 on sale · Forecourt plan/.test(await text(sp, '[data-stock-count]')), await text(sp, '[data-stock-count]'));
  for (const w of [320, 1280]) {
    await sp.setViewportSize({ width: w, height: 812 });
    await sp.goto(`${BASE}/hub/dealers`, { waitUntil: 'load' });
    await sp.waitForSelector('[data-dealer]');
    check(`Dealers screen fits ${w}px`, await fits(sp));
    await shot(sp, `dealers-${w}`);
  }
  check('SNA Tech: no page errors', su.errors.length === 0, su.errors.join(' | '));
  await su.context.close();
});

// ---------------------------------------------------------------- 4. Help
await step('Help page and phone layout', async () => {
  const { context, page, errors } = await open(320);
  await signIn(page, 'demo@example.test');
  await page.waitForSelector('a[href="/hub/help"]');
  check('enquiries screen fits 320px', await fits(page));
  await shot(page, 'enquiries-320');
  await page.click('a[href="/hub/help"]');
  await page.waitForSelector('details');
  const help = await text(page, 'app-hub-help');
  for (const topic of ['Add a car', 'Change a price', 'Mark a car as sold', 'Change your website details']) {
    check(`help covers: ${topic}`, help.includes(topic));
  }
  check('help has no SNA Tech section for a dealer', !/set up a new dealer/.test(help));
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 812 });
    await page.waitForTimeout(150);
    check(`help fits ${w}px`, await fits(page));
  }
  await shot(page, 'help-320');
  await page.getByRole('button', { name: 'Sign out' }).click();
  check('signing out returns to the sign-in form', await until(async () => (await page.locator('#hub-email').count()) === 1));
  await page.goto(`${BASE}/hub/stock`, { waitUntil: 'load' });
  check('Stock is not reachable when signed out', await until(async () => (await page.locator('#hub-email').count()) === 1 && (await page.locator('[data-vehicle]').count()) === 0));
  check('help: no page errors', errors.length === 0, errors.join(' | '));
  await context.close();
});

await browser.close();
console.log(`\n${passed} passed, ${failed} failed (${ENGINE})`);
process.exit(failed ? 1 : 0);
