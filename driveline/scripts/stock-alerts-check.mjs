#!/usr/bin/env node
/**
 * Checks that customer alerts follow SNA Hub's stock (scripts/send-stock-alerts.mjs --prepare / --send),
 * end to end on this computer: test copies of the cars in a LOCAL Firestore emulator, a stand-in for
 * the live site, the real worker code (workers/dvla-ves-proxy) with throwaway keys and a memory store,
 * and stand-in browsers that decrypt what they receive. Nothing reaches the real worker, the real
 * subscribers or the real database; the real admin key file is never read. Files go under tmp/.
 *
 *   npm run test:stock-alerts
 * (= firebase emulators:exec --only firestore --config firebase.alt-ports.json … "node scripts/stock-alerts-check.mjs")
 * The emulator needs Java 21 or newer, e.g. JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home".
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../workers/dvla-ves-proxy/worker.js';
import { alertStock, currentCars } from './stock-from-hub.mjs';
import { monthly } from './send-stock-alerts.mjs';
import { emulatorHost, hubShape, newHubCar, putCars } from './lib/hub-stock-seed.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUN = Date.now();
const TMP = join(ROOT, 'tmp/stock-alerts-check');
emulatorHost();
mkdirSync(TMP, { recursive: true });
const file = (name) => join(TMP, `${RUN}-${name}`);

let passed = 0;
const failed = [];
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ` (${detail})`}`);
}

const ADMIN = 'test-admin-key';
const NO_KEY_FILE = file('no-such-key-file');
let workerUrl = 'http://127.0.0.1:9';

/** Runs a script as the deploy would, never with the real worker or the real key. */
function run(script, args, env = {}) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(ROOT, 'scripts', script), ...args], {
      env: { ...process.env, PUSH_API_URL: workerUrl, PUSH_ADMIN_KEY: '', PUSH_ADMIN_KEY_FILE: NO_KEY_FILE, GITHUB_ACTIONS: '', ...env },
    });
    let out = '';
    child.stdout.on('data', (b) => (out += b));
    child.stderr.on('data', (b) => (out += b));
    child.on('close', (code) => done({ code, out }));
  });
}
const alerts = (args, env) => run('send-stock-alerts.mjs', args, env);

/** A small local http server; `handle(req, body)` returns [status, json]. */
async function serve(handle) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const [status, answer, type = 'application/json'] = await handle(req, Buffer.concat(chunks));
    res.writeHead(status, { 'Content-Type': type });
    res.end(typeof answer === 'string' || Buffer.isBuffer(answer) ? answer : JSON.stringify(answer));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((ok) => server.close(ok)) };
}

// ---- Test cars: today's list in the emulator, then the dealer's changes in SNA Hub ----
const realFile = readFileSync(join(ROOT, 'src/app/data/vehicles.data.ts'), 'utf8');
const current = currentCars(realFile);
const live = current.filter((c) => !c.status || c.status === 'live');
const [dropped, untouched, reservedNow] = live;
const today = new Date().toISOString().slice(0, 10);
const NEW_ID = 'test-alert-new-car';

await putCars(current.map(hubShape));
await putCars([
  { ...hubShape(dropped), price: dropped.price - 500 },
  { ...hubShape(reservedNow), price: reservedNow.price - 300, status: 'reserved' },
  newHubCar(NEW_ID, today),
]);

// ---- The build: the export now writes the car summary into stock-version.json ----
const ver = file('stock-version.json');
let r = await run('stock-from-hub.mjs', ['--out', file('vehicles.data.ts'), '--version-out', ver]);
check('export runs', r.code === 0, r.out.slice(-300));
const built = JSON.parse(readFileSync(ver, 'utf8'));
check('stock-version.json lists a car summary for every car', Array.isArray(built.stock) && built.stock.length === built.cars, `${built.stock?.length} vs ${built.cars}`);
const dSum = built.stock.find((c) => c.id === dropped.id);
// `u` is the car's SNA Hub save time, for SNA Hub's "changes not on your website yet"; alerts ignore it.
check('the summary has the new price and only the details alerts and SNA Hub use',
  dSum?.price === dropped.price - 500 && Object.keys(dSum).every((k) => ['id', 'year', 'make', 'model', 'price', 'status', 'bodyType', 'fuelType', 'transmission', 'category', 'u'].includes(k)),
  JSON.stringify(dSum));
