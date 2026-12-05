import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

test('GEN-01 Site opens securely', { tag: tagsFor('GEN-01') }, async ({ page, request, logs }) => {
  let response: Awaited<ReturnType<typeof page.goto>> = null;

  await test.step('1. Type http://drivelinecarsales.co.uk in the address bar', async () => {
    const first = await request.get('http://drivelinecarsales.co.uk/', { maxRedirects: 0 });
    expect([301, 308], `The http address answers with a permanent redirect (got ${first.status()})`).toContain(first.status());
    expect(first.headers()['location'], 'The redirect goes to the https address').toMatch(/^https:\/\/drivelinecarsales\.co\.uk\/?$/);
    response = await page.goto('http://drivelinecarsales.co.uk/', { waitUntil: 'load' });
  });

  await test.step('2. Wait for the page to load', async () => {
    await expect(page, 'The address is https://drivelinecarsales.co.uk/').toHaveURL('https://drivelinecarsales.co.uk/');
    expect(response?.status(), 'The home page loads (HTTP 200) with a valid certificate').toBe(200);
    await expect(page, 'Tab title').toHaveTitle('Used Cars & Vans in Peterborough, Cambridgeshire | DriveLine');
    const tls = await response!.securityDetails();
    if (tls?.validTo) {
      const until = new Date(tls.validTo * 1000);
      test.info().annotations.push({ type: 'certificate', description: `${tls.protocol} · issued by ${tls.issuer} · valid until ${until.toISOString().slice(0, 10)}` });
      expect(until.getTime(), 'The certificate is valid for at least 14 more days').toBeGreaterThan(Date.now() + 14 * 86_400_000);
    }
    expect(logs.errors.filter((e) => /mixed content|insecure/i.test(e)), 'No insecure (mixed content) warnings').toEqual([]);
  });
});
