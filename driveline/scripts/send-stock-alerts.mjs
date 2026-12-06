/**
 * Tells visitors who turned on alerts about stock changes:
 *  - price drops on cars they follow
 *  - new arrivals that match a search they saved
 *
 * While the cars come from SNA Hub (STOCK_FROM_HUB on in src/app/data/stock-source.ts), this runs by
 * itself in every deploy (.github/workflows/deploy-website.yml):
 *
 *   --prepare <url of the live stock-version.json> --out <file>
 *        before the deploy: compares what the live site shows (the car summary in its
 *        stock-version.json) with what this build will show (public/stock-version.json, or --after),
 *        and writes the price drops and new arrivals to <file>. If the live site cannot be read, it
 *        writes nothing (no alerts this time, never wrong ones). If the live file has no car summary
 *        yet, it compares with the committed car list instead (--fallback-file for tests).
 *   --send <file>
 *        after the Firebase deploy: sends what --prepare found. With no admin key it only warns.
 *
 * While the switch is off, `npm run alerts:send` compares the two most recent committed versions of
 * src/app/data/vehicles.data.ts, as before (run it after a stock sync was committed and deployed):
 *
 *   npm run alerts:send            # send
 *   npm run alerts:send -- --dry   # only print what would be sent (also works with --send)
 *
 * Needs the admin key in the PUSH_ADMIN_KEY environment variable (a repository secret in the deploy)
 * or in the git-ignored file .env.push-admin.local. The worker refuses to announce the same change
 * twice in a row, so running it again is harmless.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { switchedOn } from './stock-from-hub.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_REL = 'src/app/data/vehicles.data.ts';
const VERSION = join(ROOT, 'public/stock-version.json');
const START = 'export const VEHICLES: Vehicle[] = ';
const WORKER = (process.env.PUSH_API_URL || 'https://driveline-dvla-ves-proxy.snatechltd.workers.dev').replace(/\/+$/, '');
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const warn = (text) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${text}` : `Warning: ${text}`);

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

export function parseVehicles(src) {
  const a = src.indexOf(START);
  if (a < 0) throw new Error('Could not find the stock list in ' + DATA_REL);
  const from = a + START.length;
  return JSON.parse(src.slice(from, src.indexOf('];', from) + 1));
}

/** Same illustrative figure the site shows: 60 months, no deposit, 9.9% APR (src/app/utils/finance-display.ts). */
export function monthly(price) {
  if (!Number.isFinite(price) || price < 500) return null;
  const r = 9.9 / 100 / 12;
  const pow = Math.pow(1 + r, 60);
  return Math.round((price * r * pow) / (pow - 1));
}

const onSale = (v) => !v.status || v.status === 'live';
const title = (v) => `${v.year} ${v.make} ${v.model}`;

/** What changed between two stock lists that visitors asked to hear about. */
export function stockChanges(before, after) {
  const old = new Map(before.map((v) => [String(v.id), v]));
  const priceDrops = [];
  const arrivals = [];
  for (const v of after) {
    if (!onSale(v)) continue;
    const prev = old.get(String(v.id));
    if (!prev) {
      arrivals.push({ id: String(v.id), title: title(v), make: v.make, bodyType: v.bodyType, fuelType: v.fuelType, transmission: v.transmission, price: v.price, monthly: monthly(v.price), category: v.category === 'van' ? 'van' : 'car' });
    } else if (onSale(prev) && v.price < prev.price) {
      priceDrops.push({ id: String(v.id), title: title(v), was: prev.price, now: v.price });
    }
  }
  return { priceDrops, arrivals };
}

function report(label, { priceDrops, arrivals }) {
  console.log(`${label}: ${priceDrops.length} price drop(s), ${arrivals.length} new arrival(s).`);
  for (const d of priceDrops) console.log(`  drop     ${d.title}: £${d.was} → £${d.now}`);
  for (const a of arrivals) console.log(`  arrival  ${a.title}: £${a.price}`);
}

