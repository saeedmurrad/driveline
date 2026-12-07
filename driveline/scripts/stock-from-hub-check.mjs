#!/usr/bin/env node
/**
 * Checks for "the website's cars from SNA Hub" (scripts/stock-from-hub.mjs and the browser's
 * src/app/services/hub-stock.ts), on a LOCAL Firestore emulator with test copies of the cars.
 * It never writes the real car file or the real switch: everything it writes is under tmp/.
 *
 *   npm run test:stock-hub
 * (= firebase emulators:exec --only firestore --config firebase.alt-ports.json … "node scripts/stock-from-hub-check.mjs")
 * The emulator needs Java 21 or newer, e.g. JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home".
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changes, currentCars, fileText, hubCars, hubPlace, mergedTemplate, orderLike, photoFor, sourceHash, websiteCar, websiteList } from './stock-from-hub.mjs';
import { emulatorHost, hubShape, newHubCar, putCars } from './lib/hub-stock-seed.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TMP = join(ROOT, 'tmp/stock-hub-check');
const host = emulatorHost();
mkdirSync(TMP, { recursive: true });

let passed = 0;
const failed = [];
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed.push(`${name}${detail ? `: ${detail}` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ` (${detail})`}`);
}
const body = (t) => t.slice(t.indexOf('export const VEHICLES'));
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const today = day(0);
const realFile = readFileSync(join(ROOT, 'src/app/data/vehicles.data.ts'), 'utf8');
const realSwitch = readFileSync(join(ROOT, 'src/app/data/stock-source.ts'), 'utf8');
const current = currentCars(realFile);

/** Runs the export as the deploy would (not blocking: the stand-in servers below must keep answering). */
function cli(args, env = {}) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(ROOT, 'scripts/stock-from-hub.mjs'), ...args], { env: { ...process.env, ...env } });
    let out = '';
    child.stdout.on('data', (b) => (out += b));
    child.stderr.on('data', (b) => (out += b));
    child.on('close', (code) => done({ code, out }));
  });
}
/** A tiny local server answering every request with `body` (stands in for SNA Hub or the deployed site). */
async function serve(answer) {
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(answer));
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `127.0.0.1:${server.address().port}`, close: () => new Promise((ok) => server.close(ok)) };
}

// ------------------------------------------------------------- pure rules
console.log('\nRules');
const has = (p) => p === 'stock/driveline/10541-01.jpg';
check('own photo (800 webp) becomes the website file', photoFor('https://drivelinecarsales.co.uk/stock/driveline/10541-01-800.webp', has) === 'stock/driveline/10541-01.jpg');
check('own photo on www and web.app too', photoFor('https://www.drivelinecarsales.co.uk/stock/driveline/10541-01-480.webp', has) === 'stock/driveline/10541-01.jpg'
  && photoFor('https://driveline-car-sales.web.app/stock/driveline/10541-01-1600.webp', has) === 'stock/driveline/10541-01.jpg');
check('own photo the repo lacks keeps its address', photoFor('https://drivelinecarsales.co.uk/stock/driveline/99999-01-800.webp', has) === 'https://drivelinecarsales.co.uk/stock/driveline/99999-01-800.webp');
const storage = 'https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg?alt=media';
check('SNA Hub storage photo keeps its address', photoFor(storage, has) === storage);
check('another site\'s photo keeps its address', photoFor('https://example.com/stock/driveline/10541-01-800.webp', has) === 'https://example.com/stock/driveline/10541-01-800.webp');

