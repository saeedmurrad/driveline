import { test, expect, expectAi } from '../fixtures';
import { tagsFor } from '../cases';

/** Each “Fengate” in the text with a little context, except the street address (193 Fengate). */
function brandMentions(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/fengate/gi)) {
    const i = m.index ?? 0;
    if (/193\s+$/.test(text.slice(Math.max(0, i - 8), i))) continue;
    found.push(text.slice(Math.max(0, i - 40), i + 45).replace(/\s+/g, ' ').trim());
  }
  return found;
}

test('CON-02 No old Fengate Car Sales brand', { tag: tagsFor('CON-02') }, async ({ page, site, ai, request }, testInfo) => {
  await test.step("1. Search each page's text for Fengate", async () => {
    for (const path of ['/', '/cars', '/vehicle/10475']) {
      await site.go(path);
      const found = brandMentions(await site.text());
      if (found.length) testInfo.annotations.push({ type: 'found', description: `${path}: ${found.join(' | ')}` });
      expect.soft(found, `No Fengate brand in the visible text of ${path}`).toEqual([]);
    }
    if (testInfo.project.name === 'chrome-desktop') {
      // Every page in the sitemap, as the server sends it (text and links).
      const xml = await (await request.get('/sitemap.xml')).text();
      const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      const lines = ['page,text mentions,links to fengatecarsales.co.uk'];
      let pages = 0;
      let photoPages = 0;
      for (const url of urls) {
        // The sitemap lists live addresses: fetch the same page from the site under test (live, or a local build).
        const { pathname, search } = new URL(url);
        const html = await (await request.get(pathname + search)).text();
        if (html.includes('/stock/fengate/')) photoPages++;
        // Text a visitor (or a search engine) reads: no scripts, no inline styles.
        const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
        const mentions = brandMentions(text).length;
        const links = (html.match(/href="https?:\/\/(www\.)?fengatecarsales\.co\.uk[^"]*"/g) ?? []).length;
        if (mentions || links) {
          pages++;
          lines.push(`${url},${mentions},${links}`);
        }
      }
      await testInfo.attach('fengate-by-page.csv', { body: lines.join('\n'), contentType: 'text/csv' });
      testInfo.annotations.push({ type: 'measured', description: `Sitemap sweep: ${pages} of ${urls.length} pages mention Fengate or link to fengatecarsales.co.uk` });
      // Photo file addresses are not visible text, but the old name must not be in them either.
      testInfo.annotations.push({ type: 'measured', description: `Photo file addresses with /stock/fengate/ in them: ${photoPages} of ${urls.length} pages` });
      expect.soft(photoPages, `Pages whose photo addresses still use /stock/fengate/ (of ${urls.length})`).toBe(0);
      expect.soft(pages, `Pages in the sitemap that mention the old brand (of ${urls.length})`).toBe(0);
    }
  });

  await test.step('2. Click ‘View full advert’ on a car page', async () => {
    await site.go('/vehicle/10475');
    const advert = page.getByRole('link', { name: 'View full advert' });
    if (await advert.count()) {
      const href = (await advert.first().getAttribute('href')) ?? '';
      testInfo.annotations.push({ type: 'measured', description: `View full advert → ${href}` });
      // Checked by its address rather than opened: the link leaves the site.
      expect.soft(href, '‘View full advert’ does not lead to the old Fengate Car Sales site').not.toMatch(/fengatecarsales\.co\.uk/i);
    } else {
      testInfo.annotations.push({ type: 'measured', description: 'No ‘View full advert’ link on the car page' });
    }
  });

  await test.step('3. Look through the photos', async () => {
    const opener = page.locator('.gallery-mosaic .tile-main:visible, .gallery-strip .strip-item:visible').first();
    await opener.click();
    await page.getByRole('button', { name: 'Show all photos' }).click();
    const grid = page.locator('.viewer-grid');
    await expect(grid.locator('img').first(), 'The photo grid opens').toBeVisible();
    await page.waitForTimeout(1_200); // let the thumbnails load
    expectAi(
      await ai('Are these car photos free of the name "Fengate" or "Fengate Car Sales"? Look for it on banners, signs, number-plate surrounds, windows and watermarks. Answer pass if the name is nowhere to be seen.', { locator: grid }),
      'no Fengate name in the photos',
    );
  });
});
