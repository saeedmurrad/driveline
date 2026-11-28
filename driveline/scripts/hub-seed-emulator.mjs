/**
 * Fills the LOCAL Firebase emulators with made-up dealers and logins for testing the Hub.
 * It refuses to run unless the emulator addresses are set, so it can never touch the
 * real project.
 *
 *   export JAVA_HOME=/opt/homebrew/opt/openjdk@21 PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH"
 *   npx firebase emulators:start --only auth,firestore,storage --project driveline-car-sales
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node scripts/hub-seed-emulator.mjs
 *
 * Logins (password for all: test-only-pw):
 *   super@example.test     SNA Tech, every dealer
 *   demo@example.test      Demo Motors (Showroom plan)
 *   other@example.test     Other Autos (Forecourt plan)
 *   driveline@example.test DriveLine staff, as they are today (no dealer set up)
 */
const PROJECT = process.env.GCLOUD_PROJECT || 'driveline-car-sales';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const FS = process.env.FIRESTORE_EMULATOR_HOST;
if (!AUTH || !FS || !/^(127\.0\.0\.1|localhost):/.test(AUTH) || !/^(127\.0\.0\.1|localhost):/.test(FS)) {
  console.error('Emulators only: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST to local addresses.');
  process.exit(1);
}

const PASSWORD = 'test-only-pw';
const docs = `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;

function toValue(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
}

async function put(path, data) {
  const r = await fetch(`${docs}/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: toValue(data).mapValue.fields }),
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
}

async function user(email) {
  const call = (method) =>
    fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=emulator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
    }).then((r) => r.json());
  const made = await call('signUp');
  return made.localId ?? (await call('signInWithPassword')).localId;
}

const week = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
function dealer(name, plan, extra = {}) {
  return {
    name, plan, tagline: '', domains: [], logoUrl: '', brandColour: '#2563eb', theme: 'default',
    phone: '01632 960001', whatsapp: '07700 900001', email: 'sales@example.test',
    address: { line1: '1 Test Road', line2: '', town: 'Testville', county: 'Testshire', postcode: 'TE5 7ST' },
    openingHours: week.map((day) => ({ day, open: day === 'Sunday' ? '' : '09:00', close: day === 'Sunday' ? '' : '18:00' })),
    bankHolidayNote: '', social: { facebook: '', instagram: '', x: '', tiktok: '', youtube: '' },
    homeHeadline: '', homeIntro: '', financeText: '', warrantyText: '', reviews: [],
    ...extra,
  };
}

function vehicle(n, status = 'live') {
  return {
    make: 'Testmake', model: `Model ${n}`, derivative: '1.0 Test', year: 2019, price: 5000 + n * 250, mileage: 30000 + n * 1000,
    transmission: 'Manual', fuelType: 'Petrol', engineSize: 1, doors: 5, colour: 'Blue', bodyType: 'Hatchback', category: 'car',
    description: 'Test vehicle for checking the Hub.', features: ['Test feature'], images: [], thumbnailImage: '', photosPending: true,
    registration: `TE57 T${String(n).padStart(2, '0')}`.replace(' ', ''), previousOwners: 1, motExpiry: '2027-01-01', serviceHistory: 'Full',
    dateAdded: '2026-11-01', status,
  };
}

// Start clean: empties the EMULATOR's Firestore only (the address was checked above).
await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });

const superUid = await user('super@example.test');
const demoUid = await user('demo@example.test');
const otherUid = await user('other@example.test');
const drivelineUid = await user('driveline@example.test');

await put(`staff/${superUid}`, { role: 'super' });
await put(`staff/${demoUid}`, { dealerId: 'demo-motors' });
await put(`staff/${otherUid}`, { dealerId: 'other-autos' });
await put(`staff/${drivelineUid}`, { role: 'admin' });

await put('dealers/demo-motors', dealer('Demo Motors', 'showroom'));
await put('dealers/other-autos', dealer('Other Autos', 'forecourt', { brandColour: '#059669' }));

// Demo Motors starts two short of its Showroom limit, so the limit can be reached by hand.
const count = Number(process.env.DEMO_VEHICLES ?? 13);
for (let n = 1; n <= count; n++) await put(`dealers/demo-motors/vehicles/seed-${n}`, vehicle(n));
await put('dealers/demo-motors/vehicles/seed-draft', vehicle(90, 'draft'));
await put('dealers/other-autos/vehicles/seed-1', vehicle(1));

const lead = (name) => ({
  type: 'contact', subject: 'Test enquiry', name, email: 'customer@example.test', phone: '07700 900123',
  message: 'Test enquiry for checking the Hub.', page: '/contact', status: 'new', notes: [],
});
const stamp = { createdAt: { timestampValue: new Date().toISOString() } };
for (const [path, name] of [
  ['dealers/demo-motors/leads/seed-1', 'Demo Customer'],
  ['dealers/other-autos/leads/seed-1', 'Other Customer'],
  ['leads/seed-1', 'DriveLine Test Customer'],
]) {
  await fetch(`${docs}/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: { ...toValue(lead(name)).mapValue.fields, ...stamp } }),
  });
}

console.log(`Seeded the emulators: 2 dealers, ${count + 2} vehicles, 3 enquiries, 4 logins (password ${PASSWORD}).`);