check('the summary marks the reserved car', built.stock.find((c) => c.id === reservedNow.id)?.status === 'reserved');
check('the summary stays small (under 20 kB)', JSON.stringify(built).length < 20_000, `${JSON.stringify(built).length} bytes`);

// ---- Before the deploy: compare with the live site ----
const liveSite = await serve((req) => {
  if (req.url.startsWith('/with-summary/')) return [200, { hash: 'livehash00000000', cars: current.length, source: 'SNA Hub', stock: alertStock(current) }];
  if (req.url.startsWith('/no-summary/')) return [200, { hash: 'livehash00000000', cars: current.length, source: 'SNA Hub' }];
  return [404, { error: 'not found' }];
});

const pending = file('alerts.json');
r = await alerts(['--prepare', `${liveSite.url}/with-summary/stock-version.json`, '--after', ver, '--out', pending]);
check('prepare runs', r.code === 0, r.out);
const found = existsSync(pending) ? JSON.parse(readFileSync(pending, 'utf8')) : {};
check('finds the price drop', found.priceDrops?.length === 1 && found.priceDrops[0].id === dropped.id && found.priceDrops[0].was === dropped.price && found.priceDrops[0].now === dropped.price - 500, JSON.stringify(found.priceDrops));
check('finds the new arrival with its monthly figure', found.arrivals?.length === 1 && found.arrivals[0].id === NEW_ID && found.arrivals[0].monthly === monthly(13995) && found.arrivals[0].bodyType === 'Estate', JSON.stringify(found.arrivals));
check('a car that became reserved is not announced', !JSON.stringify(found).includes(`"${reservedNow.id}"`));
check('names the change from the live hash to the new one', found.id === `stock livehash00000000>${built.hash} ${today}`, found.id);
check('says what it found', /1 price drop\(s\), 1 new arrival\(s\)/.test(r.out), r.out);

const pending2 = file('alerts-first.json');
r = await alerts(['--prepare', `${liveSite.url}/no-summary/stock-version.json`, '--after', ver, '--out', pending2, '--fallback-file', join(ROOT, 'src/app/data/vehicles.data.ts')]);
const found2 = existsSync(pending2) ? JSON.parse(readFileSync(pending2, 'utf8')) : {};
check('first deploy (live site has no summary): compares with the committed list instead',
  r.code === 0 && /no car summary yet/.test(r.out) && found2.priceDrops?.length === 1 && found2.arrivals?.length === 1 && found2.id?.startsWith('stock repo>'), r.out);

const pending3 = file('alerts-unreachable.json');
r = await alerts(['--prepare', 'http://127.0.0.1:9/stock-version.json', '--after', ver, '--out', pending3]);
check('live site unreachable: no alerts this time, the deploy carries on', r.code === 0 && !existsSync(pending3) && /Could not read what the live site shows/.test(r.out), r.out);
r = await alerts(['--prepare', `${liveSite.url}/missing/stock-version.json`, '--after', ver, '--out', pending3]);
check('live site answers 404: no alerts this time', r.code === 0 && !existsSync(pending3) && /answered 404/.test(r.out), r.out);

const same = file('stock-version-same.json');
writeFileSync(same, JSON.stringify({ hash: 'livehash00000000', stock: alertStock(current) }));
const pending4 = file('alerts-none.json');
r = await alerts(['--prepare', `${liveSite.url}/with-summary/stock-version.json`, '--after', same, '--out', pending4]);
check('nothing changed: nothing to announce', r.code === 0 && /0 price drop\(s\), 0 new arrival\(s\)/.test(r.out), r.out);
await liveSite.close();

// ---- The real worker code, a stand-in push service and stand-in browsers ----
const enc = new TextEncoder();
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
async function fakeBrowser(endpoint) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (salt, ikm, info, len) => {
    const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
  };
  return {
    subscription: { endpoint, keys: { p256dh: Buffer.from(pub).toString('base64url'), auth: Buffer.from(auth).toString('base64url') } },
    async read(body) {
      const salt = body.slice(0, 16);
      const serverPub = body.slice(21, 21 + body[20]);
      const serverKey = await crypto.subtle.importKey('raw', serverPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, pair.privateKey, 256));
      const ikm = await hkdf(auth, shared, cat(enc.encode('WebPush: info\0'), pub, serverPub), 32);
      const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
      const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
      const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, body.slice(21 + body[20])));
      return JSON.parse(new TextDecoder().decode(plain.slice(0, -1))).notification;
    },
  };
}

