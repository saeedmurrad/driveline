import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

const NAV = [
  ['Cars', '/cars'],
  ['Vans', '/vans'],
  ['Finance', '/finance'],
  ['Warranty', '/warranty'],
  ['Sell Your Car', '/sell-your-car'],
  ['MOT Check', '/mot-check'],
  ['Reviews', '/reviews'],
  ['Contact', '/contact'],
] as const;

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });

test('GEN-02 Header links open the right pages', { tag: tagsFor('GEN-02') }, async ({ page, site }) => {
  await site.go('/');
  const header = page.locator('header').first();
  for (const [label, path] of NAV) {
    await test.step(`Click ${label}`, async () => {
      await header.getByRole('link', { name: label, exact: true }).first().click();
      await expect(page, `${label} opens ${path}`).toHaveURL(new RegExp(`${path}$`));
      await expect(page.locator('h1').first(), `${label}: the page has a heading`).toBeVisible();
      expect(await page.evaluate(() => window.scrollY), `${label}: opens at the top`).toBeLessThan(50);
    });
  }
  await test.step('Click the DriveLine logo', async () => {
    await header.locator('a[href="/"]').first().click();
    await expect(page, 'The logo goes home').toHaveURL(/\/$/);
  });
});

test('GEN-03 Phone menu opens, scrolls and closes', { tag: tagsFor('GEN-03') }, async ({ page, site }) => {
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 560 },
    { width: 844, height: 390 },
  ]) {
    await test.step(`Screen ${size.width} × ${size.height}`, async () => {
      await page.setViewportSize(size);
      await site.go('/');
      const toggle = page.getByRole('button', { name: 'Toggle menu' });
      if (!(await toggle.isVisible())) {
        note(`${size.width} × ${size.height}: the full header shows, no menu button needed`);
        return;
      }
      for (const [label, path] of NAV) {
        await toggle.click();
        const link = page.locator('.mobile-drawer').getByRole('link', { name: label, exact: true });
        await link.scrollIntoViewIfNeeded();
        await expect(link, `${label} can be reached in the menu`).toBeInViewport();
        await link.click();
        await expect(page, `${label} opens ${path}`).toHaveURL(new RegExp(`${path}$`));
        await expect(page.locator('.mobile-drawer'), 'The menu closes after a tap').toBeHidden();
      }
      await toggle.click();
      await expect(page.locator('.mobile-drawer')).toBeVisible();
      await toggle.click();
      await expect(page.locator('.mobile-drawer'), 'The menu button closes it again').toBeHidden();
    });
  }
});

test('GEN-04 Call and WhatsApp buttons in the header', { tag: tagsFor('GEN-04') }, async ({ page, site }) => {
  await site.go('/');
  const header = page.locator('header').first();
  const call = header.locator('a[href^="tel:"]').filter({ visible: true }).first();
  await expect(call, 'Call goes to 01733 563559').toHaveAttribute('href', 'tel:+441733563559');
  const wa = header.getByRole('link', { name: 'Chat on WhatsApp' }).filter({ visible: true }).first();
  await expect(wa, 'WhatsApp goes to 07423 374244').toHaveAttribute('href', /wa\.me\/447423374244/);
  await expect(wa, 'WhatsApp opens in a new tab').toHaveAttribute('target', '_blank');
});

test('GEN-05 Footer links work', { tag: tagsFor('GEN-05') }, async ({ page, site, request }) => {
  await site.go('/');
  const links = page.locator('footer a[href^="/"]');
  const hrefs = [...new Set(await links.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? '')))];
  note(`Footer links: ${hrefs.join(', ')}`);
  for (const want of ['/cars', '/vans', '/finance', '/warranty', '/sell-your-car', '/mot-check', '/reviews', '/part-exchange', '/delivery', '/faq']) {
    expect(hrefs, `The footer links to ${want}`).toContain(want);
  }
  for (const href of hrefs) {
    await test.step(`Open ${href}`, async () => {
      await site.go(href);
      await expect(page.locator('h1').first(), `${href} has a heading`).toBeVisible();
      expect((await site.text()).length, `${href} is not empty`).toBeGreaterThan(300);
    });
  }
  expect((await request.get('/sitemap.xml')).ok(), 'The sitemap opens').toBe(true);
});

