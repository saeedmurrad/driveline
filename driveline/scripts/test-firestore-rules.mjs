/**
 * Checks firestore.rules against the local Firebase emulators (never the real project).
 *
 *   npm run test:rules
 *   (= firebase emulators:exec --only auth,firestore "node scripts/test-firestore-rules.mjs")
 *
 * Creates throwaway users in the Auth emulator and data in the Firestore emulator only.
 */
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  addDoc, arrayUnion, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs,
  getFirestore, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';

const PROJECT = process.env.GCLOUD_PROJECT || 'driveline-car-sales';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const FS = process.env.FIRESTORE_EMULATOR_HOST;
if (!AUTH || !FS) {
  console.error('Run through the emulators: npm run test:rules');
  process.exit(1);
}

const app = initializeApp({ projectId: PROJECT, apiKey: 'emulator' });
const auth = getAuth(app);
connectAuthEmulator(auth, `http://${AUTH}`, { disableWarnings: true });
const db = getFirestore(app);
const [fsHost, fsPort] = FS.split(':');
connectFirestoreEmulator(db, fsHost, Number(fsPort));

/** Emulator-only helpers (owner access bypasses rules). */
async function emulatorUser(email) {
  const call = (method) =>
    fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=emulator`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'test-only-pw', returnSecureToken: true }),
    }).then((r) => r.json());
  // On emulators that are already running the user may exist from an earlier run.
  return (await call('signUp')).localId ?? (await call('signInWithPassword')).localId;
}
async function asOwnerSetStaff(uid) {
  const url = `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/staff/${uid}`;
  await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: { role: { stringValue: 'admin' } } }),
  });
}

let failed = 0;
async function expect(label, shouldAllow, fn) {
  let allowed = true;
  try {
    await fn();
  } catch (e) {
    allowed = false;
    if (!String(e?.code ?? e).includes('permission-denied')) console.log(`    (${e?.code ?? e})`);
  }
  const ok = allowed === shouldAllow;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} → ${allowed ? 'allowed' : 'denied'}`);
}

const lead = {
  type: 'test-drive', subject: 'Test drive: 2019 Audi A6', name: 'Test Buyer', email: 'buyer@example.test',
  phone: '07700 900123', message: 'Saturday morning please', page: '/vehicle/10475',
  vehicleId: '10475', vehicleLabel: '2019 Audi A6 Avant', status: 'new', notes: [], createdAt: serverTimestamp(),
};

const staffUid = await emulatorUser('staff@example.test');
await emulatorUser('stranger@example.test');
await asOwnerSetStaff(staffUid);

// Public visitor
let leadId;
await expect('visitor sends a valid enquiry', true, async () => {
  leadId = (await addDoc(collection(db, 'leads'), lead)).id;
});
await expect('visitor sends one without phone or email', false, () => addDoc(collection(db, 'leads'), { ...lead, email: '', phone: '' }));
await expect('visitor pre-sets status to won', false, () => addDoc(collection(db, 'leads'), { ...lead, status: 'won' }));
await expect('visitor adds an unknown field', false, () => addDoc(collection(db, 'leads'), { ...lead, admin: true }));
await expect('visitor sends a 6000-character message', false, () => addDoc(collection(db, 'leads'), { ...lead, message: 'x'.repeat(6000) }));
await expect('visitor fakes the time', false, () => addDoc(collection(db, 'leads'), { ...lead, createdAt: new Date(2020, 0, 1) }));
await expect('visitor reads leads', false, () => getDocs(collection(db, 'leads')));
await expect('visitor reads one lead', false, () => getDoc(doc(db, 'leads', leadId)));
await expect('visitor deletes a lead', false, () => deleteDoc(doc(db, 'leads', leadId)));
await expect('visitor makes themself staff', false, () => setDoc(doc(db, 'staff', 'x'), { role: 'admin' }));

// Signed in, not staff
await signInWithEmailAndPassword(auth, 'stranger@example.test', 'test-only-pw');
await expect('non-staff reads leads', false, () => getDocs(collection(db, 'leads')));
await expect('non-staff changes status', false, () =>
  updateDoc(doc(db, 'leads', leadId), { status: 'lost', updatedAt: serverTimestamp(), updatedBy: 'stranger@example.test' }));
await expect('non-staff adds themself to staff', false, () => setDoc(doc(db, 'staff', auth.currentUser.uid), { role: 'admin' }));
await signOut(auth);

// Staff
await signInWithEmailAndPassword(auth, 'staff@example.test', 'test-only-pw');
await expect('staff reads own staff entry', true, () => getDoc(doc(db, 'staff', staffUid)));
await expect('staff lists leads', true, () => getDocs(collection(db, 'leads')));
await expect('staff sets status to contacted', true, () =>
  updateDoc(doc(db, 'leads', leadId), { status: 'contacted', updatedAt: serverTimestamp(), updatedBy: 'staff@example.test' }));
