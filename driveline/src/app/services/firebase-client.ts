import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { FirebaseStorage } from 'firebase/storage';
import { environment } from '../../environments/environment';

/**
 * Lazily loads Firebase only when it is needed (a form is sent, or /hub opens), so the
 * public pages do not pay for the SDK.
 *
 * Local testing against the Firebase emulators: open the site on localhost with
 * `?emulators=1` once (remembered for the browser session).
 */
let appPromise: Promise<FirebaseApp> | null = null;
let dbPromise: Promise<Firestore> | null = null;
let authPromise: Promise<Auth> | null = null;
let storagePromise: Promise<FirebaseStorage> | null = null;

export function firebaseConfigured(): boolean {
  return !!environment.firebase;
}

/**
 * Emulator ports, or null for the real project. Localhost only: `?emulators=1` uses the
 * standard ports, `?emulators=alt` the ones in firebase.alt-ports.json (for when another
 * project's emulators hold the standard ones). Remembered for the browser session.
 */
function emulatorPorts(): { firestore: number; auth: number; storage: number } | null {
  if (typeof window === 'undefined') return null;
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  if (!local) return null;
  try {
    const asked = new URLSearchParams(window.location.search).get('emulators');
    if (asked === '1' || asked === 'alt') sessionStorage.setItem('dl.emulators', asked);
    const mode = sessionStorage.getItem('dl.emulators');
    if (mode === 'alt') return { firestore: 8380, auth: 9399, storage: 9599 };
    if (mode === '1') return { firestore: 8080, auth: 9099, storage: 9199 };
    return null;
  } catch {
    return null;
  }
}

export function useEmulators(): boolean {
  return emulatorPorts() !== null;
}

function app(): Promise<FirebaseApp> {
  if (!environment.firebase) return Promise.reject(new Error('Firebase is not configured'));
  appPromise ??= import('firebase/app').then(({ initializeApp, getApps }) =>
    getApps()[0] ?? initializeApp(environment.firebase!),
  );
  return appPromise;
}

export function firestore(): Promise<Firestore> {
  dbPromise ??= Promise.all([app(), import('firebase/firestore')]).then(([a, fs]) => {
    // The dealer's own database in SNA Hub's project, when the settings name one.
    const id = environment.firebase?.databaseId;
    const db = id && id !== '(default)' ? fs.getFirestore(a, id) : fs.getFirestore(a);
    const ports = emulatorPorts();
    if (ports) fs.connectFirestoreEmulator(db, '127.0.0.1', ports.firestore);
    return db;
  });
  return dbPromise;
}

export function firebaseAuth(): Promise<Auth> {
  authPromise ??= Promise.all([app(), import('firebase/auth')]).then(([a, au]) => {
    const auth = au.getAuth(a);
    const ports = emulatorPorts();
    if (ports) au.connectAuthEmulator(auth, `http://127.0.0.1:${ports.auth}`, { disableWarnings: true });
    return auth;
  });
  return authPromise;
}

/** Photo and logo files (used by the Hub only). */
export function firebaseStorage(): Promise<FirebaseStorage> {
  storagePromise ??= Promise.all([app(), import('firebase/storage')]).then(([a, st]) => {
    const storage = st.getStorage(a);
    const ports = emulatorPorts();
    if (ports) st.connectStorageEmulator(storage, '127.0.0.1', ports.storage);
    return storage;
  });
  return storagePromise;
}
