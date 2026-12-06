/**
 * Firebase emulator helpers for @writes tests (local build + emulators only; nothing here can reach the real
 * database). Same approach as FRM-01.spec.ts.
 */
import { expect, type Page } from '@playwright/test';

export const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
export const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const PROJECT = 'driveline-car-sales';
export const STAFF = { email: 'driveline@example.test', password: 'test-only-pw' }; // made-up login from scripts/hub-seed-emulator.mjs
const LOCAL = /^(127\.0\.0\.1|localhost):\d+$/;

export type Doc = { name: string; createTime: string; fields: Record<string, { stringValue?: string }> };

export async function emulatorsUp(): Promise<void> {
  if (!LOCAL.test(FS) || !LOCAL.test(AUTH)) throw new Error(`Emulators only: ${FS} / ${AUTH} are not local addresses`);
  const up = await fetch(`http://${FS}/`).then(() => true).catch(() => false);
  expect(up, `The Firestore emulator answers on ${FS}`).toBe(true);
}

export async function leads(): Promise<Doc[]> {
  // The emulator returns at most a page at a time (150, whatever pageSize asks): read every page
  const all: Doc[] = [];
  let token = '';
  do {
    const url = `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/leads?pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
    const body = (await (await fetch(url, { headers: { Authorization: 'Bearer owner' } })).json()) as { documents?: Doc[]; nextPageToken?: string };
    all.push(...(body.documents ?? []));
    token = body.nextPageToken ?? '';
  } while (token);
  return all;
}

/** Leads whose saved fields contain this test reference. */
export async function leadsWith(ref: string): Promise<Doc[]> {
  return (await leads()).filter((d) => JSON.stringify(d.fields).includes(ref));
}

/** A lead's fields as plain strings. */
export const plain = (d: Doc) => Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, v.stringValue ?? JSON.stringify(v)]));

/** Waits for exactly one saved lead with this reference and returns it as plain strings. */
export async function oneLead(ref: string): Promise<Record<string, string>> {
  await expect.poll(async () => (await leadsWith(ref)).length, { message: `Exactly one enquiry with reference ${ref} is saved`, timeout: 15_000 }).toBe(1);
  return plain((await leadsWith(ref))[0]);
}

export async function ensureStaffLogin(): Promise<void> {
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

/** Signs in to /hub with the made-up staff login and returns the enquiry list. */
export async function openHub(page: Page, go: (p: string) => Promise<void>) {
  await ensureStaffLogin();
  await go('/hub');
  await page.fill('#hub-email', STAFF.email);
  await page.fill('#hub-password', STAFF.password);
  await page.click('button[type=submit]');
  const list = page.locator('ul[aria-label="Enquiries"]');
  await expect(list.locator('li').first(), 'The hub shows its enquiry list').toBeVisible({ timeout: 20_000 });
  return list;
}