const base = hubShape(current.find((c) => c.images.length));
check('SNA Hub\'s own fields are left out', (() => { const c = websiteCar(base, { has: () => true, today }).car; return c && !('photos' in c) && !('updatedBy' in c) && !('photoTags' in c) && !('updatedAt' in c); })());
check('"live" is not written (the website leaves it out)', !('status' in websiteCar(base, { has: () => true, today }).car));
check('a car with no price is left out with the reason', websiteCar({ ...base, price: undefined }, { today }).reason === 'no price');
check('a car with price 0 is left out', /price/.test(websiteCar({ ...base, price: 0 }, { today }).reason ?? ''));
check('a car with an unreadable date added is left out', /dateAdded/.test(websiteCar({ ...base, dateAdded: 'soon' }, { today }).reason ?? ''));
check('sold 3 days ago stays (shown as sold)', websiteCar({ ...base, status: 'sold', soldAt: day(-3) }, { has: () => true, today }).car?.status === 'sold');
check('sold 10 days ago drops off', websiteCar({ ...base, status: 'sold', soldAt: day(-10) }, { today }).gone === true);
check('sold with no sale date drops off', websiteCar({ ...base, status: 'sold', soldAt: undefined }, { today }).gone === true);
const tpl = mergedTemplate([{ a: 1, b: 1, d: 1 }, { a: 1, c: 1, d: 1 }]);
check('new car layout follows the file\'s field order', JSON.stringify(Object.keys(orderLike({ d: 1, z: 1, c: 1, a: 1, b: 1 }, tpl))) === '["a","b","c","d","z"]');

// ------------------------------------------------------------- today's 65 cars
console.log('\nToday\'s cars in SNA Hub');
await putCars(current.map(hubShape));
let recs = await hubCars();
check('the emulator holds the 65 test cars', recs.length === current.length, `${recs.length}`);
let built = websiteList(recs, { current });
check('the export writes exactly today\'s car list', body(fileText(built.cars)) === body(realFile));
let r = await cli(['--check']);
check('--check: "Same cars", nothing written', r.code === 0 && /Same cars as the current list/.test(r.out), r.out.slice(-300));
const out = join(TMP, 'vehicles.data.ts');
const ver = join(TMP, 'stock-version.json');
rmSync(out, { force: true });
r = await cli(['--out', out, '--version-out', ver]);
check('writing to a test file gives the same list', r.code === 0 && existsSync(out) && body(readFileSync(out, 'utf8')) === body(realFile), r.out.slice(-300));
const v = existsSync(ver) ? JSON.parse(readFileSync(ver, 'utf8')) : {};
check('stock-version.json names the list', v.cars === current.length && v.hash === sourceHash(recs) && v.source === 'SNA Hub');
// SNA Hub's "changes not on your website yet" compares each car's save time with these.
check('stock-version.json gives each car its SNA Hub save time (ms, ISO)', Array.isArray(v.stock) && v.stock.length === current.length
  && v.stock.every((s) => s.u === '2026-12-05T21:23:00.000Z'), JSON.stringify(v.stock?.[0]));
check('stock-version.json: nothing left out', Array.isArray(v.left) && v.left.length === 0, JSON.stringify(v.left));
check('the fingerprint does not depend on photo files or the car file', sourceHash(recs) === sourceHash([...recs].reverse()));
check('the real car file was not touched', readFileSync(join(ROOT, 'src/app/data/vehicles.data.ts'), 'utf8') === realFile);

const { hubStock } = await import('../src/app/services/hub-stock.ts');
globalThis.sessionStorage?.clear?.();
check('browser: same cars → nothing to change', (await hubStock(current, host)) === null);

