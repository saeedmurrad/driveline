import type { Vehicle } from '../models/vehicle.model';

/**
 * SNA Hub's cars as they are now, for the static website (STOCK_FROM_HUB on, browser only, loaded
 * after the page). The build already wrote the cars into the page; this picks up price, status and
 * stock changes made in SNA Hub since that build, until the next build catches up.
 *
 * Same rules as scripts/stock-from-hub.mjs (the build's export): cars on sale, reserved, or sold in
 * the last 7 days; the website's own photo files where the build has them; newest first. It reads
 * only what any visitor may read, with no key and no login, and never writes.
 */

/**
 * Where SNA Hub keeps DriveLine's records. The caller passes the website's own Firebase settings
 * (environment.github-pages.ts: `projectId`, `databaseId`), the same place the build reads.
 */
export interface HubPlace { project: string; database: string }
const OLD_PLACE: HubPlace = { project: 'driveline-car-sales', database: '(default)' };
const DEALER = 'driveline';
const SOLD_DAYS = 7;
/** One answer serves every page opened in the next minute (each read costs the dealer a little). */
const CACHE_KEY = 'driveline:hubStock';
const CACHE_MS = 60_000;
const OWN_PHOTO =
  /^https?:\/\/(?:www\.)?(?:drivelinecarsales\.co\.uk|driveline-car-sales\.web\.app)\/(stock\/[^?#]+?)(?:-(?:480|800|1600)\.webp|\.(?:jpe?g|png))$/i;

/** The website's car fields. SNA Hub's record holds more (its own photo list, who saved it). */
const FIELDS = [
  'id', 'make', 'model', 'derivative', 'year', 'price', 'monthlyPrice', 'mileage', 'transmission', 'fuelType', 'engineSize',
  'doors', 'colour', 'bodyType', 'category', 'description', 'features', 'images', 'thumbnailImage', 'registration',
  'previousOwners', 'motExpiry', 'serviceHistory', 'co2Emissions', 'mpg', 'bhp', 'topSpeedMph', 'isNew', 'isFeatured',
  'dateAdded', 'seats', 'taxRate12Month', 'mpgUrban', 'mpgExtraUrban', 'heightMm', 'lengthMm', 'widthMm',
  'bootSpaceSeatsUpLitres', 'bootSpaceSeatsDownLitres', 'photosPending', 'acceleration0To60Seconds', 'status', 'soldAt',
  'previousPrice', 'priceReducedAt', 'imageTags', 'thumbBlur', 'mainHiRes', 'videoUrl', 'official',
] as const satisfies readonly (keyof Vehicle)[];
// A new Vehicle field must be added above too: this line stops the build until it is.
const everyField: Exclude<keyof Vehicle, (typeof FIELDS)[number]> extends never ? true : never = true;
void everyField;

type Rec = Record<string, unknown>;

function plain(v: unknown): unknown {
  if (!v || typeof v !== 'object') return undefined;
  const x = v as Rec;
  if ('stringValue' in x) return x['stringValue'];
  if ('integerValue' in x) return Number(x['integerValue']);
  if ('doubleValue' in x) return Number(x['doubleValue']);
  if ('booleanValue' in x) return x['booleanValue'];
  if ('nullValue' in x) return null;
  if ('timestampValue' in x) return x['timestampValue'];
  if ('arrayValue' in x) return (((x['arrayValue'] as Rec)['values'] as unknown[]) ?? []).map(plain);
  if ('mapValue' in x) {
    const fields = ((x['mapValue'] as Rec)['fields'] ?? {}) as Rec;
    return Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, plain(f)]));
  }
  return undefined;
}

/** SNA Hub's public cars for DriveLine, as plain records. */
async function readHub(emulator: string | null, place: HubPlace): Promise<Rec[]> {
  const base = emulator ? `http://${emulator}/v1` : 'https://firestore.googleapis.com/v1';
  const values = ['live', 'reserved', 'sold'].map((s) => ({ stringValue: s }));
  // A slow answer must not leave a page saying "Checking": after 8 seconds the built list stands.
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 8000);
  const r = await fetch(`${base}/projects/${place.project}/databases/${place.database}/documents/dealers/${DEALER}:runQuery`, {
    signal: stop.signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'vehicles' }],
        where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'IN', value: { arrayValue: { values } } } },
      },
    }),
  });
  if (!r.ok) throw new Error(`SNA Hub answered ${r.status}`);
  const rows = (await r.json()) as { document?: { name: string; fields?: Rec } }[];
  return rows
    .filter((x) => x.document)
    .map((x) => ({ ...(plain({ mapValue: { fields: x.document!.fields ?? {} } }) as Rec), id: x.document!.name.split('/').pop() }));
}

