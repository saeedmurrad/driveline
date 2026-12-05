import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';

// Local build + Firebase emulators only (tag @writes): nothing here can reach the real database.
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const PROJECT = 'driveline-car-sales';
const STAFF = { email: 'driveline@example.test', password: 'test-only-pw' }; // made-up login from scripts/hub-seed-emulator.mjs

const LOCAL = /^(127\.0\.0\.1|localhost):\d+$/;

type Doc = { name: string; createTime: string; fields: Record<string, unknown> };
async function leads(): Promise<Doc[]> {
  const r = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/leads?pageSize=300`, { headers: { Authorization: 'Bearer owner' } });
  return ((await r.json()).documents ?? []) as Doc[];
}

/**
 * The made-up DriveLine staff login (scripts/hub-seed-emulator.mjs gives it role admin), added on the emulators
 * without touching anything else there. The seed script itself is not used: it empties the emulator first,
 * which would erase the enquiry this test just sent.
 */
async function ensureStaffLogin(): Promise<void> {
  if (!LOCAL.test(FS) || !LOCAL.test(AUTH)) throw new Error(`Emulators only: ${FS} / ${AUTH} are not local addresses`);
  const call = (method: string) =>
    fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=emulator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: STAFF.email, password: STAFF.password, returnSecureToken: true }),
    }).then((r) => r.json() as Promise<{ localId?: string }>);
  const uid = (await call('signUp')).localId ?? (await call('signInWithPassword')).localId;
  if (!uid) throw new Error('Could not add the made-up staff login on the Auth emulator');
  const r = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/staff/${uid}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: { role: { stringValue: 'admin' } } }),
  });
  if (!r.ok) throw new Error(`staff/${uid} on the emulator: ${r.status}`);
}

test('FRM-01 Car enquiry form sends', { tag: tagsFor('FRM-01') }, async ({ page, site }, testInfo) => {
  // Each browser's enquiry carries its own reference, so runs side by side on one emulator can't be confused.
  const ref = `${testInfo.project.name}-${Date.now().toString(36)}`;
  await test.step('The emulators are running (no real database)', async () => {
    const up = await fetch(`http://${FS}/`).then(() => true).catch(() => false);
    expect(up, `The Firestore emulator answers on ${FS}`).toBe(true);
    testInfo.annotations.push({ type: 'note', description: `Test reference in the message: ${ref}` });
  });

  await test.step('1. On a local build with the emulators, open a car page', async () => {
    await site.go('/vehicle/10475');
    await expect(page.getByRole('heading', { name: 'Enquire About This Vehicle' }), 'The enquiry form is on the car page').toBeVisible();
  });

  await test.step('2. Fill in Enquire About This Vehicle with the test details and press Send Enquiry', async () => {
    // Hold the emulator's answer for a moment so the ‘Sending…’ state stays on screen long enough to check.
    await page.route(/:8080\/google\.firestore\.v1\.Firestore\/Write\//, async (route) => {
      await new Promise((r) => setTimeout(r, 1_200));
      await route.continue();
    });
    const form = page.locator('form').filter({ has: page.locator('[name="message"]') }).last();
    await form.locator('[name="firstName"]').fill('Test');
    await form.locator('[name="lastName"]').fill('Tester');
    await form.locator('[name="email"]').fill('test@example.com');
    await form.locator('[name="phone"]').fill('07700 900123');
    await form.locator('[name="message"]').fill(`Is this car still available? (automated test ${ref})`);
    const send = form.locator('button[type=submit]');
    await expect(send, 'The button says Send Enquiry').toHaveText(/Send Enquiry/);
    await send.click();
    await expect(send, 'The button shows ‘Sending…’').toHaveText(/Sending…/);
    await expect(page.getByText('Enquiry Sent!'), '‘Enquiry Sent!’ shows').toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("We'll be in touch shortly."), '‘We\'ll be in touch shortly.’ shows').toBeVisible();
  });

  await test.step("The enquiry is saved in the emulator's enquiry list with the car's details", async () => {
    const mine = async () => (await leads()).filter((d) => JSON.stringify(d.fields).includes(ref));
    await expect.poll(async () => (await mine()).length, { message: 'Exactly one enquiry with this test reference is saved', timeout: 10_000 }).toBe(1);
    const [doc] = await mine();
    await testInfo.attach('saved-enquiry.json', { body: JSON.stringify(doc, null, 2), contentType: 'application/json' });
    const saved = JSON.stringify(doc.fields);
    expect(saved, 'It has the test email').toContain('test@example.com');
    expect(saved, 'It has the test phone number').toContain('07700 900123');
    expect(saved, 'It names the car (vehicle 10475)').toContain('10475');
  });

  await test.step('It shows in the hub', async () => {
    await ensureStaffLogin();
    await site.go('/hub');
    await page.fill('#hub-email', STAFF.email);
    await page.fill('#hub-password', STAFF.password);
    await page.click('button[type=submit]');
    const list = page.locator('ul[aria-label="Enquiries"]');
    await expect(list.locator('li').first(), 'The hub shows its enquiry list').toBeVisible({ timeout: 20_000 });
    // Find this test's enquiry by its reference (the search covers the message too).
    await page.getByRole('searchbox', { name: 'Search enquiries' }).fill(ref);
    await expect(list.locator('li'), 'One enquiry matches this test’s reference').toHaveCount(1);
    await expect(list, 'It is the enquiry from Test Tester').toContainText('Test Tester');
  });
});
