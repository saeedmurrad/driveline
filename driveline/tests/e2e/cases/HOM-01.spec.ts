import { test, expect, expectAi } from '../fixtures';
import { tagsFor } from '../cases';

test('HOM-01 Hero photos and headline', { tag: tagsFor('HOM-01') }, async ({ page, site, ai }) => {
  const hero = page.locator('.pf-hero');
  const activePhoto = () => page.locator('.pf-hero-bg .pf-bg').evaluateAll((els) => els.findIndex((e) => e.classList.contains('on')));

  await test.step('1. Open the home page on a computer', async () => {
    await site.go('/');
    await expect(hero.locator('h1.pf-title'), 'Headline: Quality cars, honestly priced.').toHaveText(/Quality cars,\s*honestly priced\./);
    await expect(page.locator('.pf-hero-bg .pf-bg.on img'), 'A showroom photo is showing').toBeVisible();
    const fit = await page.evaluate(() => {
      const h = document.querySelector('.pf-hero')!.getBoundingClientRect();
      const img = document.querySelector('.pf-hero-bg .pf-bg.on img') as HTMLImageElement;
      const b = img.getBoundingClientRect();
      return { loaded: img.complete && img.naturalWidth > 0, covers: b.width >= h.width * 0.98 && b.height >= h.height * 0.98, src: img.currentSrc.split('/').pop() };
    });
    expect(fit.loaded, `The photo has loaded (${fit.src})`).toBe(true);
    expect(fit.covers, 'The photo fills the whole background behind the words').toBe(true);
    expectAi(
      await ai('Does a photo of a car showroom fill the background behind the headline "Quality cars, honestly priced.", with the headline easy to read on top of it?', { locator: hero }),
      'showroom photo behind a readable headline',
    );
  });

  await test.step('2. Wait 20 seconds', async () => {
    const first = await activePhoto();
    const motion = await page.evaluate(() => {
      const bg = document.querySelector('.pf-hero-bg .pf-bg.on')!;
      return { fade: getComputedStyle(bg).animationName, zoom: getComputedStyle(bg.querySelector('img')!).animationName };
    });
    expect(motion.fade, 'The photo fades in').toContain('pf-bg-in');
    expect(motion.zoom, 'The photo zooms in slowly').toContain('pf-bg-zoom');
    await expect.poll(activePhoto, { message: 'The photo changes on its own within 20 seconds', timeout: 20_000, intervals: [1_000] }).not.toBe(first);
  });

  await test.step('3. Use the arrows on the caption card', async () => {
    const card = page.locator('.pf-show');
    const [c, h] = [await card.boundingBox(), await hero.boundingBox()];
    expect(c && h && c.x + c.width / 2 > h.x + h.width / 2 && c.y + c.height / 2 > h.y + h.height / 2, 'The caption card is at the bottom right').toBe(true);
    await card.hover(); // pauses the slideshow, as for a visitor using the card
    const count = card.locator('.pf-show-count');
    const caption = card.locator('a.pf-slide.on');
    await expect(caption.locator('.pf-slide-title'), 'The caption names the photo').not.toBeEmpty();
    expect(await caption.getAttribute('href'), 'The caption links to its page').toMatch(/^\/[a-z]/);
    const before = { count: await count.innerText(), title: await caption.locator('.pf-slide-title').innerText() };
    await page.getByRole('button', { name: 'Next photo' }).click();
    await expect(count, 'The next arrow moves to the next photo').not.toHaveText(before.count);
    const next = await caption.locator('.pf-slide-title').innerText();
    expect.soft(next, 'The caption changes with the photo').not.toBe(before.title);
    await page.getByRole('button', { name: 'Previous photo' }).click();
    await expect(count, 'The previous arrow moves back').toHaveText(before.count);
    test.info().annotations.push({ type: 'measured', description: `Captions: “${before.title}” → “${next}” → back (${before.count})` });
  });
});