/** Sends one change to every signed-up device, page by page. */
async function broadcast(id, { priceDrops, arrivals }, { quietWithoutKey = false } = {}) {
  // PUSH_ADMIN_KEY_FILE: the checks point this elsewhere, so they never pick up the real key.
  const keyFile = process.env.PUSH_ADMIN_KEY_FILE || join(ROOT, '.env.push-admin.local');
  const adminKey = (process.env.PUSH_ADMIN_KEY || (existsSync(keyFile) ? readFileSync(keyFile, 'utf8') : '')).trim();
  if (!adminKey) {
    if (quietWithoutKey) return warn('No admin key (repository secret PUSH_ADMIN_KEY), so no alerts were sent. Add the secret and later changes will be announced.');
    throw new Error('No admin key: set PUSH_ADMIN_KEY or create .env.push-admin.local');
  }
  let cursor;
  let sent = 0;
  for (let round = 0; round < 200; round++) {
    const r = await fetch(WORKER + '/push/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey },
      body: JSON.stringify({ id, priceDrops, arrivals, cursor }),
    });
    if (!r.ok) throw new Error(`Worker answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const out = await r.json();
    if (out.already) {
      console.log('This change was already announced; nothing sent.');
      return;
    }
    sent += out.sent;
    if (out.done) break;
    cursor = out.cursor;
  }
  console.log(`Sent ${sent} notification(s).`);
}

/** Before a deploy: what will visitors see change, compared with the live site? */
async function prepare(liveUrl, outFile) {
  const afterFile = option('--after') ?? VERSION;
  if (!existsSync(afterFile)) return warn(`No ${afterFile}: no alerts this time.`);
  const after = JSON.parse(readFileSync(afterFile, 'utf8'));
  if (!Array.isArray(after.stock)) return warn(`${afterFile} has no car summary: no alerts this time.`);

  let live;
  try {
    const r = await fetch(`${liveUrl}${liveUrl.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    live = await r.json();
  } catch (e) {
    return warn(`Could not read what the live site shows (${e.message}): no alerts this time.`);
  }
  let before = live?.stock;
  let from = live?.hash ?? 'live';
  if (!Array.isArray(before)) {
    // The first deploy with alerts: the live site was built from the committed list.
    const fallback = option('--fallback-file');
    before = parseVehicles(fallback ? readFileSync(fallback, 'utf8') : git('show', `HEAD:./${DATA_REL}`));
    from = 'repo';
    console.log('The live site has no car summary yet: comparing with the committed car list.');
  }
  const found = stockChanges(before, after.stock);
  // Names this change (from what, to what, which day), so the worker never announces it twice in a row.
  const id = `stock ${from}>${after.hash} ${new Date().toISOString().slice(0, 10)}`;
  report(`Compared with the live site (${from} → ${after.hash})`, found);
  writeFileSync(outFile, `${JSON.stringify({ id, ...found })}\n`, 'utf8');
}

/** After a deploy: send what prepare found. */
async function sendPrepared(file) {
  if (!existsSync(file)) return console.log('No alerts were prepared for this deploy: nothing to send.');
  const { id, priceDrops = [], arrivals = [] } = JSON.parse(readFileSync(file, 'utf8'));
  if (!priceDrops.length && !arrivals.length) return console.log('No price drops or new arrivals: nothing to send.');
  report('To announce', { priceDrops, arrivals });
  if (DRY) return console.log('Dry run: nothing sent.');
  await broadcast(id, { priceDrops, arrivals }, { quietWithoutKey: true });
}

/** The committed-list way, while the switch is off. */
async function fromCommits() {
  if (switchedOn()) {
    console.log('STOCK_FROM_HUB is on: customer alerts go out by themselves after each deploy (the deploy\'s last step). Nothing sent.');
    return;
  }
  const commits = git('log', '-2', '--format=%H', '--', DATA_REL).trim().split('\n').filter(Boolean);
  if (commits.length < 2) {
    console.log('Only one version of the stock list exists; nothing to compare.');
    return;
  }
  const [newer, older] = commits;
  const after = parseVehicles(git('show', `${newer}:./${DATA_REL}`));
  const before = parseVehicles(git('show', `${older}:./${DATA_REL}`));
  const found = stockChanges(before, after);
  report(`Stock sync ${newer.slice(0, 7)} (compared with ${older.slice(0, 7)})`, found);
  if (!found.priceDrops.length && !found.arrivals.length) return;
  if (DRY) return console.log('Dry run: nothing sent.');
  await broadcast(newer, found);
}

async function main() {
  if (args.includes('--prepare')) {
    const out = option('--out');
    if (!out) throw new Error('--prepare needs --out <file>');
    return prepare(option('--prepare'), out);
  }
  if (args.includes('--send')) return sendPrepared(option('--send'));
  return fromCommits();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
