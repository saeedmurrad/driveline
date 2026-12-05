/**
 * The test cases these specs were generated from, copied word for word from the sheet
 * "DriveLine website test cases" (tab "Test cases", revision 12, read on 5 Dec 2026).
 *
 * Each spec in cases/ is named after one row, and its test titles start with the case ID.
 * The evidence reporter prints this row beside what the test did, so every record shows
 * what the sheet asked for, how it was checked and what happened.
 */
export const SHEET = {
  title: 'DriveLine website test cases',
  url: 'https://claude.ai/artifact/PQ8ySdDacFEKHvcgSefnNU',
  tab: 'Test cases',
  revision: 12,
  readOn: '2026-12-05',
};

/** How the specs were made. "reviewedBy" stays null until a person has reviewed them. */
export const GENERATED = {
  by: 'Claude Code (claude-opus-5-5)',
  on: '2026-12-05',
  from: 'the sheet rows below, plus selectors read from the site code (src/app)',
  reviewedBy: null as string | null,
};

export interface SheetCase {
  id: string;
  row: number;
  area: string;
  title: string;
  priority: 'P1' | 'P2' | 'P3';
  steps: string;
  expected: string;
  setup: string;
  whereToRun: 'Live site' | 'Live (look only)' | 'Local + emulators' | 'Code / tools';
  devices: string;
  /** Known on the day the case was written: the test is expected to fail until the site changes. */
  knownIssue?: string;
}

import { MORE } from './more-cases';

