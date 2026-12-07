import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { emulatorsUp, leadsWith, oneLead, openHub } from '../emulator';
import type { Locator, Page } from '@playwright/test';

// Local build + Firebase emulators only for every case tagged @writes (the fixture refuses anything else).
const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const newRef = () => `${test.info().project.name}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const T = { first: 'Test', last: 'Tester', email: 'test@example.com', phone: '07700 900123' };
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

const carForm = (page: Page) => page.locator('form').filter({ has: page.locator('[name="message"]') }).filter({ hasNot: page.locator('#vr-first') }).last();
async function fillCar(form: Locator, ref: string, over: Partial<Record<'firstName' | 'lastName' | 'email' | 'phone' | 'message', string>> = {}) {
  const v = { firstName: T.first, lastName: T.last, email: T.email, phone: T.phone, message: `Is it still available? (automated test ${ref})`, ...over };
  for (const [k, val] of Object.entries(v)) await form.locator(`[name="${k}"]`).fill(val);
}
const alertText = (page: Page) => page.getByRole('alert').filter({ hasText: /\S/ }).first();

/** Nothing with this reference reaches the database within a short wait. */
async function nothingSaved(ref: string) {
  await new Promise((r) => setTimeout(r, 1500));
  expect((await leadsWith(ref)).length, 'Nothing is sent').toBe(0);
}

async function openVisit(page: Page, button: string) {
  await page.locator('.price-card').getByRole('button', { name: button, exact: true }).click();
  const dlg = page.getByRole('dialog').filter({ has: page.locator('#vr-first') });
  await expect(dlg).toBeVisible();
  return dlg;
}
async function fillVisit(dlg: Locator, ref: string) {
  await dlg.locator('#vr-first').fill(T.first);
  await dlg.locator('#vr-last').fill(T.last);
  await dlg.locator('#vr-phone').fill(T.phone);
  await dlg.locator('#vr-email').fill(T.email);
  await dlg.locator('#vr-time').selectOption({ index: 1 });
  await dlg.locator('label', { hasText: /^\s*Email\s*$/ }).click();
  await dlg.locator('#vr-msg').fill(`Automated test ${ref}`);
}
const londonDay = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);
};

/** Part exchange / sell-your-car: the three steps. */
async function pxStep1(px: Locator) {
  await px.locator('[name=peMileage]').fill('60000');
  await px.locator('[name=peMake]').fill('Ford');
  await px.locator('[name=peModel]').fill('Focus');
  await px.locator('[name=peGearbox]').selectOption({ index: 1 });
  await px.locator('[name=peFuel]').selectOption({ index: 1 });
  await px.locator('[name=peColour]').fill('Blue');
  await px.locator('[name=peOwners]').fill('2');
  await px.locator('[name=peSh]').selectOption({ index: 1 });
}
async function pxStep3(px: Locator) {
  await px.locator('[name=peFn]').fill(T.first);
  await px.locator('[name=peLn]').fill(T.last);
  await px.locator('[name=peEm]').fill(T.email);
  await px.locator('[name=pePh]').fill(T.phone);
  await px.locator('[name=pePc]').fill('PE1 5BH');
}
async function pxThrough(page: Page, px: Locator, ref: string, checks = false) {
  if (checks) {
    await px.getByRole('button', { name: /^Next/ }).click();
    await expect(px, 'Missing fields are listed').toContainText(/Please complete: .*Mileage/);
  }
  await pxStep1(px);
  await px.getByRole('button', { name: /^Next/ }).click();
  await expect(px).toContainText('Step 2 of 3');
  if (checks) {
    await px.getByRole('button', { name: 'Back' }).click();
    await expect(px).toContainText('Step 1 of 3');
    await expect(px.locator('[name=peModel]'), 'Back keeps what was typed').toHaveValue('Focus');
    await expect(px.locator('[name=peMileage]')).toHaveValue('60000');
    await px.getByRole('button', { name: /^Next/ }).click();
  }
  await px.locator('[name=peDetails]').fill(`Small scratch on the bumper (automated test ${ref})`);
  await px.getByRole('button', { name: /^Next/ }).click();
  await expect(px).toContainText('Step 3 of 3');
  if (checks) {
    await px.getByRole('button', { name: /Submit (Valuation|Part Exchange) Request/ }).click();
    await expect(page.getByText(/Please (complete|enter)/).first(), 'Step 3 checks its fields too').toBeVisible();
  }
  await pxStep3(px);
  await px.getByRole('button', { name: /Submit (Valuation|Part Exchange) Request/ }).click();
  await expect(px.getByText(/Valuation Request Submitted!|Request received/), 'Confirmation').toBeVisible({ timeout: 15_000 });
}

test.beforeEach(async () => {
  if (/@writes/.test(test.info().tags.join(' '))) await emulatorsUp();
});

test('FRM-02 Required fields are checked', { tag: tagsFor('FRM-02') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/vehicle/10475');
  const form = carForm(page);
  const want: [string, RegExp][] = [
    ['firstName', /Please enter your first name/],
    ['lastName', /Please enter your last name/],
    ['email', /Please enter your email address/],
    ['phone', /Please enter a valid phone number/],
  ];
  for (const [field, msg] of want) {
    await fillCar(form, ref, { [field]: '' });
    await form.locator('button[type=submit]').click();
    await expect(alertText(page), `Empty ${field}`).toHaveText(msg);
    note(`${field} empty: ${await alertText(page).innerText()}`);
  }
  await nothingSaved(ref);
});

test('FRM-03 Email and phone checks', { tag: tagsFor('FRM-03') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/vehicle/10475');
  const form = carForm(page);
  const tries: [Record<string, string>, RegExp][] = [
    [{ email: 'test@example' }, /Please enter a valid email address\./],
    [{ phone: '07700 9001' }, /at least 10 digits/],
    [{ phone: '0770090012345678' }, /no more than 15 digits/],
    [{ phone: '0000000000' }, /^\s*Please enter a valid phone number\.\s*$/],
  ];
  for (const [over, msg] of tries) {
    await fillCar(form, ref, over);
    await form.locator('button[type=submit]').click();
    await expect(alertText(page), JSON.stringify(over)).toHaveText(msg);
    note(`${JSON.stringify(over)}: ${await alertText(page).innerText()}`);
  }
  await nothingSaved(ref);
});

test('FRM-04 Book a test drive', { tag: tagsFor('FRM-04') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/vehicle/10475');
  const dlg = await openVisit(page, 'Book a test drive');
  const date = dlg.locator('#vr-date');
  const min = await date.getAttribute('min');
  note(`Date min ${min}; London today ${londonDay()}`);
  expect(min, 'Past dates cannot be chosen in the picker').toBe(londonDay());
  await fillVisit(dlg, ref);
  await date.fill(londonDay(-3));
  // iPhone's picker ignores min, so the message shows as soon as a past day is picked
  await expect(dlg.locator('#vr-date-msg'), 'Said straight away, before Send').toHaveText('Please pick today or a later day.');
  await expect(date).toHaveAttribute('aria-invalid', 'true');
  await dlg.getByRole('button', { name: 'Request test drive' }).click();
  await expect(dlg.getByRole('alert'), 'A typed past date is refused').toContainText(/today or a later day/);
  await nothingSaved(ref);
  await date.fill(londonDay(2));
  await expect(dlg.locator('#vr-date-msg'), 'Message goes once the day is fine').toHaveText('');
  await dlg.getByRole('button', { name: 'Request test drive' }).click();
  await expect(page.getByText('Test drive requested. We will confirm the time shortly.')).toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type} vehicle=${lead.vehicleId} subject=${lead.subject}`);
  expect(lead.vehicleId).toBe('10475');
  expect(`${lead.type} ${lead.subject}`).toMatch(/test.?drive/i);
  expect(lead.message).toContain(londonDay(2));
});

