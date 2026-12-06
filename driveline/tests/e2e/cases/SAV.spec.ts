import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import type { Page } from '@playwright/test';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;
const card = (page: Page) => page.locator('.price-card');

/** The saved count from the header (computers) or, on phones where the header has no heart, the /saved page. */
async function savedCount(page: Page): Promise<number> {
  const link = page.locator('header a[href="/saved"]').first();
  const label = (await link.getAttribute('aria-label')) ?? '';
  return Number(/\((\d+)\)/.exec(label)?.[1] ?? NaN);
}

test('SAV-01 Save a car', { tag: tagsFor('SAV-01') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  const before = await savedCount(page);
  await card(page).getByRole('button', { name: 'Save' }).click();
  await expect(card(page).getByRole('button', { name: 'Saved' }), 'The button changes to Saved').toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => savedCount(page), { message: 'Header count goes up by 1' }).toBe(before + 1);
  note(`Header count ${before} → ${before + 1}${isPhone(page) ? ' (header heart is hidden on phones; count read from its label)' : ''}`);
  await site.go('/saved');
  await expect(page.locator('main a[href="/vehicle/10475"]').first(), '/saved lists the car').toBeVisible();
  await page.reload();
  await expect(page.locator('main a[href="/vehicle/10475"]').first(), 'Still there after reloading').toBeVisible();
});

test('SAV-02 Remove a saved car', { tag: tagsFor('SAV-02') }, async ({ page, site }) => {
  await site.go('/vehicle/10475');
  await card(page).getByRole('button', { name: 'Save' }).click();
  await site.go('/vehicle/10441');
  await card(page).getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => savedCount(page)).toBe(2);
  // Way 1: press Saved again on the car page
  await card(page).getByRole('button', { name: 'Saved' }).click();
  await expect(card(page).getByRole('button', { name: 'Save' })).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => savedCount(page), { message: 'Count goes down' }).toBe(1);
  // Way 2: remove on /saved
  await site.go('/saved');
  const item = page.locator('main app-vehicle-card', { has: page.locator('a[href="/vehicle/10475"]') }).first();
  await expect(item).toBeVisible();
  await item.getByRole('button', { name: /^Remove from saved:/ }).click();
  // (/saved also lists recently viewed cars, so count the saved cards by their remove button)
  await expect(page.getByRole('button', { name: /^Remove from saved: Audi A6/ }), 'The car leaves the list').toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Remove from saved:/ }), 'None left').toHaveCount(0);
  const t = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  note(t.slice(0, 300));
  expect(t, 'Empty message').toMatch(/no saved|nothing saved|haven.t saved|empty/i);
  await expect(page.locator('main').getByRole('link', { name: /browse|cars|stock/i }).first(), 'Link to browse').toBeVisible();
});

test('SAV-03 Compare up to three cars', { tag: tagsFor('SAV-03') }, async ({ page, site }) => {
  const added: string[] = [];
  for (const id of ['10475', '10441', '10515']) {
    await site.go('/vehicle/' + id);
    await card(page).getByRole('button', { name: 'Compare' }).click();
    const msg = page.getByText(/Added .+ to compare/).first();
    await expect(msg, `Added … to compare (car ${id})`).toBeVisible();
    added.push(await msg.innerText());
  }
  const tray = page.getByLabel('Compare vehicles');
  await expect(tray, 'Compare tray shows the cars').toContainText('3 of 3 selected');
  await site.go('/vehicle/10543');
  await card(page).getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByText('You can compare up to 3 vehicles. Remove one first.').first()).toBeVisible();
  note(added.join(' | '));
});
