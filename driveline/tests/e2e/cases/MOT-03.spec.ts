import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

test('MOT-03 Wrong or empty registration', { tag: tagsFor('MOT-03') }, async ({ page, site, logs }) => {
  const lookups: string[] = [];
  page.on('request', (r) => {
    if (/workers\.dev|dvla|dvsa/i.test(new URL(r.url()).host)) lookups.push(`${r.method()} ${r.url().split('?')[0]}`);
  });
  await site.go('/mot-check');
  const form = page.locator('section[aria-labelledby="vc-search-title"] app-reg-search');
  const box = form.locator('input');
  const check = form.locator('button[type=submit]');
  await expect(check, 'The check button is there').toHaveText(/Check vehicle/);

  for (const [label, value] of [
    ['the box empty', ''],
    ['ABC', 'ABC'],
    ['12345678', '12345678'],
  ] as const) {
    await test.step(`Press Check with ${label}`, async () => {
      await box.fill(value);
      await check.click();
      await expect(form.locator('[role=alert]'), 'A clear message asks for a valid UK registration').toHaveText('Enter a UK registration, for example AB12 CDE.');
      await expect(box, 'The box is marked as wrong').toHaveAttribute('aria-invalid', 'true');
    });
  }

  await test.step('No crash and no empty results', async () => {
    await expect(page.getByRole('status', { name: 'Checking the vehicle' }), 'No check starts').toHaveCount(0);
    await expect(page.getByText(/We could not find/), 'No empty or error results').toHaveCount(0);
    expect(lookups, 'Nothing was sent to the lookup service').toEqual([]);
    expect(logs.crashes, 'No page errors').toEqual([]);
  });
});