await expect('staff adds a note', true, () =>
  updateDoc(doc(db, 'leads', leadId), {
    notes: arrayUnion({ at: new Date().toISOString(), by: 'staff@example.test', text: 'Called, booked Sat 10am' }),
    updatedAt: serverTimestamp(), updatedBy: 'staff@example.test',
  }));
await expect('staff sets an unknown status', false, () =>
  updateDoc(doc(db, 'leads', leadId), { status: 'maybe', updatedAt: serverTimestamp(), updatedBy: 'staff@example.test' }));
await expect('staff edits what the customer sent', false, () =>
  updateDoc(doc(db, 'leads', leadId), { message: 'changed', updatedAt: serverTimestamp(), updatedBy: 'staff@example.test' }));
await expect('staff signs a change as someone else', false, () =>
  updateDoc(doc(db, 'leads', leadId), { status: 'won', updatedAt: serverTimestamp(), updatedBy: 'boss@example.test' }));
await expect('staff deletes a lead', false, () => deleteDoc(doc(db, 'leads', leadId)));
await signOut(auth);

// Visit counter (same REST call the website makes)
const commit = (fieldTransforms, day = '2026-11-10') =>
  fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{ transform: { document: `projects/${PROJECT}/databases/(default)/documents/stats/${day}`, fieldTransforms } }] }),
  }).then(async (r) => { if (!r.ok) throw Object.assign(new Error(await r.text()), { code: r.status === 403 ? 'permission-denied' : r.status }); });
const inc = (fieldPath, n = 1) => ({ fieldPath, increment: { integerValue: String(n) } });
await expect('visitor counts a first page view (new day)', true, () =>
  commit([inc('views'), inc('visits'), inc('pages.`home`'), inc('sources.`google`'), inc('devices.`mobile`')]));
await expect('visitor counts a car page view', true, () => commit([inc('views'), inc('pages.`vehicle`'), inc('cars.`10475`')]));
await expect('visitor adds 1000 views at once', false, () => commit([inc('views', 1000)]));
await expect('visitor bumps two pages in one go', false, () => commit([inc('views'), inc('pages.`home`'), inc('pages.`cars`')]));
await expect('visitor lowers the count', false, () => commit([inc('views', -1)]));
await expect('visitor writes a made-up day id', false, () => commit([inc('views')], 'hello'));
await expect('visitor reads the stats', false, () => getDoc(doc(db, 'stats', '2026-11-10')));
await expect('visitor deletes the stats', false, () => deleteDoc(doc(db, 'stats', '2026-11-10')));
await signInWithEmailAndPassword(auth, 'staff@example.test', 'test-only-pw');
await expect('staff reads the stats', true, async () => {
  const snap = await getDoc(doc(db, 'stats', '2026-11-10'));
  const d = snap.data();
  if (d.views !== 2 || d.visits !== 1 || d.cars['10475'] !== 1) throw new Error('unexpected counts ' + JSON.stringify(d));
});
await signOut(auth);

// ---------- Multi-dealer: dealers, their stock, enquiries and photos ----------
// Uses its own made-up dealers (rules-a, rules-b), in the emulator only.
async function asOwnerSet(path, fields) {
  await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) }),
  });
}
const as = async (email) => {
  if (auth.currentUser) await signOut(auth);
  if (email) await signInWithEmailAndPassword(auth, email, 'test-only-pw');
};
const dealerA = await emulatorUser('rules-a@example.test');
const dealerB = await emulatorUser('rules-b@example.test');
const superUid = await emulatorUser('rules-super@example.test');
await asOwnerSet(`staff/${dealerA}`, { dealerId: 'rules-a' });
await asOwnerSet(`staff/${dealerB}`, { dealerId: 'rules-b' });
await asOwnerSet(`staff/${superUid}`, { role: 'super' });

const site = (email, extra = {}) => ({
  name: 'Rules Test Dealer', plan: 'showroom', domains: [], theme: 'default', brandColour: '#112233', logoUrl: '',
  phone: '', whatsapp: '', email: '', address: {}, social: {}, openingHours: [], homeHeadline: '', homeIntro: '',
  financeText: '', warrantyText: '', reviews: [], updatedAt: serverTimestamp(), updatedBy: LOGIN_ID[email] ?? email, ...extra,
});
const car = (email, extra = {}) => ({
  make: 'Testmake', model: 'Rules', derivative: '', year: 2020, price: 5000, mileage: 1000, status: 'live', category: 'car',
  description: '', features: [], images: [], updatedAt: serverTimestamp(), updatedBy: LOGIN_ID[email] ?? email, ...extra,
});
const A = 'rules-a@example.test', B = 'rules-b@example.test', S = 'rules-super@example.test';
// The dealer record and the adverts are public: they name who changed them by login id, never by email address.
const LOGIN_ID = { [A]: dealerA, [B]: dealerB, [S]: superUid };