const rows: SheetCase[] = [
  {
    id: 'GEN-01',
    row: 2,
    area: 'Site-wide',
    title: 'Site opens securely',
    priority: 'P1',
    steps: '1. Type http://drivelinecarsales.co.uk in the address bar.\n2. Wait for the page to load.',
    expected:
      'Redirects to https://drivelinecarsales.co.uk/ with the padlock showing. The home page loads with no warning. Tab title: Used Cars & Vans in Peterborough, Cambridgeshire | DriveLine.',
    setup: 'None',
    whereToRun: 'Live site',
    devices: 'All',
  },
  {
    id: 'GEN-10',
    row: 11,
    area: 'Site-wide',
    title: 'Light mode looks clearly light',
    priority: 'P2',
    steps:
      '1. In light mode, look at the top of the home page, the road band with the car, the banner at the top of /cars and the photo band on a car page.\n2. Switch to dark mode and look at the same places.',
    expected:
      'Light mode: these bands are cream or sand. Dark mode: charcoal. Only small accent cards (price panel, finance quote) and the footer stay dark in both. No full-width band stays dark in light mode.',
    setup: 'None',
    whereToRun: 'Live site',
    devices: 'Phone + desktop',
  },
  {
    id: 'HOM-01',
    row: 16,
    area: 'Home page',
    title: 'Hero photos and headline',
    priority: 'P1',
    steps: '1. Open the home page on a computer.\n2. Wait 20 seconds.\n3. Use the arrows on the caption card.',
    expected:
      'Headline: Quality cars, honestly priced. The showroom photos fill the background behind the words and change on their own with a fade and slow zoom. The caption card (bottom right) names each photo and links to its page. The arrows move to the next and previous photo.',
    setup: 'None',
    whereToRun: 'Live site',
    devices: 'Desktop',
  },
  {
    id: 'STK-03',
    row: 31,
    area: 'Stock list',
    title: 'Keyword search',
    priority: 'P1',
    steps: '1. Type Qashqai in the search box.\n2. Clear it and type Audi.',
    expected: 'Only matching vehicles show each time (Nissan Qashqai, then Audis). Clearing the box brings everything back.',
    setup: 'None',
    whereToRun: 'Live site',
    devices: 'All',
  },
  {
    id: 'CAR-06',
    row: 48,
    area: 'Car page',
    title: 'Finance calculator',
    priority: 'P1',
    steps:
      '1. Open the Finance tab on car 10475.\n2. Move the deposit slider and pick 24, 36, 48 and 60 months.\n3. Drag the deposit to its maximum.',
    expected:
      'It starts at £0 deposit over 60 months: £232/mo, credit £10,950, interest £2,977, total £13,927, at 9.9% APR representative. The deposit moves in £250 steps up to half the price (£5,250) and every figure updates at once. The ‘Illustrative Hire Purchase … subject to status’ note is shown.',
    setup: 'Car 10475 (figures checked on 5 Dec)',
    whereToRun: 'Live site',
    devices: 'All',
  },
  {
    id: 'CAR-07',
    row: 49,
    area: 'Car page',
    title: 'Apply for this quote',
    priority: 'P1',
    steps: 'In the finance tab set a deposit and term, then click Apply for this quote.',
    expected:
      'The finance page opens with this car filled in as the Vehicle of Interest (ideally with the chosen deposit and term too).',
    setup:
      'Known on 5 Dec: the link opens /finance with nothing filled in, so the customer has to type the car again. Expected to fail until changed.',
    whereToRun: 'Live site',
    devices: 'All',
    knownIssue: '“Apply for this quote” opens /finance with nothing filled in (found 5 Dec).',
  },
  {
    id: 'FRM-01',
    row: 66,
    area: 'Forms',
    title: 'Car enquiry form sends',
    priority: 'P1',
    steps:
      '1. On a local build with the emulators, open a car page.\n2. Fill in Enquire About This Vehicle with the test details and press Send Enquiry.',
    expected:
      'The button shows ‘Sending…’, then ‘Enquiry Sent! We\'ll be in touch shortly.’ The enquiry is saved in the emulator\'s enquiry list with the car\'s details and shows in the hub.',
    setup: 'Test Tester · test@example.com · 07700 900123',
    whereToRun: 'Local + emulators',
    devices: 'Desktop',
  },
  {
    id: 'MOT-03',
    row: 85,
    area: 'MOT check',
    title: 'Wrong or empty registration',
    priority: 'P2',
    steps: 'Press Check with the box empty, then with ABC, then with 12345678.',
    expected: 'A clear message asking for a valid UK registration (for example AB12 CDE). No crash and no empty results.',
    setup: 'As in the steps',
    whereToRun: 'Live site',
    devices: 'All',
  },
  {
    id: 'SAV-04',
    row: 93,
    area: 'Saved & compare',
    title: 'Compare page',
    priority: 'P1',
    steps: 'Open /compare from the tray. Remove one car, then clear them all.',
    expected:
      'The cars side by side with price, mileage, economy, tax and more, with the best figure in each row highlighted. Removing and clearing work. When empty it says ‘Nothing to compare yet’ and tells you to tap Compare on a vehicle.',
    setup: 'None',
    whereToRun: 'Live site',
    devices: 'Phone + desktop',
  },
  {
    id: 'CON-02',
    row: 140,
    area: 'Content & compliance',
    title: 'No old Fengate Car Sales brand',
    priority: 'P1',
    steps: '1. Search each page\'s text for Fengate.\n2. Click ‘View full advert’ on a car page.\n3. Look through the photos.',
    expected: 'No Fengate Car Sales name, link or banner anywhere. The street address (193 Fengate) is the only allowed use.',
    setup:
      'Known on 5 Dec: all 65 car pages link ‘View full advert’ to fengatecarsales.co.uk, and the home hero reads ‘Used cars · Fengate, Peterborough’. Expected to fail until changed.',
    whereToRun: 'Live site',
    devices: 'All',
    knownIssue:
      '“View full advert” links to fengatecarsales.co.uk on every car page, and the home hero reads “Used cars · Fengate, Peterborough” (found 5 Dec).',
  },
];

export const CASES: Record<string, SheetCase> = Object.fromEntries([...rows, ...MORE].map((r) => [r.id, r]));

/** Tags for a case's "Devices" column (see pick() in playwright.config.ts). */
export function deviceTags(id: string): string[] {
  const d = CASES[id]?.devices ?? 'All';
  if (d === 'Desktop' || d === 'Desktop 1920+') return ['@desktop'];
  if (d === 'Phone' || d === 'iPhone') return ['@phone'];
  return ['@desktop', '@phone'];
}

/** The tags a case's tests carry: case ID, area, priority, where it runs and devices. */
export function tagsFor(id: string, extra: string[] = []): string[] {
  const c = CASES[id];
  if (!c) throw new Error(`Unknown case ${id}`);
  const where = c.whereToRun === 'Local + emulators' ? '@writes' : c.whereToRun === 'Live (look only)' ? '@look-only' : '@live';
  return [`@${c.id}`, `@${c.priority.toLowerCase()}`, where, ...deviceTags(id), ...extra];
}
