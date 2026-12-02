/**
 * DriveLine branding for stock photos (runs in `npm run sync:stock`, after the photo tagger and
 * before the photo optimiser). Every photo that is not branded yet goes through the photo tool on
 * this Mac (~/StudioProjects/tools/iopaint, see its README):
 *
 *   - old Fengate Car Sales signs are removed, reflections in paint and glass too
 *   - outside shots of the whole car go on the DriveLine studio background
 *   - interior, detail and close-up shots get a small DriveLine badge in the top-right corner
 *
 * Each car's main photo is also branded at 1600 px (X-1600.webp), so the optimiser does not
 * fetch an unbranded high-resolution copy.
 *
 * scripts/stock-photo-branding.json records, per photo, the original it was made from and the
 * branded result. The stock fetcher uses it to keep branded photos when the source photo has not
 * changed, so each photo is processed once. Unbranded originals are kept in the tool's
 * originals/driveline folder before they are replaced.
 *
 * Without the tool (or off macOS) nothing is changed and the photos still to brand are listed.
 *
 * Usage:
 *   node scripts/brand-stock-photos.mjs                  brand photos that are not branded yet
 *   node scripts/brand-stock-photos.mjs --dry-run        only list what would be branded
 *   node scripts/brand-stock-photos.mjs --apply <run>    use a reviewed run (<run>/final, <run>/sources.json)
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'src/app/data/vehicles.data.ts');
const PUBLIC = join(ROOT, 'public');
const MANIFEST = join(ROOT, 'scripts/stock-photo-branding.json');
const TOOL = process.env.DRIVELINE_PHOTO_TOOL || join(homedir(), 'StudioProjects/tools/iopaint');
const CLASSIFIER = join(ROOT, 'node_modules/.cache/driveline/classify-photos');
const BACKUP = join(TOOL, 'originals', 'driveline');
const START = 'export const VEHICLES: Vehicle[] = ';
const ORIGIN = 'https://www.fengatecarsales.co.uk';
const UA = 'Mozilla/5.0 (compatible; DriveLineStockSync/1.0; +https://fengatecarsales.co.uk)';
const HI_RES = 1600;

const md5 = (file) => createHash('md5').update(readFileSync(file)).digest('hex');
const stem = (name) => name.replace(/\.[a-z]+$/i, '');

function loadVehicles() {
  const src = readFileSync(DATA, 'utf8');
  const a = src.indexOf(START) + START.length;
  return JSON.parse(src.slice(a, src.indexOf('];', a) + 1));
}

function loadManifest() {
  return existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { photos: {} };
}

function saveManifest(m) {
  const photos = Object.fromEntries(Object.entries(m.photos).sort(([x], [y]) => x.localeCompare(y)));
  writeFileSync(MANIFEST, JSON.stringify({ about: 'Written by scripts/brand-stock-photos.mjs. original/branded are MD5s of the photo file before and after branding.', photos }, null, 1) + '\n');
}

/** Photos on the site that are not branded yet: [{ name, rel, tag, pos, car }]. */
function photosToBrand(vehicles, manifest) {
  const todo = [];
  for (const v of vehicles) {
    (v.images ?? []).forEach((rel, pos) => {
      if (/^https?:/.test(rel) || !existsSync(join(PUBLIC, rel))) return;
      const name = basename(rel);
      const entry = manifest.photos[name];
      if (entry && md5(join(PUBLIC, rel)) === entry.branded) return;
      todo.push({ name, rel, tag: v.imageTags?.[pos] ?? '', pos, car: v.id });
    });
  }
  return todo;
}

/** The main photo at high resolution from the source site, when it is the same photo as ours. */
async function fetchHiRes(car, rel, out) {
  try {
    const n = Number(/-(\d+)\.[a-z]+$/i.exec(basename(rel))?.[1]);
    const api = await (await fetch(`${ORIGIN}/v1/vehicles/stock/${car}`, { headers: { 'User-Agent': UA } })).json();
    const img = api.images?.[n - 1];
    const url = img && (img.i1920x1440 || img.full || img.i1128x846);
    if (!url) return false;
    const buf = Buffer.from(await (await fetch(url.startsWith('http') ? url : ORIGIN + url, { headers: { 'User-Agent': UA } })).arrayBuffer());
    const [x, y] = await Promise.all([sharp(buf).resize(8, 6).raw().toBuffer(), sharp(join(PUBLIC, rel)).resize(8, 6).raw().toBuffer()]);
    if (x.reduce((s, val, i) => s + Math.abs(val - y[i]), 0) / x.length >= 25) return false;
    await sharp(buf).resize({ width: HI_RES, withoutEnlargement: true }).webp({ quality: 92 }).toFile(out);
    return true;
  } catch {
    return false;
  }
}