test('FRM-05 Reserve this vehicle', { tag: tagsFor('FRM-05') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/vehicle/10475');
  const dlg = await openVisit(page, 'Reserve it');
  await expect(dlg, 'No payment taken online; reserved only once confirmed').toContainText(/No payment is taken online, and it is only reserved once we confirm/);
  await fillVisit(dlg, ref);
  await dlg.getByRole('button', { name: 'Request reservation' }).click();
  await expect(page.getByText('Reservation requested. We will call you to confirm the hold.')).toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type} vehicle=${lead.vehicleId}`);
  expect(lead.vehicleId).toBe('10475');
  expect(`${lead.type} ${lead.subject}`).toMatch(/reserv/i);
});

test('FRM-06 Live video viewing', { tag: tagsFor('FRM-06') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/vehicle/10475');
  const dlg = await openVisit(page, 'Video viewing');
  await fillVisit(dlg, ref);
  await dlg.getByRole('button', { name: 'Request video call' }).click();
  await expect(page.getByText('Video viewing requested. We will message you to arrange it.')).toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type} vehicle=${lead.vehicleId}`);
  expect(lead.vehicleId).toBe('10475');
  expect(`${lead.type} ${lead.subject}`).toMatch(/video/i);
});

test('FRM-07 Part exchange from a car page', { tag: tagsFor('FRM-07') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/vehicle/10475');
  await page.locator('.price-card').getByRole('button', { name: 'Part exchange', exact: true }).click();
  const px = page.locator('app-part-exchange-form');
  await expect(px).toBeVisible();
  await pxThrough(page, px, ref, true);
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type} vehicle=${lead.vehicleId}; ${lead.message.replace(/\s+/g, ' ').slice(0, 300)}`);
  expect(lead.message, "Names the customer's car").toMatch(/Ford/);
  expect(lead.message).toMatch(/Focus/);
  expect(`${lead.vehicleId} ${lead.vehicleLabel} ${lead.message}`, 'Names the car they want').toMatch(/10475|Audi A6/);
});

test('FRM-08 Part exchange photos', { tag: tagsFor('FRM-08') }, async ({ page, site }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const photo = (i: number) => ({ name: `car-${i}.png`, mimeType: 'image/png', buffer: png });
  await site.go('/sell-your-car');
  const px = page.locator('app-part-exchange-form');
  await pxStep1(px);
  await px.getByRole('button', { name: /^Next/ }).click();
  const input = px.locator('input[type=file]');
  await expect(input, 'There is a photo picker').toHaveCount(1);
  await input.setInputFiles([1, 2, 3].map(photo));
  const previews = px.getByRole('list', { name: /photos/i }).getByRole('listitem');
  await expect(previews, 'Three previews').toHaveCount(3);
  await previews.first().getByRole('button', { name: /Remove/ }).click();
  await expect(previews, 'A photo can be removed').toHaveCount(2);
  await input.setInputFiles(Array.from({ length: 9 }, (_, i) => photo(i + 10)));
  await expect(previews, 'No more than 10 accepted').toHaveCount(10);
  await expect(px.getByText(/up to 10 photos/i).last(), 'A clear message about the limit').toBeVisible();
});

test('FRM-09 Sell your car valuation', { tag: tagsFor('FRM-09') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/sell-your-car');
  await pxThrough(page, page.locator('app-part-exchange-form'), ref);
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type} subject=${lead.subject}`);
  expect(`${lead.type} ${lead.subject}`).toMatch(/valuation|sell/i);
});

