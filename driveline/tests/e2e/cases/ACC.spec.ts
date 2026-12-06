import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import type { Page } from '@playwright/test';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

/** What has focus, whether it is on screen, and whether a focus ring is drawn. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== 'none' && s.boxShadow !== '');
    const name = (el.getAttribute('aria-label') || el.innerText || (el as HTMLInputElement).name || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 40);
    return { name, tag: el.tagName, ring, visible: r.width > 0 && r.height > 0 && s.visibility !== 'hidden' };
  });

/** Safari moves through every control with Option+Tab (plain Tab skips buttons and links by default). */
const TAB = (page: Page) => (page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab');

async function tabThrough(page: Page, presses: number) {
  const seen: NonNullable<Awaited<ReturnType<typeof focused>>>[] = [];
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(TAB(page));
    const f = await focused(page);
    if (f) seen.push(f);
  }
  return seen;
}

test('ACC-01 Keyboard only', { tag: tagsFor('ACC-01') }, async ({ page, site }) => {
  test.skip(isPhone(page), 'Keyboard case: desktop browsers');
  // Home: every stop is on screen with a focus ring
  await site.go('/');
  const home = await tabThrough(page, 30);
  const noRing = home.filter((f) => !f.ring).map((f) => f.name);
  const hidden = home.filter((f) => !f.visible).map((f) => f.name);
  note(`Home, first 30 Tab stops: ${home.map((f) => f.name).join(' › ')}`);
  expect(home.length, 'Tab moves through the page').toBeGreaterThan(20);
  expect(noRing, 'Every stop shows a focus ring').toEqual([]);
  expect(hidden, 'No stop is invisible').toEqual([]);

  // Stock list: a filter can be used from the keyboard (pick a make, Tab to Search, Enter)
  await site.go('/cars');
  const w = page.locator('app-search-widget').first();
  const make = w.getByLabel('Make', { exact: true });
  await make.focus();
  await make.selectOption('Audi'); // a select keeps focus while the keyboard picks; the choice is what matters
  const search = w.getByRole('button', { name: /Search Vehicles/ });
  for (let i = 0; i < 15 && !(await search.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press(TAB(page));
  await expect(search, 'Tab reaches the Search button').toBeFocused();
  await page.keyboard.press(`Shift+${TAB(page)}`);
  await expect(search, 'Shift+Tab goes back').not.toBeFocused();
  await page.keyboard.press(TAB(page));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/make=Audi/);
  await expect(page.locator('app-vehicle-card').first()).toContainText(/Audi/i);

  // Car page: photo viewer and test-drive pop-up open with Enter, close with Esc, focus goes back
  await site.go('/vehicle/10475');
  for (const [opener, dialog] of [
    [page.getByRole('button', { name: /^Open photo 1 of/ }), page.getByRole('dialog', { name: /photos$/ })],
    [page.locator('.price-card').getByRole('button', { name: 'Book a test drive', exact: true }), page.getByRole('dialog').filter({ has: page.locator('#vr-first') })],
  ] as const) {
    await opener.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role=dialog]')), { message: 'Focus moves into the pop-up' }).toBe(true);
    const trap = await tabThrough(page, 25);
    const leaked = await page.evaluate(() => !document.activeElement?.closest('[role=dialog]'));
    expect(leaked, 'Tab stays inside the pop-up').toBe(false);
    expect(trap.filter((f) => !f.ring).map((f) => f.name), 'Focus rings inside the pop-up').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener, 'Focus returns to the button that opened it').toBeFocused();
  }
  note('Car page: photo viewer and test-drive pop-up open with Enter, keep Tab inside, close with Esc and hand focus back');
});

test('ACC-02 Screen reader', { tag: tagsFor('ACC-02') }, async ({ page, site }) => {
  // What VoiceOver reads is the accessibility tree: headings, names of buttons, alerts.
  await site.go('/vehicle/10475');
  const levels = await page.locator('main :is(h1,h2,h3,h4,h5,h6)').evaluateAll((hs) => hs.filter((h) => (h as HTMLElement).offsetParent !== null || h.classList.contains('sr-only')).map((h) => Number(h.tagName[1])));
  const jumps = levels.filter((l, i) => i > 0 && l > levels[i - 1] + 1);
  note(`Car page heading levels: ${levels.join(' ')}`);
  expect(levels[0], 'Starts with the h1').toBe(1);
  expect(jumps, 'No skipped heading levels').toEqual([]);
  const unnamed = await page.locator('button:visible, a:visible').evaluateAll((els) => els.filter((e) => !(e.getAttribute('aria-label') || (e as HTMLElement).innerText.trim() || e.getAttribute('title') || e.querySelector('img[alt]:not([alt=""])'))).map((e) => e.outerHTML.slice(0, 80)));
  expect(unnamed, 'Every button and link has a name').toEqual([]);
  await page.getByRole('button', { name: /^Open photo 1 of/ }).click();
  const viewer = page.getByRole('dialog', { name: /photos$/ });
  for (const n of ['Next photo', 'Previous photo', 'Close photos']) await expect(viewer.getByRole('button', { name: n }), `"${n}" is read out`).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.price-card').getByRole('button', { name: 'Book a test drive', exact: true }).click();
  const dlg = page.getByRole('dialog').filter({ has: page.locator('#vr-first') });
  await expect(dlg, 'The pop-up has a name').toHaveAttribute('aria-labelledby', /\S/);
  await dlg.locator('button[type=submit]').click();
  const alert = page.getByRole('alert').filter({ hasText: /\S/ }).first();
  await expect(alert, 'The form error is in an alert, so it is read out').toBeVisible();
  note(`Viewer buttons named; test-drive error read out: "${(await alert.innerText()).trim()}"`);
});