const pushes = [];
const pushService = await serve((req, body) => { pushes.push({ path: req.url, body: new Uint8Array(body) }); return [201, '']; });
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const store = new Map();
const env = {
  PUSH_KV: {
    get: async (k, type) => (store.has(k) ? (type === 'json' ? JSON.parse(store.get(k)) : store.get(k)) : null),
    put: async (k, v) => void store.set(k, v),
    delete: async (k) => void store.delete(k),
    list: async ({ prefix, limit = 1000, cursor }) => {
      const all = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const from = cursor ? Number(cursor) : 0;
      const complete = from + limit >= all.length;
      return { keys: all.slice(from, from + limit).map((name) => ({ name })), list_complete: complete, cursor: complete ? undefined : String(from + limit) };
    },
  },
  VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)),
  VAPID_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey('raw', vapid.publicKey)).toString('base64url'),
  PUSH_ADMIN_KEY: ADMIN,
  ALLOW_LOCAL_PUSH: '1',
  FIREBASE_PROJECT_ID: 'driveline-car-sales',
};
const broadcasts = [];
const localWorker = await serve(async (req, body) => {
  if (req.url === '/push/broadcast') broadcasts.push(JSON.parse(body.toString() || '{}'));
  const request = new Request(`http://worker.test${req.url}`, { method: req.method, headers: req.headers, body: req.method === 'POST' ? body : undefined });
  const res = await worker.fetch(request, env, { waitUntil() {} });
  return [res.status, await res.text()];
});
workerUrl = localWorker.url;

const people = {
  followsDropped: await fakeBrowser(`${pushService.url}/follows-dropped`),
  savedEstateSearch: await fakeBrowser(`${pushService.url}/saved-estate-search`),
  followsUntouched: await fakeBrowser(`${pushService.url}/follows-untouched`),
  followsReserved: await fakeBrowser(`${pushService.url}/follows-reserved`),
};
const signUp = (who, body) => fetch(`${workerUrl}/push/subscribe`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://drivelinecarsales.co.uk' },
  body: JSON.stringify({ subscription: people[who].subscription, ...body }),
}).then((x) => x.json());
const signed = [
  await signUp('followsDropped', { vehicleIds: [dropped.id] }),
  await signUp('savedEstateSearch', { searches: [{ make: 'Skoda', bodyType: 'Estate', maxPrice: 15000 }] }),
  await signUp('followsUntouched', { vehicleIds: [untouched.id] }),
  await signUp('followsReserved', { vehicleIds: [reservedNow.id] }),
];
check('four test devices signed up on the local worker', signed.every((s) => s.ok), JSON.stringify(signed));