test('GEN-06 Footer contact details and opening hours are correct', { tag: tagsFor('GEN-06') }, async ({ page, site }) => {
  await site.go('/');
  const footer = page.locator('footer');
  const text = (await footer.innerText()).replace(/\s+/g, ' ');
  for (const bit of ['Vision House', '193 Fengate', 'Peterborough', 'PE1 5BH']) expect(text, `Address has ${bit}`).toContain(bit);
  await expect(footer.locator('a[href="tel:+441733563559"]').first(), '01733 563559 opens the dialer').toBeAttached();
  await expect(footer.locator('a[href^="tel:"][href*="7423374244"]').first(), '07423 374244 opens the dialer').toBeAttached();
  await expect(footer.locator('a[href^="mailto:sales@drivelinecarsales.co.uk"]').first(), 'The email link').toBeAttached();
  const hours = (await footer.locator('h3:has-text("Opening hours") + ul').innerText()).replace(/\s+/g, ' ');
  note(`Footer hours: ${hours}`);
  expect(hours, 'Weekdays and Saturday 09:00–18:00').toMatch(/09:00\s*–\s*18:00/);
  expect(hours, 'Sunday 10:00–16:00').toMatch(/Sun\w*\s*10:00\s*–\s*16:00/);
  await site.go('/contact');
  const contact = (await site.text()).replace(/\s+/g, ' ');
  for (const bit of ['193 Fengate', 'PE1 5BH', '01733 563559']) expect(contact, `The Contact page shows ${bit} too`).toContain(bit);
});

test('GEN-07 Cookie notice on a first visit', { tag: tagsFor('GEN-07') }, async ({ page, context, site, baseURL }) => {
  await context.addCookies([{ name: 'dl_first_visit', value: '1', url: baseURL! }]);
  await site.go('/');
  const notice = page.getByRole('region', { name: 'Cookies' });
  await expect(notice, 'The notice shows on a first visit').toBeVisible();
  await expect(notice, 'It says there are no tracking or advertising cookies').toContainText(/No tracking or advertising cookies/i);
  await notice.getByRole('link', { name: 'Cookie Policy' }).click();
  await expect(page, 'Cookie Policy opens').toHaveURL(/cookie-policy/);
  await page.goBack();
  await page.getByRole('region', { name: 'Cookies' }).getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('region', { name: 'Cookies' }), 'OK hides it').toBeHidden();
  for (const path of ['/', '/cars', '/contact']) {
    await site.go(path);
    await expect(page.getByRole('region', { name: 'Cookies' }), `It stays gone on ${path}`).toBeHidden();
  }
});

test('GEN-08 No tracking cookies are set', { tag: tagsFor('GEN-08') }, async ({ page, context, site }) => {
  for (const path of ['/', '/vehicle/10475', '/contact']) await site.go(path);
  const cookies = await context.cookies();
  note(`Cookies after three pages: ${cookies.map((c) => `${c.name} (${c.domain})`).join(', ') || 'none'}`);
  const tracking = cookies.filter((c) => /^(_ga|_gid|_fbp|_gcl|__utm|IDE|_uet|_hj)/i.test(c.name));
  expect(tracking, 'No advertising or tracking cookies').toEqual([]);
});

