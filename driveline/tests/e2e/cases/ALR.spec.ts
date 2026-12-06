import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });

// Turning an alert on needs a real push service and a visible Chrome window: that part is checked with
// scripts/alerts-check.mjs against a local copy of the worker (results in the sheet notes). Here: what a
// visitor sees when notifications are blocked, and Safari's Home Screen rule.

test('ALR-01 Price drop alert', { tag: tagsFor('ALR-01') }, async ({ page, site, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Notification permissions can be set in Chrome only');
  await context.clearPermissions(); // notifications not granted: Playwright answers "denied"
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' });
    Notification.requestPermission = async () => 'denied';
  });
  await site.go('/vehicle/10475');
  const btn = page.locator('app-alert-button button').first();
  await expect(btn).toHaveText(/Tell me if the price drops/);
  await btn.click();
  await expect(page.locator('app-alert-button'), 'A clear message when notifications are blocked').toContainText(/blocked|allow notifications|turned off|settings/i);
  await expect(btn, 'The button stays off').toHaveText(/Tell me if the price drops/);
  note((await page.locator('app-alert-button').innerText()).replace(/\s+/g, ' '));
});

test('ALR-02 New-arrival alert for a search', { tag: tagsFor('ALR-02') }, async ({ page, site, browserName }) => {
  test.skip(browserName !== 'chromium', 'Notification permissions can be set in Chrome only');
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' });
    Notification.requestPermission = async () => 'denied';
  });
  await site.go('/cars?bodyType=SUV&maxPrice=10000');
  const btn = page.locator('app-alert-button button').first();
  await expect(btn).toHaveText(/Tell me about new arrivals/);
  await btn.click();
  await expect(page.locator('app-alert-button').first()).toContainText(/blocked|allow notifications|turned off|settings/i);
  await expect(btn).toHaveText(/Tell me about new arrivals/);
});

test('ALR-03 Alerts on iPhone', { tag: tagsFor('ALR-03') }, async ({ page, site, browserName }) => {
  test.skip(browserName !== 'webkit', 'Safari only');
  await site.go('/vehicle/10475');
  const btn = page.locator('app-alert-button button').first();
  await btn.click();
  await expect(page.locator('app-alert-button'), 'Safari explains the Home Screen rule').toContainText(/Home Screen/);
  note((await page.locator('app-alert-button').innerText()).replace(/\s+/g, ' '));
});
