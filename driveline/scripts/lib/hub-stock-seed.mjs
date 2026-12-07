/**
 * Test helpers for the "cars from SNA Hub" checks: puts SNA Hub-shaped copies of the website's cars
 * into a LOCAL Firestore emulator (never the real database: it refuses to run without
 * FIRESTORE_EMULATOR_HOST pointing at this computer).
 */
const PROJECT = 'driveline-car-sales';
const SITE = 'https://drivelinecarsales.co.uk/';

export function emulatorHost() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host || !/^(127\.0\.0\.1|localhost):\d+$/.test(host)) {
    throw new Error('These checks run only against a local Firestore emulator (FIRESTORE_EMULATOR_HOST=127.0.0.1:8380).');
  }
  return host;
}

/** A plain value in Firestore's REST form. Date → timestamp. */
export function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
}

const hubPhoto = (p, w) => (/^stock\/.+\.jpg$/.test(p ?? '') ? `${SITE}${p.replace(/\.jpg$/, `-${w}.webp`)}` : p);

/** What SNA Hub holds for a website car (as its stock import wrote them on 5 Dec 2026). */
export function hubShape(car) {
  return {
    ...car,
    images: car.images.map((p) => hubPhoto(p, 800)),
    thumbnailImage: hubPhoto(car.thumbnailImage, 480),
    status: car.status ?? 'live',
    photosPending: !!car.photosPending,
    photos: car.images.map((p) => ({ m: hubPhoto(p, 800), s: hubPhoto(p, 480), tag: 'exterior' })),
    photoTags: car.imageTags ?? '',
    updatedAt: new Date('2026-12-05T21:23:00Z'),
    updatedBy: 'test-import',
  };
}

const docName = (id, database) => `projects/${PROJECT}/databases/${database}/documents/dealers/driveline/vehicles/${id}`;

/**
 * Writes whole car records (replacing any earlier test copy with the same id) in the emulator.
 * `database`: the project's main one, or a dealer's own (SNA Hub keeps each dealer in one).
 */
export async function putCars(cars, database = '(default)') {
  const host = emulatorHost();
  for (let i = 0; i < cars.length; i += 400) {
    const writes = cars.slice(i, i + 400).map(({ id, ...rest }) => ({ update: { name: docName(id, database), fields: toValue(rest).mapValue.fields } }));
    const r = await fetch(`http://${host}/v1/projects/${PROJECT}/databases/${database}/documents:commit`, {
      method: 'POST',
      // "owner" is the emulator's own admin pass: test setup skips the rules, the checks then read as a visitor.
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
      body: JSON.stringify({ writes }),
    });
    if (!r.ok) throw new Error(`Test cars not written: ${r.status} ${await r.text()}`);
  }
}

/** A car added in SNA Hub today, with its photo in the project's storage. */
export function newHubCar(id, today) {
  const photo = (n) => `https://firebasestorage.googleapis.com/v0/b/driveline-car-sales.firebasestorage.app/o/dealers%2Fdriveline%2Fvehicles%2F${id}%2F17650${n}-abc123.jpg?alt=media&token=test-${n}`;
  return {
    id, make: 'Skoda', model: 'Octavia', derivative: '1.5 TSI SE L Estate 5dr', year: 2021, price: 13995, mileage: 31200,
    transmission: 'Manual', fuelType: 'Petrol', engineSize: 1.5, doors: 5, colour: 'Blue', bodyType: 'Estate', category: 'car',
    description: 'Test car added in SNA Hub.', features: ['Sat nav', 'Heated seats'], images: [photo(1), photo(2)],
    thumbnailImage: photo(1).replace('-abc123.jpg', '-abc123-s.jpg'), registration: 'TE21 STK', previousOwners: 1,
    motExpiry: '2027-03-01', serviceHistory: 'Full', dateAdded: today, isFeatured: false, status: 'live', photosPending: false,
    photos: [{ m: photo(1), s: photo(1), tag: 'exterior' }], photoTags: 'e', updatedAt: new Date(), updatedBy: 'test-staff',
  };
}
