import sharp from 'sharp';
import type { Page } from '@playwright/test';
import { test, expect, expectAi } from '../fixtures';
import { tagsFor } from '../cases';

const PLACES = [
  { name: 'top of the home page', path: '/', selector: '.pf-hero' },
  { name: 'road band with the car', path: '/', selector: '.pf-road' },
  { name: 'banner at the top of /cars', path: '/cars', selector: '.page-header' },
  { name: 'photo band on a car page', path: '/vehicle/10475', selector: 'app-vehicle-gallery' },
];

/** Brightness 0–255, weighted the way eyes see colour. Cream/sand is about 220–245, charcoal about 15–45. */
const brightness = (r: number, g: number, b: number) => Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);

/**
 * What the band itself is painted with: its CSS background colour and gradient colours, read from the band
 * (or the nearest parent that paints one). Photos, cards and text inside the band are not part of it; the
 * Claude screenshot check judges how the whole band looks. The screenshot's average brightness is kept too,
 * for information only (photos and dark cards pull it down).
 */
async function bandPaint(page: Page, selector: string) {
  const band = page.locator(selector).first();
  await band.waitFor({ state: 'visible', timeout: 15_000 });
  await band.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900); // let the reveal animations finish
  const paint = await band.evaluate((el) => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      const cs = getComputedStyle(node);
      const clear = cs.backgroundColor === 'transparent' || cs.backgroundColor === 'rgba(0, 0, 0, 0)';
      if (!clear || cs.backgroundImage !== 'none') {
        const name = node.tagName.toLowerCase() + [...node.classList].slice(0, 2).map((c) => `.${c}`).join('');
        const css = [clear ? '' : cs.backgroundColor, cs.backgroundImage === 'none' ? '' : cs.backgroundImage].join(' ').trim();
        return { on: name, css };
      }
    }
    return { on: '(nothing painted)', css: '' };
  });
  const levels = [...paint.css.matchAll(/rgba?\(([^)]+)\)/g)]
    .map((m) => m[1].split(/[\s,/]+/).filter(Boolean).map(Number))
    .filter((c) => c.length < 4 || c[3] > 0)
    .map(([r, g, b]) => brightness(r, g, b));
  const { channels } = await sharp(await band.screenshot({ type: 'jpeg', quality: 70 })).stats();
  return {
    ...paint,
    colours: levels.length,
    darkest: levels.length ? Math.min(...levels) : NaN,
    lightest: levels.length ? Math.max(...levels) : NaN,
    average: brightness(channels[0].mean, channels[1].mean, channels[2].mean),
  };
}

const short = (css: string) => (css.length > 170 ? `${css.slice(0, 170)}…` : css);

test('GEN-10 Light mode looks clearly light', { tag: tagsFor('GEN-10') }, async ({ page, site, ai }) => {
  await test.step('1. In light mode, look at the top of the home page, the road band, the /cars banner and the car page photo band', async () => {
    for (const p of PLACES) {
      await site.go(p.path);
      await expect(page.locator('html'), 'The page is in light mode').not.toHaveClass(/(^|\s)dark(\s|$)/);
      const seen = await bandPaint(page, p.selector);
      test.info().annotations.push({
        type: 'measured',
        description: `Light mode, ${p.name}: painted ${short(seen.css)} (on ${seen.on}); darkest colour ${seen.darkest}/255; screenshot average ${seen.average}/255`,
      });
      expect.soft(seen.colours, `Light mode: the ${p.name} has a background colour that can be read`).toBeGreaterThan(0);
      expect.soft(seen.darkest, `Light mode: the ${p.name} is painted cream or sand (${short(seen.css)})`).toBeGreaterThanOrEqual(160);
      const verdict = await ai(
        `Is the ${p.name} in this screenshot a light band (cream, sand or off-white background) rather than a dark one (charcoal or black)? Judge the band's own background; photos and small cards inside it do not count.`,
        { locator: page.locator(p.selector).first() },
      );
      expectAi(verdict, `the ${p.name} looks light`);
    }
  });

  await test.step('2. Switch to dark mode and look at the same places', async () => {
    await site.go('/');
    const toggle = page.getByRole('button', { name: 'Switch to dark mode' }).filter({ visible: true });
    if (await toggle.count()) await toggle.first().click();
    else await page.evaluate(() => localStorage.setItem('darkMode', 'true')); // phone: same setting the header button stores
    for (const p of PLACES) {
      await site.go(p.path);
      await expect(page.locator('html'), 'The page is in dark mode').toHaveClass(/(^|\s)dark(\s|$)/);
      const seen = await bandPaint(page, p.selector);
      test.info().annotations.push({
        type: 'measured',
        description: `Dark mode, ${p.name}: painted ${short(seen.css)} (on ${seen.on}); lightest colour ${seen.lightest}/255; screenshot average ${seen.average}/255`,
      });
      expect.soft(seen.colours, `Dark mode: the ${p.name} has a background colour that can be read`).toBeGreaterThan(0);
      expect.soft(seen.lightest, `Dark mode: the ${p.name} is painted charcoal (${short(seen.css)})`).toBeLessThanOrEqual(90);
    }
  });
});