// ------------------------------------------------------------- changes made in SNA Hub
console.log('\nChanges made in SNA Hub');
const [a, b, c, d, e] = current.filter((x) => x.images.length && !x.status);
const N = newHubCar('20001', today);
await putCars([
  { ...hubShape(a), price: a.price - 500, previousPrice: a.price, priceReducedAt: today },
  { ...hubShape(b), status: 'reserved' },
  { ...hubShape(c), status: 'sold', soldAt: day(-3) },
  { ...hubShape(d), status: 'sold', soldAt: day(-10) },
  { ...hubShape(e), status: 'draft' },
  N,
  { ...newHubCar('20002', today), price: null, make: 'Broken' },
]);
recs = await hubCars();
check('drafts are never read (65 + 2 new - 1 draft)', recs.length === current.length + 1, `${recs.length}`);
built = websiteList(recs, { current });
const got = new Map(built.cars.map((x) => [x.id, x]));
check('price cut shows, with the old price', got.get(a.id)?.price === a.price - 500 && got.get(a.id)?.previousPrice === a.price);
check('reserved shows as reserved', got.get(b.id)?.status === 'reserved');
check('sold 3 days ago shows as sold', got.get(c.id)?.status === 'sold');
check('sold 10 days ago is gone', !got.has(d.id));
check('draft is gone', !got.has(e.id));
check('new car is first (added today)', built.cars[0]?.id === N.id);
check('new car keeps its SNA Hub photo addresses', got.get(N.id)?.images[0] === N.images[0]);
check('new car: "photos pending: no" left out, "featured: no" kept like the file', !('photosPending' in got.get(N.id)) && got.get(N.id)?.isFeatured === false);
check('new car laid out in the file\'s field order', Object.keys(got.get(N.id)).indexOf('make') === 1 && Object.keys(got.get(N.id)).indexOf('isFeatured') > Object.keys(got.get(N.id)).indexOf('dateAdded'));
check('car with no price is left out and named', !got.has('20002') && built.left.some((l) => l.startsWith('20002 (Broken Octavia): no price')), built.left.join('; '));
check('every other car is unchanged', built.cars.filter((x) => ![a.id, b.id, c.id, N.id].includes(x.id)).every((x) => JSON.stringify(x) === JSON.stringify(current.find((y) => y.id === x.id))));
const words = changes(current, built.cars);
check('the change list says what changed', words.some((l) => l.startsWith(`new: ${N.id}`)) && words.some((l) => l.startsWith(`gone: ${d.id}`)) && words.some((l) => l.includes(`price ${a.price} → ${a.price - 500}`)), words.join(' | '));
r = await cli(['--check']);
check('--check lists the changes and the left-out car', r.code === 0 && /left out: 20002/.test(r.out) && /6 change\(s\)/.test(r.out), r.out.slice(-400));
rmSync(ver, { force: true });
r = await cli(['--out', join(TMP, 'vehicles.changed.ts'), '--version-out', ver]);
const v2 = existsSync(ver) ? JSON.parse(readFileSync(ver, 'utf8')) : {};
const savedN = recs.find((x) => String(x.id) === N.id)?.updatedAt;
check('stock-version.json: the new car carries its own save time', !!savedN && v2.stock?.find((s) => String(s.id) === N.id)?.u === new Date(savedN).toISOString(),
  `${savedN} vs ${v2.stock?.find((s) => String(s.id) === N.id)?.u}`);
check('stock-version.json names the left-out car and why (SNA Hub shows it as "cannot go on the website")',
  JSON.stringify(v2.left) === JSON.stringify([{ id: '20002', why: 'no price' }]), JSON.stringify(v2.left));

const flat = (x) => JSON.stringify(Object.entries(x).filter(([, y]) => y !== false && y != null).sort(([p], [q]) => p.localeCompare(q)));
globalThis.sessionStorage?.clear?.();
const browser = await hubStock(current, host);
check('browser: picks up the same changes as the build', !!browser && browser.length === built.cars.length && browser.every((x, i) => x.id === built.cars[i].id && flat(x) === flat(built.cars[i])),
  browser ? `${browser.length} vs ${built.cars.length}` : 'no change seen');
check('browser: unchanged cars keep the page\'s own objects', !!browser && browser.filter((x) => ![a.id, b.id, c.id, N.id].includes(x.id)).every((x) => current.includes(x)));