test('ACC-03 Reduced motion', { tag: tagsFor('ACC-03') }, async ({ page, site }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await site.go('/');
  await page.waitForTimeout(600);
  const moving = await page.evaluate(() =>
    document.getAnimations().filter((a) => {
      const t = a.effect?.getComputedTiming();
      return a.playState === 'running' && t && (t.iterations === Infinity || Number(t.duration) > 50);
    }).length,
  );
  const hero = page.locator('.pf-hero-copy h1');
  await expect(hero).toBeVisible();
  const op = await hero.evaluate((el) => getComputedStyle(el.querySelector('.pf-w') ?? el).opacity);
  for (const y of [800, 1600, 2400, 3200]) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(200);
  }
  const hiddenReveal = await page.locator('[appReveal], [data-reveal]').evaluateAll((els) => els.filter((e) => parseFloat(getComputedStyle(e).opacity) < 0.99).length);
  note(`Running animations: ${moving}; hero opacity ${op}; content still hidden after scrolling: ${hiddenReveal}`);
  expect(moving, 'Nothing keeps moving').toBe(0);
  expect(Number(op), 'Hero words visible').toBe(1);
  expect(hiddenReveal, 'All content visible').toBe(0);
});

test('ACC-04 Zoom to 200%', { tag: tagsFor('ACC-04') }, async ({ page, site }) => {
  test.skip(isPhone(page), 'Browser zoom: desktop');
  test.setTimeout(360_000); // three long pages walked one screen at a time
  // 200% zoom on a 1366px screen lays the page out at 683 CSS pixels
  await page.setViewportSize({ width: 683, height: 384 });
  const out: string[] = [];
  for (const p of ['/', '/cars', '/vehicle/10475']) {
    await site.go(p);
    // Walk down the page; at each step check what is on screen once it has settled (slide-ins included)
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    const r = { wide: 0, cut: [] as string[] };
    for (let y = 0; y < h; y += 360) {
      await page.evaluate((v) => window.scrollTo(0, v), y);
      await page.waitForTimeout(250);
      // let slide-ins that just started finish (up to 2.5s), so they are judged where they land
      await page
        .waitForFunction(() => !document.getAnimations().some((x) => x.playState === 'running' && x.effect?.getComputedTiming().iterations !== Infinity), null, { timeout: 2500 })
        .catch(() => undefined);
      const step = await page.evaluate(() => {
        const inScroller = (e: Element) => {
          for (let a = e.parentElement; a; a = a.parentElement) {
            const o = getComputedStyle(a).overflowX;
            if ((o === 'auto' || o === 'scroll') && a.scrollWidth > a.clientWidth + 1) return true;
          }
          return false;
        };
        // still sliding in (the reveal effect): judge it once it has landed
        const moving = (e: Element) => {
          if (e.closest('.reveal-init:not(.reveal-visible)')) return true; // waiting to slide in (starts once more of it is on screen)
          for (let a: Element | null = e; a; a = a.parentElement) if (a.getAnimations().some((x) => x.playState === 'running' && x.effect?.getComputedTiming().iterations !== Infinity)) return true;
          return false;
        };
        const wide = document.documentElement.scrollWidth - innerWidth;
        const cut = [...document.querySelectorAll('main h1, main h2, main p, main a, main button')].filter((e) => {
          const b = e.getBoundingClientRect();
          const onScreen = b.bottom > 0 && b.top < innerHeight;
          return onScreen && b.width > 0 && (b.right > innerWidth + 1 || b.left < -1) && getComputedStyle(e).position !== 'fixed' && !inScroller(e) && !moving(e);
        }).map((e) => (e as HTMLElement).innerText.slice(0, 30));
        return { wide, cut };
      });
      r.wide = Math.max(r.wide, step.wide);
      for (const c of step.cut) if (!r.cut.includes(c)) r.cut.push(c);
    }
    out.push(`${p}: sideways ${r.wide}px, cut ${r.cut.length}`);
    expect(r.wide, `${p} has no sideways scroll`).toBeLessThanOrEqual(1);
    expect(r.cut, `${p}: nothing runs off the screen`).toEqual([]);
  }
  note(out.join(' | '));
});
