#!/usr/bin/env node
/**
 * Browser check for "the website's cars from SNA Hub": the built static site, in Chromium and
 * WebKit, against a LOCAL Firestore emulator holding test copies of the cars with a few changes.
 * Chrome is the one installed on this computer. The real switch stays off: on this computer `localStorage.hubStockEmulator` turns the check on.
 *
 *   DIST=<built site folder> firebase emulators:exec --only firestore --config firebase.alt-ports.json \
 *     --project driveline-car-sales "node scripts/stock-from-hub-browser.mjs"
 * (DIST defaults to dist/driveline/browser; it needs a 404.html, as the deploy makes one.)
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { currentCars } from './stock-from-hub.mjs';
import { emulatorHost, hubShape, newHubCar, putCars } from './lib/hub-stock-seed.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = process.env.DIST || 'dist/driveline/browser';
const PORT = Number(process.env.PORT || 4391);
const SITE = `http://localhost:${PORT}`;
const host = emulatorHost();
if (!existsSync(join(ROOT, DIST, '404.html'))) throw new Error(`${DIST}/404.html is missing (copy index.csr.html to it, as the deploy does).`);

let passed = 0;
const failed = [];
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ` (${detail})`}`);
}
const gbp = (n) => `£${n.toLocaleString('en-GB')}`;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

// Test copies: one price cut, one car sold 10 days ago (drops off), one new car added today
const current = currentCars();
const [a, d] = current.filter((x) => x.images.length && !x.status && !x.photosPending);
const cut = a.price - 750;
const N = newHubCar('20001', day(0));
await putCars([
  ...current.map(hubShape),
  { ...hubShape(a), price: cut, previousPrice: a.price, priceReducedAt: day(0) },
  { ...hubShape(d), status: 'sold', soldAt: day(-10) },
  N,
]);

const server = spawn(process.execPath, [join(ROOT, 'scripts/serve-dist.mjs')], { env: { ...process.env, DIST, PORT: String(PORT) }, stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(SITE)).ok) break; } catch { /* starting */ }
  await new Promise((ok) => setTimeout(ok, 100));
}

const price = (page) => page.locator('p.text-3xl').first();
try {
  // Chrome as installed on this computer (like the other browser tests here), and Safari's engine
  for (const [label, engine, options] of [['Chrome', chromium, { channel: 'chrome' }], ['WebKit', webkit, {}]]) {
    console.log(`\n${label}`);
    const browser = await engine.launch(options);
    try {
      // 1. Without this computer's test switch (as on the live site: open pages show the published
      //    list only, OPEN_PAGES_READ_HUB = false): the built page, and SNA Hub is never asked,
      //    neither the test database nor the real one
      {
        const ctx = await browser.newContext({ serviceWorkers: 'block' });
        const asked = [];
        ctx.on('request', (r) => { if (r.url().includes(host) || r.url().includes('firestore.googleapis.com')) asked.push(r.url()); });
        const page = await ctx.newPage();
        await page.goto(`${SITE}/vehicle/${a.id}/`, { waitUntil: 'load' });
        await page.waitForTimeout(2500);
        check('visitor\'s page: the published price shown', (await price(page).innerText()).includes(gbp(a.price)), await price(page).innerText());
        await page.goto(`${SITE}/cars/`, { waitUntil: 'load' });
        await page.waitForTimeout(1500);
        check('visitor\'s pages (car page, cars list): SNA Hub is never asked', asked.length === 0, asked[0]);
        await ctx.close();
      }
      // 2. Check on (this computer's test switch)
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      await ctx.addInitScript((h) => localStorage.setItem('hubStockEmulator', h), host);
      const errors = [];
      const asked = [];
      ctx.on('request', (r) => { if (r.url().includes(host)) asked.push(r.url()); });
      const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|firebasestorage/i.test(m.text())) errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(e.message));

      await page.goto(`${SITE}/vehicle/${a.id}/`, { waitUntil: 'load' });
      const seen = await price(page).filter({ hasText: gbp(cut) }).waitFor({ timeout: 10_000 }).then(() => true, () => false);
      check('price cut in SNA Hub shows on the open car page', seen, await price(page).innerText());
      check('…with the old price struck through', await page.locator('s', { hasText: gbp(a.price) }).first().isVisible().catch(() => false));
      check('…and the page title follows', (await page.title()).includes(`${a.make} ${a.model}`));
      check('SNA Hub asked once for the page', asked.length === 1, `${asked.length}`);

      await page.goto(`${SITE}/vehicle/${N.id}`, { waitUntil: 'load' });
      const shown = await page.locator('h1', { hasText: `${N.make} ${N.model}` }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
      check('a car added in SNA Hub (no built page yet) opens', shown);
      check('…with its price', (await price(page).innerText().catch(() => '')).includes(gbp(N.price)));
      check('…and no "Vehicle Not Found" on the way', !(await page.getByText('Vehicle Not Found').isVisible()));

      await page.goto(`${SITE}/vehicle/${d.id}/`, { waitUntil: 'load' });
      const gone = await page.getByText('Vehicle Not Found').waitFor({ timeout: 10_000 }).then(() => true, () => false);
      check('a car sold 10 days ago in SNA Hub leaves its built page', gone);

      await page.goto(`${SITE}/cars`, { waitUntil: 'load' });
      const listed = await page.getByText(`${N.make} ${N.model}`).first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
      check('the new car is in the cars list', listed);
      check('the sold car is not in the cars list', !(await page.locator(`a[href$="/vehicle/${d.id}"]`).count()));
      check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}

console.log(`\n${passed} passed, ${failed.length} failed`);
if (failed.length) {
  for (const f of failed) console.log(`  FAIL ${f}`);
  process.exit(1);
}
