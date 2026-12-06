import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { AUTH, emulatorsUp, oneLead, openHub } from '../emulator';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });

test('HUB-01 Sign-in screen', { tag: tagsFor('HUB-01') }, async ({ page, site }) => {
  // A made-up login: the real project only answers "wrong email or password"; nothing is stored.
  await site.go('/hub');
  await expect(page.locator('#hub-email')).toBeVisible();
  await expect(page.locator('#hub-password')).toHaveAttribute('type', 'password');
  await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();
  await page.fill('#hub-email', 'nobody.test@example.com');
  await page.fill('#hub-password', 'not-a-real-password-1');
  await page.locator('form button[type=submit]').click();
  const err = page.getByText(/Email or password is not right\.|Too many attempts/);
  await expect(err, 'A clear message').toBeVisible({ timeout: 20_000 });
  note(`Message: ${await err.innerText()}`);
  await expect(page.locator('ul[aria-label="Enquiries"]'), 'No enquiries shown').toHaveCount(0);
});

test('HUB-02 Staff see new enquiries', { tag: tagsFor('HUB-02') }, async ({ page, site }) => {
  await emulatorsUp();
  const ref = `${test.info().project.name}-${Date.now().toString(36)}`;
  await site.go('/vehicle/10475');
  const form = page.locator('form').filter({ has: page.locator('[name="message"]') }).filter({ hasNot: page.locator('#vr-first') }).last();
  const v = { firstName: 'Test', lastName: 'Hubcheck', email: 'test@example.com', phone: '07700 900123', message: `Is it still available? (automated test ${ref})` };
  for (const [k, val] of Object.entries(v)) await form.locator(`[name="${k}"]`).fill(val);
  await form.locator('button[type=submit]').click();
  await oneLead(ref);
  const list = await openHub(page, site.go);
  await page.getByRole('searchbox', { name: 'Search enquiries' }).fill(ref);
  const item = list.locator('li').first();
  await expect(item, 'Name').toContainText('Test Hubcheck');
  await expect(item, 'The car').toContainText(/Audi/i);
  await expect(item, 'When it came in').toContainText(/\w{3} \d{1,2} \w{3}, \d{2}:\d{2}/);
  await item.locator('button').click();
  const detail = page.locator('section[aria-label="Enquiry details"]');
  await expect(detail, 'Phone').toContainText('07700 900123');
  await expect(detail, 'Message').toContainText(ref);
  note(`List: ${(await item.innerText()).replace(/\s+/g, ' ')} | Detail: ${(await detail.innerText()).replace(/\s+/g, ' ').slice(0, 300)}`);
});

test('HUB-03 Account that is not staff', { tag: tagsFor('HUB-03') }, async ({ page, site }) => {
  await emulatorsUp();
  // A made-up account on the Auth emulator with no staff record
  const login = { email: `not-staff-${Date.now().toString(36)}@example.test`, password: 'test-only-pw-2' };
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulator`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...login, returnSecureToken: true }),
  });
  expect(r.ok, 'Made-up account added on the emulator').toBe(true);
  await site.go('/hub');
  await page.fill('#hub-email', login.email);
  await page.fill('#hub-password', login.password);
  await page.locator('form button[type=submit]').click();
  const msg = page.getByText(/You are signed in, but this account is not on the .* staff list\. Ask SNA Tech to add it\./);
  await expect(msg).toBeVisible({ timeout: 20_000 });
  note(`Message: ${(await msg.innerText()).replace(/\s+/g, ' ')}`);
  await expect(page.locator('ul[aria-label="Enquiries"] li button'), 'No enquiries shown').toHaveCount(0);
  await site.go('/hub/stock');
  await expect(page, 'Stock stays closed').toHaveURL(/\/hub\/?(\?.*)?$/);
});
