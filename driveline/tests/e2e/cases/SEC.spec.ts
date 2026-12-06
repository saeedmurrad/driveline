import { test, expect, TARGET } from '../fixtures';
import { tagsFor } from '../cases';
import { emulatorsUp, oneLead, openHub } from '../emulator';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRequestContext } from '@playwright/test';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const ROOT = join(__dirname, '..', '..', '..');

/** Every script the site serves: the page's own scripts, the chunks they load, and the service workers. */
async function siteScripts(request: APIRequestContext): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const queue = new Set<string>(['/ngsw-worker.js', '/sw.js', '/push-sw.js']);
  for (const p of ['/', '/cars', '/vehicle/10475', '/hub', '/mot-check']) {
    const html = await (await request.get(p)).text();
    for (const m of html.matchAll(/(?:src|href)="([^"]+\.(?:m?js))"/g)) queue.add(new URL(m[1], 'http://x').pathname);
    found.set(`${p} (HTML)`, html);
  }
  while (queue.size) {
    const path = [...queue][0];
    queue.delete(path);
    if (found.has(path)) continue;
    const r = await request.get(path);
    if (!r.ok()) continue;
    const body = await r.text();
    found.set(path, body);
    for (const m of body.matchAll(/["'`(/]((?:chunk|main|polyfills|worker)-[A-Za-z0-9_-]+\.js)/g)) if (!found.has(`/${m[1]}`)) queue.add(`/${m[1]}`);
  }
  return found;
}

/** Long values from the local secret files (never printed: only the file and key name are reported). */
function localSecrets(): { where: string; value: string }[] {
  const allowed = readdirSync(join(ROOT, 'src/environments')).map((f) => readFileSync(join(ROOT, 'src/environments', f), 'utf8')).join('\n');
  const files = ['.env', '.env.push-admin.local', 'workers/dvla-ves-proxy/.dev.vars', 'workers/dvla-ves-proxy/.env.vapid-private.local'];
  const out: { where: string; value: string }[] = [];
  for (const f of files) {
    const p = join(ROOT, f);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const key = /^\s*([A-Z0-9_]+)\s*=/.exec(line)?.[1] ?? 'value';
      for (const m of line.matchAll(/[A-Za-z0-9_+/=-]{20,}/g)) {
        if (allowed.includes(m[0]) || /^(https?|BEGIN|PRIVATE)/.test(m[0])) continue; // public config values are meant to ship
        out.push({ where: `${f} ${key}`, value: m[0] });
      }
    }
  }
  return out;
}

test('SEC-03 No secret keys in the site', { tag: tagsFor('SEC-03') }, async ({ request }) => {
  const scripts = await siteScripts(request);
  const all = [...scripts.values()].join('\n');
  const publicKeys = new Set([...readdirSync(join(ROOT, 'src/environments')).map((f) => readFileSync(join(ROOT, 'src/environments', f), 'utf8')).join('\n').matchAll(/AIza[0-9A-Za-z_-]{35}/g)].map((m) => m[0]));
  const patterns: [string, RegExp][] = [
    ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ['service account private_key', /"private_key"\s*:/],
    ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{10,}/],
    ['Stripe live key', /\b[sr]k_live_[A-Za-z0-9]{10,}/],
    ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
    ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
    ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
    ['client secret', /client_secret["']?\s*[:=]\s*["'][^"']{8,}/i],
  ];
  const hits = patterns.filter(([, re]) => re.test(all)).map(([n]) => n);
  const googleKeys = [...new Set([...all.matchAll(/AIza[0-9A-Za-z_-]{35}/g)].map((m) => m[0]))];
  const strangeGoogle = googleKeys.filter((k) => !publicKeys.has(k)).length;
  const leaked = localSecrets().filter((s) => all.includes(s.value)).map((s) => s.where);
  note(`${scripts.size} files scanned (${Math.round(all.length / 1024)} KB). Google API keys found: ${googleKeys.length} (all the public Firebase web key: ${strangeGoogle === 0}). Local secret values checked: ${localSecrets().length}.`);
  expect(hits, 'No secret-key patterns').toEqual([]);
  expect(strangeGoogle, 'Only the public Firebase web key').toBe(0);
  expect(leaked, 'No value from the local secret files ships in the site').toEqual([]);
});

test('SEC-04 Code typed into a form stays text', { tag: tagsFor('SEC-04') }, async ({ page, site }) => {
  await emulatorsUp();
  const ref = `${test.info().project.name}-${Date.now().toString(36)}`;
  const evil = `<script>alert(1)</script><img src=x onerror="alert(2)"> ${ref}`;
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await site.go('/contact');
  const f = page.locator('form').filter({ has: page.locator('[name=message]') });
  await f.locator('[name=firstName]').fill('<b>Test</b>');
  await f.locator('[name=lastName]').fill('Tester');
  await f.locator('[name=email]').fill('test@example.com');
  await f.locator('[name=phone]').fill('07700 900123');
  await f.locator('[name=message]').fill(evil);
  await f.getByRole('button', { name: 'Send Message' }).click();
  await expect(page.getByText('Message Sent!')).toBeVisible({ timeout: 15_000 });
  const lead = await oneLead(ref);
  expect(lead.message, 'Saved exactly as typed').toContain('<script>alert(1)</script>');
  const list = await openHub(page, site.go);
  await page.getByRole('searchbox', { name: 'Search enquiries' }).fill(ref);
  await list.locator('li button').first().click();
  const detail = page.locator('section[aria-label="Enquiry details"]');
  await expect(detail, 'The hub shows the code as plain text').toContainText('<script>alert(1)</script>');
  await page.waitForTimeout(1000);
  const injected = await detail.evaluate((el) => el.querySelectorAll('script, img[src="x"], b').length);
  note(`Hub shows: ${(await detail.innerText()).replace(/\s+/g, ' ').slice(0, 300)}`);
  expect(injected, 'No tags were created from the typed text').toBe(0);
  expect(dialogs, 'No script ran').toEqual([]);
});

test('SEC-05 Hub pages need sign-in', { tag: tagsFor('SEC-05') }, async ({ page, site }) => {
  test.skip(TARGET === 'local' && !process.env.DL_ALL, 'Live check');
  for (const p of ['/hub/stock', '/hub/site', '/hub/dealers', '/hub']) {
    await site.go(p);
    await expect(page.locator('#hub-email'), `${p} shows the sign-in form`).toBeVisible({ timeout: 20_000 });
    await expect(page, `${p} goes to the sign-in page`).toHaveURL(/\/hub\/?$/);
    const t = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    expect(t, `${p} shows no staff data`).not.toMatch(/Export CSV|Add a car|Enquiry details/);
  }
  note('/hub/stock, /hub/site, /hub/dealers and /hub all show only the sign-in form when signed out');
});