test('FRM-10 Finance enquiry', { tag: tagsFor('FRM-10') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/finance');
  const f = page.locator('form').filter({ has: page.locator('[name=vehicleOfInterest]') });
  await f.locator('[name=firstName]').fill(T.first);
  await f.locator('[name=lastName]').fill(T.last);
  await f.locator('[name=email]').fill(T.email);
  await f.locator('[name=phone]').fill(T.phone);
  await f.locator('[name=vehicleOfInterest]').fill('2019 Audi A6 Avant');
  await f.locator('[name=loanTerm]').selectOption('48');
  await f.locator('[name=message]').fill(`Automated test ${ref}`);
  await f.getByRole('button', { name: 'Submit Finance Enquiry' }).click();
  await expect(page.getByText(/thank you|enquiry (sent|received)|we.ll be in touch/i).first(), 'Confirmation').toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type}; ${lead.message.replace(/\s+/g, ' ').slice(0, 300)}`);
  expect(`${lead.type} ${lead.subject}`).toMatch(/finance/i);
  expect(lead.message).toContain('Audi A6');
  expect(lead.message).toMatch(/48/);
});

test('FRM-11 Contact form', { tag: tagsFor('FRM-11') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/contact');
  const f = page.locator('form').filter({ has: page.locator('[name=message]') });
  await f.locator('[name=firstName]').fill(T.first);
  await f.locator('[name=lastName]').fill(T.last);
  await f.locator('[name=email]').fill(T.email);
  await f.locator('[name=phone]').fill(T.phone);
  await f.getByRole('button', { name: 'Send Message' }).click();
  await expect(alertText(page)).toHaveText(/Please enter a message\./);
  await expect(f.locator('[name=phone]'), 'Phone takes at most 22 characters').toHaveAttribute('maxlength', '22');
  await f.locator('[name=message]').fill(`Hello (automated test ${ref})`);
  await f.getByRole('button', { name: 'Send Message' }).click();
  await expect(page.getByText('Message Sent!')).toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type}`);
  expect(`${lead.type} ${lead.subject}`).toMatch(/contact|message|general/i);
});