await as(A);
await expect('dealer creates a dealer', false, () => setDoc(doc(db, 'dealers', 'rules-new'), site(A)));
await as(S);
await expect('SNA Tech creates dealer A', true, () => setDoc(doc(db, 'dealers', 'rules-a'), site(S)));
await expect('SNA Tech creates dealer B', true, () => setDoc(doc(db, 'dealers', 'rules-b'), site(S)));
await expect('SNA Tech creates a dealer with a bad id', false, () => setDoc(doc(db, 'dealers', 'Bad Id!'), site(S)));
await expect('SNA Tech deletes a dealer', false, () => deleteDoc(doc(db, 'dealers', 'rules-b')));

await as(A);
await expect('dealer A edits its own website details', true, () => setDoc(doc(db, 'dealers', 'rules-a'), site(A, { phone: '01632 960000' })));
await expect('dealer A upgrades its own plan', false, () => setDoc(doc(db, 'dealers', 'rules-a'), site(A, { plan: 'group' })));
await expect('dealer A changes its own web addresses', false, () => setDoc(doc(db, 'dealers', 'rules-a'), site(A, { domains: ['drivelinecarsales.co.uk'] })));
await expect('dealer A signs a change as someone else', false, () => setDoc(doc(db, 'dealers', 'rules-a'), site('boss@example.test')));
await expect('dealer A puts its email address on its public website details', false, () => setDoc(doc(db, 'dealers', 'rules-a'), site(A, { updatedBy: A })));
await expect('dealer A edits dealer B\'s website', false, () => setDoc(doc(db, 'dealers', 'rules-b'), site(A)));
await expect('dealer A adds a vehicle', true, () => setDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'live-1'), car(A)));
await expect('dealer A puts its email address on a public advert', false, () => setDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'live-mail'), car(A, { updatedBy: A })));
await expect('dealer A adds a draft', true, () => setDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'draft-1'), car(A, { status: 'draft' })));
await expect('dealer A adds a vehicle with a made-up status', false, () => setDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'bad'), car(A, { status: 'hot' })));
await expect('dealer A adds a vehicle with no make', false, () => setDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'bad'), car(A, { make: '' })));
await expect('dealer A lists its own stock, drafts included', true, async () => {
  const snap = await getDocs(collection(db, 'dealers', 'rules-a', 'vehicles'));
  if (snap.size !== 2) throw new Error('expected 2, got ' + snap.size);
});
await expect('dealer A adds a vehicle to dealer B', false, () => setDoc(doc(db, 'dealers', 'rules-b', 'vehicles', 'x'), car(A)));
await expect('dealer A reads dealer B\'s enquiries', false, () => getDocs(collection(db, 'dealers', 'rules-b', 'leads')));
await expect('dealer A reads DriveLine\'s enquiries', false, () => getDocs(collection(db, 'leads')));
await expect('dealer A reads DriveLine\'s visitor numbers', false, () => getDoc(doc(db, 'stats', '2026-11-10')));
await expect('dealer A makes itself SNA Tech', false, () => setDoc(doc(db, 'staff', dealerA), { role: 'super' }));

await as(B);
await expect('dealer B changes dealer A\'s vehicle', false, () => setDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'live-1'), car(B, { price: 1 })));
await expect('dealer B deletes dealer A\'s vehicle', false, () => deleteDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'live-1')));
await expect('dealer B reads dealer A\'s draft', false, () => getDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'draft-1')));
await expect('dealer B lists all of dealer A\'s stock', false, () => getDocs(collection(db, 'dealers', 'rules-a', 'vehicles')));

await as(null);
const { query, where } = await import('firebase/firestore');
await expect('visitor reads a dealer\'s website details', true, () => getDoc(doc(db, 'dealers', 'rules-a')));
await expect('visitor reads a vehicle that is on sale', true, () => getDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'live-1')));
await expect('visitor lists the vehicles on show', true, async () => {
  const snap = await getDocs(query(collection(db, 'dealers', 'rules-a', 'vehicles'), where('status', 'in', ['live', 'reserved', 'sold'])));
  if (snap.size !== 1) throw new Error('expected 1, got ' + snap.size);
});
await expect('visitor reads a draft', false, () => getDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'draft-1')));
await expect('visitor lists everything, drafts included', false, () => getDocs(collection(db, 'dealers', 'rules-a', 'vehicles')));
await expect('visitor changes a vehicle', false, () => setDoc(doc(db, 'dealers', 'rules-a', 'vehicles', 'live-1'), car('x@example.test')));
await expect('visitor changes a dealer\'s website', false, () => setDoc(doc(db, 'dealers', 'rules-a'), site('x@example.test')));
let dealerLeadId;
await expect('visitor sends an enquiry to dealer A', true, async () => {
  dealerLeadId = (await addDoc(collection(db, 'dealers', 'rules-a', 'leads'), lead)).id;
});
await expect('visitor sends an enquiry to a dealer that does not exist', false, () => addDoc(collection(db, 'dealers', 'rules-nobody', 'leads'), lead));
await expect('visitor reads dealer A\'s enquiries', false, () => getDocs(collection(db, 'dealers', 'rules-a', 'leads')));

