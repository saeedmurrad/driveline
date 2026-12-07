export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  /**
   * The Firestore database the website reads and writes in that project. Left out: the project's
   * main database, "(default)". SNA Hub keeps each dealer in a database of its own (DriveLine:
   * "driveline" in project snatech-hub, from the switch-over in December 2026).
   */
  databaseId?: string;
}