// ---- After the deploy: send ----
r = await alerts(['--send', pending], { PUSH_ADMIN_KEY: ADMIN });
check('send runs', r.code === 0, r.out);
check('sends 2 notifications', /Sent 2 notification\(s\)/.test(r.out), r.out);
check('the worker got the change with its name', broadcasts[0]?.id === found.id && broadcasts[0]?.priceDrops?.length === 1 && broadcasts[0]?.arrivals?.length === 1);
const got = (who) => pushes.filter((p) => p.path === `/${who.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
const shown = got('followsDropped')[0] && await people.followsDropped.read(got('followsDropped')[0].body);
const price = (n) => `£${n.toLocaleString('en-GB')}`;
check('a customer following the car gets "Price drop" with the new and old price',
  got('followsDropped').length === 1 && shown?.title === 'Price drop' && shown.body.includes(price(dropped.price - 500)) && shown.body.includes(price(dropped.price)) && shown.data?.url === `/vehicle/${dropped.id}`,
  JSON.stringify(shown));
const shownNew = got('savedEstateSearch')[0] && await people.savedEstateSearch.read(got('savedEstateSearch')[0].body);
check('a customer whose saved search matches gets "Just arrived"',
  got('savedEstateSearch').length === 1 && shownNew?.title === 'Just arrived' && shownNew.body.includes('Skoda Octavia') && shownNew.data?.url === `/vehicle/${NEW_ID}`,
  JSON.stringify(shownNew));
check('a customer following an unchanged car gets nothing', got('followsUntouched').length === 0);
check('a customer following the car that became reserved gets nothing', got('followsReserved').length === 0);

const before = pushes.length;
r = await alerts(['--send', pending], { PUSH_ADMIN_KEY: ADMIN });
check('sending the same change again sends nothing', r.code === 0 && /already announced/.test(r.out) && pushes.length === before, r.out);
r = await alerts(['--send', pending]);
check('no admin key: warns, sends nothing, the deploy carries on', r.code === 0 && /No admin key/.test(r.out) && pushes.length === before, r.out);
r = await alerts(['--send', pending], { GITHUB_ACTIONS: 'true' });
check('missing key in the deploy is a ::warning:: line', /::warning::No admin key/.test(r.out), r.out);
r = await alerts(['--send', pending, '--dry'], { PUSH_ADMIN_KEY: ADMIN });
check('--dry prints and sends nothing', r.code === 0 && /Dry run: nothing sent/.test(r.out) && pushes.length === before, r.out);
r = await alerts(['--send', pending4], { PUSH_ADMIN_KEY: ADMIN });
check('no changes: nothing to send', r.code === 0 && /nothing to send/.test(r.out) && pushes.length === before, r.out);
r = await alerts(['--send', file('never-written.json')], { PUSH_ADMIN_KEY: ADMIN });
check('nothing prepared (SNA Hub not read): nothing to send', r.code === 0 && /No alerts were prepared/.test(r.out), r.out);
r = await alerts(['--send', pending], { PUSH_ADMIN_KEY: 'wrong-key' });
const wrongKeyFailed = r.code !== 0 && /403/.test(r.out);
check('a wrong admin key fails the step visibly', wrongKeyFailed, r.out);

// ---- The old way while the switch is off; it stops while the switch is on ----
const onSwitch = file('stock-source-on.ts');
writeFileSync(onSwitch, 'export const STOCK_FROM_HUB = true;\n');
const offSwitch = file('stock-source-off.ts');
writeFileSync(offSwitch, 'export const STOCK_FROM_HUB = false;\n');
const sentBefore = broadcasts.length;
r = await alerts([], { STOCK_SWITCH_FILE: onSwitch, PUSH_ADMIN_KEY: ADMIN });
check('alerts:send while the switch is on explains and sends nothing', r.code === 0 && /go out by themselves after each deploy/.test(r.out) && broadcasts.length === sentBefore, r.out);
r = await alerts(['--dry'], { STOCK_SWITCH_FILE: offSwitch });
check('alerts:send while the switch is off still compares commits (dry run)', r.code === 0 && /(Stock sync [0-9a-f]{7}|Only one version)/.test(r.out) && broadcasts.length === sentBefore, r.out);

// ---- The deploy workflow: part 1 before the build, part 2 after Firebase Hosting ----
const wf = readFileSync(join(ROOT, '../.github/workflows/deploy-website.yml'), 'utf8');
const at = (s) => wf.indexOf(s);
check('workflow prepares after reading SNA Hub and before building',
  at('scripts/stock-from-hub.mjs --if-on') < at('--prepare https://driveline-car-sales.web.app/stock-version.json') && at('--prepare https://') < at('npm run build:gh-pages') && wf.includes("if: steps.hubstock.outputs.wrote == 'true'\n        working-directory: driveline\n        run: node scripts/send-stock-alerts.mjs --prepare"));
check('workflow sends after the Firebase deploy, with the key from the repository secret',
  at('id: firebase') > 0 && at('id: firebase') < at('--send "$RUNNER_TEMP/stock-alerts.json"') && wf.includes("if: ${{ !cancelled() && steps.firebase.outcome == 'success' }}") && wf.includes('PUSH_ADMIN_KEY: ${{ secrets.PUSH_ADMIN_KEY }}'));

await localWorker.close();
await pushService.close();
console.log(`\n${passed} passed, ${failed.length} failed`);
if (failed.length) {
  for (const f of failed) console.log(`  FAIL ${f}`);
  process.exit(1);
}