await as(A);
await expect('dealer A reads its own enquiries', true, () => getDocs(collection(db, 'dealers', 'rules-a', 'leads')));
await expect('dealer A updates its own enquiry', true, () =>
  updateDoc(doc(db, 'dealers', 'rules-a', 'leads', dealerLeadId), { status: 'contacted', updatedAt: serverTimestamp(), updatedBy: A }));
await expect('dealer A deletes an enquiry', false, () => deleteDoc(doc(db, 'dealers', 'rules-a', 'leads', dealerLeadId)));
await as(B);
await expect('dealer B updates dealer A\'s enquiry', false, () =>
  updateDoc(doc(db, 'dealers', 'rules-a', 'leads', dealerLeadId), { status: 'lost', updatedAt: serverTimestamp(), updatedBy: B }));

await as(S);
await expect('SNA Tech lists dealer A\'s stock', true, () => getDocs(collection(db, 'dealers', 'rules-a', 'vehicles')));
await expect('SNA Tech edits dealer B\'s vehicle list', true, () => setDoc(doc(db, 'dealers', 'rules-b', 'vehicles', 'by-super'), car(S)));
await expect('SNA Tech changes dealer A\'s plan', true, () => setDoc(doc(db, 'dealers', 'rules-a'), site(S, { plan: 'forecourt', phone: '01632 960000' })));
await expect('SNA Tech reads dealer A\'s enquiries', true, () => getDocs(collection(db, 'dealers', 'rules-a', 'leads')));
await expect('SNA Tech reads DriveLine\'s enquiries', true, () => getDocs(collection(db, 'leads')));
await expect('SNA Tech deletes an enquiry', false, () => deleteDoc(doc(db, 'dealers', 'rules-a', 'leads', dealerLeadId)));

// Photos (storage.rules). Needs the Storage emulator: add "storage" to --only.
const ST = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
if (ST) {
  const { connectStorageEmulator, deleteObject, getBytes, getStorage, ref, uploadBytes } = await import('firebase/storage');
  const storage = getStorage(app, `gs://${PROJECT}.firebasestorage.app`);
  const [stHost, stPort] = ST.split(':');
  connectStorageEmulator(storage, stHost, Number(stPort));
  const image = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const put = (path, type = 'image/png', bytes = image) => uploadBytes(ref(storage, path), bytes, { contentType: type });
  await as(A);
  await expect('dealer A uploads a photo to its own folder', true, () => put('dealers/rules-a/vehicles/live-1/a.png'));
  await expect('dealer A uploads a file that is not an image', false, () => put('dealers/rules-a/vehicles/live-1/a.html', 'text/html'));
  await expect('dealer A uploads a 9 MB photo', false, () => put('dealers/rules-a/vehicles/live-1/big.png', 'image/png', new Uint8Array(9 * 1024 * 1024)));
  await expect('dealer A uploads into dealer B\'s folder', false, () => put('dealers/rules-b/vehicles/x/a.png'));
  await expect('dealer A uploads outside the dealers folder', false, () => put('other/a.png'));
  await as(B);
  await expect('dealer B deletes dealer A\'s photo', false, () => deleteObject(ref(storage, 'dealers/rules-a/vehicles/live-1/a.png')));
  await expect('dealer B replaces dealer A\'s photo', false, () => put('dealers/rules-a/vehicles/live-1/a.png'));
  await as(null);
  await expect('visitor views a photo', true, () => getBytes(ref(storage, 'dealers/rules-a/vehicles/live-1/a.png')));
  await expect('visitor uploads a photo', false, () => put('dealers/rules-a/vehicles/live-1/v.png'));
  await expect('visitor deletes a photo', false, () => deleteObject(ref(storage, 'dealers/rules-a/vehicles/live-1/a.png')));
  await as(S);
  await expect('SNA Tech uploads a photo for dealer B', true, () => put('dealers/rules-b/site/logo.png'));
  await as(A);
  await expect('dealer A deletes its own photo', true, () => deleteObject(ref(storage, 'dealers/rules-a/vehicles/live-1/a.png')));
  await as(null);
} else {
  console.log('SKIP  photo (storage) rules: the Storage emulator is not running');
}

await deleteApp(app);
console.log(failed ? `\n${failed} rule check(s) failed.` : '\nAll rule checks passed.');
process.exit(failed ? 1 : 0);