test('FRM-12 Find me a car', { tag: tagsFor('FRM-12') }, async ({ page, site }) => {
  const ref = newRef();
  await site.go('/');
  const fm = page.locator('app-find-me-a-car');
  await fm.scrollIntoViewIfNeeded();
  await fm.locator('#fm-want').fill(`Ford Focus ${ref}`);
  await fm.locator('#fm-budget').selectOption({ index: 2 });
  await fm.locator('#fm-fuel').selectOption({ index: 1 });
  await fm.locator('#fm-gear').selectOption({ index: 1 });
  await fm.locator('#fm-first').fill(T.first);
  await fm.locator('#fm-last').fill(T.last);
  await fm.locator('#fm-phone').fill(T.phone);
  await fm.locator('#fm-email').fill(T.email);
  const budget = await fm.locator('#fm-budget option:checked').innerText();
  const privacy = fm.getByRole('link', { name: /privacy/i });
  await expect(privacy, 'Privacy policy link').toHaveAttribute('href', /privacy/);
  const privacyHref = (await privacy.getAttribute('href'))!;
  await fm.getByRole('button', { name: 'Find it for me' }).click();
  await expect(fm.getByText('Request received')).toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  note(`Saved: type=${lead.type}; ${lead.message.replace(/\s+/g, ' ').slice(0, 300)}`);
  expect(lead.message).toContain('Ford Focus');
  expect(lead.message, 'Budget saved').toContain(budget.trim());
  await site.go(new URL(privacyHref, 'http://x').pathname);
  await expect(page.locator('h1').first()).toContainText(/privacy/i);
});

test('FRM-13 Send pressed twice', { tag: tagsFor('FRM-13') }, async ({ page, site }) => {
  const ref = newRef();
  await page.route(/:8080\/google\.firestore\.v1\.Firestore\/Write\//, async (route) => {
    await new Promise((r) => setTimeout(r, 1_000));
    // fallback(), not continue(): the fixture's redirect to this run's emulator must still apply.
    await route.fallback();
  });
  await site.go('/vehicle/10475');
  const form = carForm(page);
  await fillCar(form, ref);
  const send = form.locator('button[type=submit]');
  await send.dblclick();
  await expect(send, 'Disabled while sending').toBeDisabled();
  await expect(page.getByText('Enquiry Sent!')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2500);
  expect((await leadsWith(ref)).length, 'Only one enquiry is saved').toBe(1);
});