test('GEN-09 Dark mode switch', { tag: tagsFor('GEN-09') }, async ({ page, site }) => {
  await site.go('/');
  const html = page.locator('html');
  await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
  const toDark = page.getByRole('button', { name: 'Switch to dark mode' }).filter({ visible: true });
  if (await toDark.count()) await toDark.first().click();
  else {
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    await page.locator('.mobile-drawer').getByRole('button', { name: 'Switch to dark mode' }).click();
  }
  await expect(html, 'The whole site turns dark').toHaveClass(/(^|\s)dark(\s|$)/);
  for (const path of ['/cars', '/finance', '/contact']) {
    await site.go(path);
    await expect(html, `Still dark on ${path}`).toHaveClass(/(^|\s)dark(\s|$)/);
  }
  await page.reload();
  await expect(html, 'Still dark after reloading').toHaveClass(/(^|\s)dark(\s|$)/);
  const toLight = page.getByRole('button', { name: 'Switch to light mode' }).filter({ visible: true });
  if (await toLight.count()) await toLight.first().click();
  else {
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    await page.locator('.mobile-drawer').getByRole('button', { name: 'Switch to light mode' }).click();
  }
  await expect(html, 'Back to light mode').not.toHaveClass(/(^|\s)dark(\s|$)/);
});

test('GEN-11 Visitors always get the Prestige design', { tag: tagsFor('GEN-11') }, async ({ page, site }) => {
  await site.go('/');
  await expect(page.getByRole('button', { name: 'Change website theme' }), 'No theme menu in the header').toBeHidden();
  await page.evaluate(() => localStorage.setItem('dlTheme', 'forecourt'));
  await page.reload();
  await expect(page.locator('app-prestige-home'), 'Still the Prestige home page').toBeVisible();
  await expect(page.locator('app-forecourt-home'), 'Not the Forecourt design').toHaveCount(0);
});

test('GEN-12 Unknown address does not break', { tag: tagsFor('GEN-12') }, async ({ page, site }) => {
  await site.go('/this-page-does-not-exist');
  await expect(page.locator('header').first(), 'The header shows').toBeVisible();
  await expect(page.locator('footer'), 'The footer shows').toBeAttached();
  expect((await site.text()).length, 'Not a blank page').toBeGreaterThan(300);
});

test('GEN-13 Back and forward buttons', { tag: tagsFor('GEN-13') }, async ({ page, site }) => {
  await site.go('/');
  await site.go('/cars?make=Audi');
  await expect(page, 'The filter is in the address').toHaveURL(/make=Audi/);
  const firstCar = page.locator('app-vehicle-card a[href^="/vehicle/"]').first();
  await firstCar.click();
  await expect(page).toHaveURL(/\/vehicle\//);
  await page.goBack();
  await expect(page, 'Back returns to the list with the filter').toHaveURL(/\/cars\?.*make=Audi/);
  await expect(page.locator('app-vehicle-card').first()).toBeVisible();
  // the list may still be applying the filter for a moment after it appears
  await expect
    .poll(async () => (await page.locator('app-vehicle-card').allInnerTexts()).every((t) => /audi/i.test(t)), { message: 'Only Audis after going back', timeout: 5_000 })
    .toBe(true);
  await page.goBack();
  await expect(page, 'Back again returns home').toHaveURL(/\/$/);
  await page.goForward();
  await expect(page, 'Forward goes to the list again').toHaveURL(/\/cars/);
  expect((await site.text()).length).toBeGreaterThan(300);
});

test('GEN-14 No errors in the browser console', { tag: tagsFor('GEN-14') }, async ({ page, site, logs }) => {
  const mixed: string[] = [];
  page.on('console', (m) => {
    if (/mixed content/i.test(m.text())) mixed.push(m.text());
  });
  for (const path of ['/', '/cars', '/vehicle/10475', '/finance', '/contact', '/mot-check']) {
    await site.go(path);
    await page.waitForTimeout(1500);
  }
  note(`Console errors: ${logs.errors.length}; page errors: ${logs.crashes.length}`);
  expect(logs.crashes, 'No page errors').toEqual([]);
  expect(logs.errors, 'No red errors in the console').toEqual([]);
  expect(mixed, 'No mixed-content warnings').toEqual([]);
});