// ------------------------------------------------------------- the build's guard rails
console.log('\nGuard rails');
const empty = await serve([{ readTime: new Date().toISOString() }]);
rmSync(out, { force: true });
r = await cli(['--out', out, '--version-out', ver], { FIRESTORE_EMULATOR_HOST: empty.url });
check('no cars at all: refused, nothing written', r.code === 1 && /no cars/.test(r.out) && !existsSync(out), r.out.slice(-300));
await empty.close();
const ghOut = join(TMP, 'github-output.txt');
writeFileSync(ghOut, '');
// Test copies of the switch file, off and on (the real switch is left as it is, whichever way it is set).
const offSwitch = join(TMP, 'stock-source.off.ts');
writeFileSync(offSwitch, realSwitch.replace(/STOCK_FROM_HUB = (true|false)/, 'STOCK_FROM_HUB = false'));
const onSwitch = join(TMP, 'stock-source.on.ts');
writeFileSync(onSwitch, realSwitch.replace(/STOCK_FROM_HUB = (true|false)/, 'STOCK_FROM_HUB = true'));
r = await cli(['--if-on', '--out', out, '--version-out', ver], { GITHUB_OUTPUT: ghOut, STOCK_SWITCH_FILE: offSwitch });
check('switch off: --if-on writes nothing', r.code === 0 && /is off/.test(r.out) && !existsSync(out), r.out.slice(-300));
check('switch off: the evening "only if changed" check says "no change"', /changed=false/.test((await cli(['--changed-since', 'http://127.0.0.1:9/x'], { GITHUB_OUTPUT: ghOut, STOCK_SWITCH_FILE: offSwitch })).out));
const hash = sourceHash(recs);
const same = await serve({ hash });
writeFileSync(ghOut, '');
r = await cli(['--changed-since', `http://${same.url}/stock-version.json`], { GITHUB_OUTPUT: ghOut, STOCK_SWITCH_FILE: onSwitch });
check('switch on, site up to date: no rebuild', r.code === 0 && readFileSync(ghOut, 'utf8').trim() === 'changed=false', r.out.slice(-300));
await same.close();
const older = await serve({ hash: 'an-older-list' });
writeFileSync(ghOut, '');
r = await cli(['--changed-since', `http://${older.url}/stock-version.json`], { GITHUB_OUTPUT: ghOut, STOCK_SWITCH_FILE: onSwitch });
check('switch on, SNA Hub changed: rebuild', r.code === 0 && readFileSync(ghOut, 'utf8').trim() === 'changed=true', r.out.slice(-300));
await older.close();
writeFileSync(ghOut, '');
r = await cli(['--changed-since', 'http://127.0.0.1:9/stock-version.json'], { GITHUB_OUTPUT: ghOut, STOCK_SWITCH_FILE: onSwitch });
check('switch on, site\'s list unknown: rebuild', r.code === 0 && readFileSync(ghOut, 'utf8').trim() === 'changed=true', r.out.slice(-300));
writeFileSync(ghOut, '');
r = await cli(['--if-on', '--out', out, '--version-out', ver], { GITHUB_OUTPUT: ghOut, STOCK_SWITCH_FILE: onSwitch });
check('switch on: --if-on writes the list and tells the deploy', r.code === 0 && existsSync(out) && /wrote=true/.test(readFileSync(ghOut, 'utf8')), r.out.slice(-300));

// SNA Hub keeps each dealer in a database of its own: the build reads the place the website's settings name.
const place = hubPlace(`firebase: { projectId: 'snatech-hub', databaseId: 'driveline' }`);
check('the settings name the project and the dealer\'s database', place.project === 'snatech-hub' && place.database === 'driveline', JSON.stringify(place));
check('settings without a database mean the project\'s main one', hubPlace(`projectId: 'driveline-car-sales',`).database === '(default)');
const live = hubPlace();
check('the website\'s own settings are read', /^[a-z0-9-]+$/.test(live.project) && !!live.database, JSON.stringify(live));
const own = newHubCar('dealerdb1', new Date().toISOString().slice(0, 10));
await putCars([own], 'driveline');
const fromOwn = await hubCars({ emulator: host, project: 'driveline-car-sales', database: 'driveline' });
check('the cars are read from the dealer\'s own database, not the main one', fromOwn.length === 1 && fromOwn[0].id === 'dealerdb1', `${fromOwn.length} cars`);
globalThis.sessionStorage?.clear?.();
const openPage = await hubStock(current, host, { project: 'driveline-car-sales', database: 'driveline' });
check('an open page reads the dealer\'s own database too', !!openPage && openPage.some((c) => c.id === 'dealerdb1'), openPage ? `${openPage.length} cars` : 'null');

const visitor = await fetch(`http://${host}/v1/projects/driveline-car-sales/databases/(default)/documents/dealers/driveline:runQuery`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'vehicles' }] } }),
});
check('a visitor asking for every car (drafts too) is refused by the rules', visitor.status === 403, `${visitor.status}`);
check('the real car file and switch were not touched', readFileSync(join(ROOT, 'src/app/data/vehicles.data.ts'), 'utf8') === realFile
  && readFileSync(join(ROOT, 'src/app/data/stock-source.ts'), 'utf8') === realSwitch);

console.log(`\n${passed} passed, ${failed.length} failed`);
if (failed.length) {
  for (const f of failed) console.log(`  FAIL ${f}`);
  process.exit(1);
}
