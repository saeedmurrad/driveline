import type { FirebaseWebConfig } from './firebase-config';
/**
 * A dealer website whose stock and details come from the Hub (Firestore), not from files
 * baked into the build. Which dealer is shown is decided by the web address (see
 * DealerContextService); on localhost use `?dealer=ID`.
 *
 *   npx ng serve --configuration tenant          # local, with ?emulators=1 for the emulators
 */
export const environment = {
  production: true,
  useStaticData: false,
  /** Read the dealer and stock from Firestore. */
  firestoreTenant: true,
  platformApiUrl: '',
  defaultDealerSlug: 'driveline',
  /** Vehicle check worker. Locally, scripts/mock-vehicle-apis.mjs answers on this port. */
  dvlaLookupUrl: 'http://127.0.0.1:4320',
  dvlaApiKey: '',
  web3formsAccessKey: '',
  pushApiUrl: '',
  vapidPublicKey: '',
  firebase: {
    apiKey: 'AIzaSyBG6NwNdjP9DhkY4wFXMbAo1HzxS2KHs94',
    authDomain: 'driveline-car-sales.firebaseapp.com',
    projectId: 'driveline-car-sales',
    storageBucket: 'driveline-car-sales.firebasestorage.app',
    messagingSenderId: '419788300851',
    appId: '1:419788300851:web:25e67c03a232f59b413946',
  } as FirebaseWebConfig | null,
};