function cachedOrRead(emulator: string | null, place: HubPlace): Promise<Rec[]> {
  const from = `${emulator ?? ''}|${place.project}/${place.database}`;
  try {
    const hit = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; from: string; recs: Rec[] } | null;
    if (hit && hit.from === from && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit.recs);
  } catch {
    /* no storage: read */
  }
  return readHub(emulator, place).then((recs) => {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), from, recs }));
    } catch {
      /* full or blocked: fine */
    }
    return recs;
  });
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The website's car for one SNA Hub record, or null when it is not shown (or not usable). */
function websiteCar(rec: Rec, has: (path: string) => boolean, cutoff: string): Vehicle | null {
  const car: Rec = {};
  for (const k of FIELDS) if (rec[k] !== undefined && rec[k] !== null) car[k] = rec[k];
  const ok =
    isStr(car['id']) && isStr(car['make']) && isStr(car['model']) && isNum(car['price']) && (car['price'] as number) > 0 &&
    isNum(car['year']) && isNum(car['mileage']) && Array.isArray(car['images']) && isStr(car['dateAdded']) &&
    isStr(car['thumbnailImage']);
  if (!ok) return null;
  if (car['status'] === 'sold' && !(isStr(car['soldAt']) && car['soldAt'] >= cutoff)) return null;
  if (car['status'] === 'live') delete car['status'];
  const photo = (u: unknown) => {
    if (!isStr(u)) return u;
    const m = OWN_PHOTO.exec(u);
    if (!m) return u;
    const local = ['jpg', 'jpeg', 'png'].map((e) => `${m[1]}.${e}`).find(has);
    return local ?? u;
  };
  car['images'] = (car['images'] as unknown[]).map(photo);
  car['thumbnailImage'] = photo(car['thumbnailImage']);
  return car as unknown as Vehicle;
}

/** The same car either way: key order, and "no" versus left out, do not matter. */
function sameCar(a: Vehicle, b: Vehicle): boolean {
  const flat = (v: Vehicle) =>
    JSON.stringify(
      Object.entries(v)
        .filter(([, x]) => x !== false && x !== null && x !== undefined)
        .sort(([x], [y]) => x.localeCompare(y)),
    );
  return flat(a) === flat(b);
}

/**
 * SNA Hub's current list, or null when it shows the same cars as `built` (nothing to change).
 * Cars that did not change keep their built object, so nothing on the page redraws for them.
 */
export async function hubStock(built: readonly Vehicle[], emulator: string | null = null, place: HubPlace = OLD_PLACE): Promise<Vehicle[] | null> {
  const recs = await cachedOrRead(emulator, place);
  const paths = new Set<string>();
  for (const v of built) {
    paths.add(v.thumbnailImage);
    for (const p of v.images ?? []) paths.add(p);
  }
  const cutoff = new Date(Date.now() - SOLD_DAYS * 86_400_000).toISOString().slice(0, 10);
  const cars = recs.map((r) => websiteCar(r, (p) => paths.has(p), cutoff)).filter((c): c is Vehicle => !!c);
  // An empty answer is never what the dealer means (the build refuses it too): keep the page's list.
  if (!cars.length) return null;
  const pos = new Map(built.map((c, i) => [c.id, i]));
  cars.sort(
    (a, b) =>
      b.dateAdded.localeCompare(a.dateAdded) || (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1) || b.id.localeCompare(a.id),
  );
  const byId = new Map(built.map((c) => [c.id, c]));
  const list = cars.map((c) => {
    const was = byId.get(c.id);
    return was && sameCar(was, c) ? was : c;
  });
  const unchanged = list.length === built.length && list.every((c, i) => c === built[i]);
  return unchanged ? null : list;
}

/**
 * Browser tests only: on this computer (localhost), `localStorage.hubStockEmulator = '127.0.0.1:8380'`
 * points the check at a local test database, and turns it on in a build whose switch is off.
 */
export function testEmulator(): string | null {
  try {
    const local = ['localhost', '127.0.0.1'].includes(location.hostname);
    return local ? localStorage.getItem('hubStockEmulator') : null;
  } catch {
    return null;
  }
}