test('FRM-14 Sending with no connection', { tag: tagsFor('FRM-14') }, async ({ page, site, context }) => {
  test.setTimeout(150_000);
  const ref = newRef();
  await site.go('/contact');
  const f = page.locator('form').filter({ has: page.locator('[name=message]') });
  await f.locator('[name=firstName]').fill(T.first);
  await f.locator('[name=lastName]').fill(T.last);
  await f.locator('[name=email]').fill(T.email);
  await f.locator('[name=phone]').fill(T.phone);
  await f.locator('[name=message]').fill(`Offline test ${ref}`);
  await context.setOffline(true);
  await f.getByRole('button', { name: 'Send Message' }).click();
  await expect(alertText(page), 'A clear message').toHaveText(/Could not send|call the dealership|connection|offline/i, { timeout: 25_000 });
  note(`Offline: ${await alertText(page).innerText()}`);
  await expect(f.locator('[name=message]'), 'What was typed is kept').toHaveValue(`Offline test ${ref}`);
  await context.setOffline(false);
  await page.waitForTimeout(3000);
  await f.getByRole('button', { name: 'Send Message' }).click();
  await expect(page.getByText('Message Sent!')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(6000); // a write queued while offline would land by now
  const n = (await leadsWith(ref)).length;
  note(`Enquiries saved with this reference: ${n}`);
  expect(n, 'With the network back it sends once').toBe(1);
});

test('FRM-15 Names with accents and long messages', { tag: tagsFor('FRM-15') }, async ({ page, site }) => {
  const ref = newRef();
  const body = `Automated test ${ref} 🚗 `;
  const message = (body + 'x'.repeat(1000)).slice(0, 1000);
  await site.go('/vehicle/10475');
  const form = carForm(page);
  await fillCar(form, ref, { firstName: "O'Neil", lastName: 'Zoë-Smith', message });
  await form.locator('button[type=submit]').click();
  await expect(page.getByText('Enquiry Sent!')).toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  note(`Saved name: ${lead.name}; message length ${lead.message.length}`);
  expect(lead.name).toBe("O'Neil Zoë-Smith");
  expect(lead.message).toContain(message);
  const list = await openHub(page, site.go);
  await page.getByRole('searchbox', { name: 'Search enquiries' }).fill(ref);
  await expect(list.locator('li')).toHaveCount(1);
  await expect(list, 'Shown in the hub exactly as typed').toContainText("O'Neil Zoë-Smith");
});

test('FRM-16 Forms look right on the live site', { tag: tagsFor('FRM-16') }, async ({ page, site }) => {
  const problems: string[] = [];
  const check = async (where: string, scope: Locator) => {
    await expect(scope.locator('input, select, textarea').first()).toBeVisible();
    const r = await scope.locator('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), select, textarea').evaluateAll((els) =>
      els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => {
        const el = e as HTMLInputElement;
        const r = el.getBoundingClientRect();
        const label = el.labels?.[0]?.textContent?.trim() || el.getAttribute('aria-label') || el.closest('label')?.textContent?.trim() || el.closest('div')?.querySelector('label')?.textContent?.trim() || '';
        return { name: el.name || el.id, type: el.type, mode: el.inputMode, font: parseFloat(getComputedStyle(el).fontSize), right: r.right, label };
      }),
    );
    const vw = page.viewportSize()!.width;
    for (const f of r) {
      if (f.font < 16) problems.push(`${where}: ${f.name} font ${f.font}px (iPhone zooms in under 16px)`);
      if (f.right > vw + 1) problems.push(`${where}: ${f.name} cut off at the right`);
      if (!f.label) problems.push(`${where}: ${f.name} has no label`);
      if (/email/i.test(f.name) && f.type !== 'email') problems.push(`${where}: ${f.name} is not an email field`);
      if (/phone|Ph$/i.test(f.name) && f.type !== 'tel') problems.push(`${where}: ${f.name} is not a phone field`);
    }
    note(`${where}: ${r.length} fields checked`);
  };
  await site.go('/vehicle/10475');
  await check('Car enquiry', carForm(page));
  for (const b of ['Book a test drive', 'Reserve it', 'Video viewing']) {
    const dlg = await openVisit(page, b);
    await check(b, dlg);
    await dlg.getByRole('button', { name: /^Close/ }).first().click();
  }
  await page.locator('.price-card').getByRole('button', { name: 'Part exchange', exact: true }).click();
  await check('Part exchange', page.locator('app-part-exchange-form'));
  await site.go('/sell-your-car');
  await check('Sell your car', page.locator('app-part-exchange-form'));
  await site.go('/finance');
  await check('Finance', page.locator('form').filter({ has: page.locator('[name=vehicleOfInterest]') }));
  await site.go('/contact');
  await check('Contact', page.locator('form').filter({ has: page.locator('[name=message]') }));
  await site.go('/');
  await page.locator('app-find-me-a-car').scrollIntoViewIfNeeded();
  await check('Find me a car', page.locator('app-find-me-a-car'));
  note(problems.length ? problems.join(' | ') : 'No problems');
  expect(problems).toEqual([]);
});

test('FRM-17 Newsletter checkbox', { tag: tagsFor('FRM-17') }, async ({ page, site }) => {
  for (const on of [true, false]) {
    const ref = newRef();
    await site.go('/vehicle/10475');
    const form = carForm(page);
    await fillCar(form, ref);
    const box = form.locator('[name=newsletter]');
    if (on) await box.check(); else await box.uncheck();
    await form.locator('button[type=submit]').click();
    await expect(page.getByText('Enquiry Sent!')).toBeVisible({ timeout: 15_000 });
    const lead = await oneLead(ref);
    expect(lead.message, `Newsletter ${on ? 'yes' : 'no'} recorded`).toMatch(on ? /Newsletter opt-in: Yes/ : /Newsletter opt-in: No/);
  }
});
