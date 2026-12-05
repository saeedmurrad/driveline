import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

test('SAV-04 Compare page', { tag: tagsFor('SAV-04') }, async ({ page, site }) => {
  const removeButtons = page.locator('table').getByRole('button', { name: /^Remove .+ from compare$/ });

  await test.step('Pick three cars to compare on /cars', async () => {
    await site.go('/cars');
    const cards = page.locator('app-vehicle-card');
    for (let i = 0; i < 3; i++) await cards.nth(i).locator('button.compare-toggle').click();
    await expect(page.locator('app-compare-tray'), 'The compare tray shows').toContainText(/compare/i);
  });

  await test.step('Open /compare from the tray', async () => {
    await page.locator('app-compare-tray a[href="/compare"]').click();
    await expect(page, 'The compare page opens').toHaveURL(/\/compare$/);
    await expect(removeButtons, 'Three cars side by side').toHaveCount(3);
    const rows = (await page.locator('table tbody th[scope=row]').allInnerTexts()).map((r) => r.trim());
    test.info().annotations.push({ type: 'measured', description: `Rows: ${rows.join(' · ')}` });
    for (const [what, pattern] of [
      ['price', /price/i],
      ['mileage', /mileage/i],
      ['economy', /economy|mpg/i],
      ['tax', /tax/i],
    ] as const) {
      expect(rows.some((r) => pattern.test(r)), `A row for ${what}`).toBe(true);
    }
    expect(await page.locator('table tbody span.bg-emerald-50').count(), 'The best figure in rows is highlighted').toBeGreaterThan(0);
  });

  await test.step('Remove one car', async () => {
    await removeButtons.first().click();
    await expect(removeButtons, 'Two cars are left').toHaveCount(2);
  });

  await test.step('Clear them all', async () => {
    const clear = page.locator('app-compare-tray').getByRole('button', { name: 'Clear' });
    if (await clear.isVisible()) await clear.click();
    else {
      // No tray on this page: remove the rest one at a time, waiting for each car to go before the next click
      // (counting straight after a click can still see the car that is about to disappear).
      for (let left = await removeButtons.count(); left > 0; left--) {
        await removeButtons.first().click();
        await expect(removeButtons, `${left - 1} car(s) left`).toHaveCount(left - 1);
      }
    }
    await expect(page.getByText('Nothing to compare yet'), 'It says ‘Nothing to compare yet’').toBeVisible();
    await expect(page.getByText(/Tap\s+Compare\s+on any vehicle/), 'It says to tap Compare on a vehicle').toBeVisible();
  });
});