/** Copies branded results from a run into public/, keeping the originals and recording both. */
async function apply(run, todo, manifest) {
  const looks = {};
  for (const line of readFileSync(join(run, 'report.tsv'), 'utf8').split('\n').slice(1)) {
    const [file, , , result] = line.split('\t');
    if (file) looks[file] = result === 'studio' ? 'studio' : 'badge';
  }
  const sources = existsSync(join(run, 'sources.json')) ? JSON.parse(readFileSync(join(run, 'sources.json'), 'utf8')) : null;
  mkdirSync(BACKUP, { recursive: true });
  let done = 0;
  const skipped = [];
  for (const p of todo) {
    const branded = join(run, 'final', `${stem(p.name)}.jpg`);
    const target = join(PUBLIC, p.rel);
    const original = md5(target);
    if (!existsSync(branded) || (sources && sources[p.name] !== original)) {
      skipped.push(p.name);
      continue;
    }
    if (!existsSync(join(BACKUP, p.name))) copyFileSync(target, join(BACKUP, p.name));
    copyFileSync(branded, target);
    const entry = { original, branded: md5(target), look: looks[p.name] ?? 'badge' };
    const big = join(run, 'final', `${stem(p.name)}-${HI_RES}.jpg`);
    const bigTarget = join(PUBLIC, dirname(p.rel), `${stem(p.name)}-${HI_RES}.webp`);
    if (p.pos === 0 && (existsSync(big) || existsSync(bigTarget))) {
      if (existsSync(bigTarget) && !existsSync(join(BACKUP, basename(bigTarget)))) copyFileSync(bigTarget, join(BACKUP, basename(bigTarget)));
      // No branded high-resolution copy: enlarge the branded photo, so an old unbranded one is not left in place.
      const from = existsSync(big) ? sharp(big) : sharp(target).resize({ width: HI_RES });
      await from.webp({ quality: 80, effort: 5 }).toFile(bigTarget);
      entry.hiRes = md5(bigTarget);
    }
    manifest.photos[p.name] = entry;
    done++;
  }
  saveManifest(manifest);
  console.log(`Branded photos: ${done} applied${skipped.length ? `, ${skipped.length} skipped (no result, or the photo changed since the run): ${skipped.slice(0, 12).join(', ')}${skipped.length > 12 ? ' …' : ''}` : ''}.`);
  const left = join(run, 'check', 'left.txt');
  if (existsSync(left) && readFileSync(left, 'utf8').trim()) {
    console.warn(`Check these by hand, the photo check still read sign text in them:\n${readFileSync(left, 'utf8')}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const vehicles = loadVehicles();
  const manifest = loadManifest();
  const todo = photosToBrand(vehicles, manifest);
  if (!todo.length) {
    console.log('Photo branding: every stock photo is branded.');
    return;
  }
  if (args.includes('--dry-run')) {
    const cars = new Set(todo.map((p) => p.car));
    console.log(`Photo branding: ${todo.length} photos of ${cars.size} cars to brand (${todo.filter((p) => p.tag === 'e').length} outside shots).`);
    return;
  }
  const applyAt = args.indexOf('--apply');
  if (applyAt >= 0) {
    await apply(args[applyAt + 1], todo, manifest);
    return;
  }
  const brandAll = join(TOOL, 'brand-all.sh');
  if (process.platform !== 'darwin' || !existsSync(brandAll) || !existsSync(CLASSIFIER)) {
    console.warn(`Photo branding skipped: the photo tool is not on this computer. ${todo.length} photos still show the old yard; run npm run sync:stock on the Mac with ${TOOL}.`);
    return;
  }
  const run = join(TOOL, 'runs', `driveline-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  const photos = join(run, 'photos');
  mkdirSync(photos, { recursive: true });
  const sources = {};
  for (const p of todo) {
    copyFileSync(join(PUBLIC, p.rel), join(photos, p.name));
    sources[p.name] = md5(join(PUBLIC, p.rel));
    if (p.pos === 0) await fetchHiRes(p.car, p.rel, join(photos, `${stem(p.name)}-${HI_RES}.webp`));
  }
  writeFileSync(join(run, 'sources.json'), JSON.stringify(sources));
  // Photos without a type from the tagger get the badge only (safe for any kind of photo).
  writeFileSync(join(run, 'photos.tsv'), todo.map((p) => [p.name, p.tag || 'd', p.pos, p.car].join('\t')).join('\n') + '\n');
  console.log(`Photo branding: ${todo.length} photos, working in ${run}`);
  const r = spawnSync('bash', [brandAll, photos, join(run, 'photos.tsv'), run, CLASSIFIER], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.warn('Photo branding failed; the photos were left as they were.');
    return;
  }
  await apply(run, todo, manifest);
}

await main();
