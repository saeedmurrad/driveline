import type { OpeningHour } from './contact.model';
import type { Vehicle } from './vehicle.model';

/**
 * DriveLine itself. Its enquiries live in the original top-level `leads/` collection,
 * and staff entries with no `dealerId` belong to it.
 */
export const LEGACY_DEALER_ID = 'driveline';

export type DealerPlan = 'showroom' | 'forecourt' | 'group';

export const PLAN_LABELS: Record<DealerPlan, string> = {
  showroom: 'Showroom',
  forecourt: 'Forecourt',
  group: 'Group',
};

/** Most vehicles a plan may have on sale (live + reserved) at once; null = no limit. */
export const PLAN_VEHICLE_LIMITS: Record<DealerPlan, number | null> = {
  showroom: 15,
  forecourt: 40,
  group: null,
};

export type SiteTheme = 'default' | 'prestige' | 'forecourt';

export interface DealerReview {
  id: string;
  author: string;
  /** YYYY-MM-DD */
  date: string;
  rating: number;
  title: string;
  body: string;
  /** Where the review was left, e.g. Google, Auto Trader. */
  source: string;
}

/** Everything a dealer can change about their website: Firestore `dealers/{id}`. */
export interface DealerSite {
  id: string;
  name: string;
  tagline: string;
  /** Set by SNA Tech only. */
  plan: DealerPlan;
  /** Website addresses that show this dealer (set by SNA Tech only). */
  domains: string[];
  logoUrl: string;
  brandColour: string;
  theme: SiteTheme;
  phone: string;
  whatsapp: string;
  email: string;
  address: { line1: string; line2: string; town: string; county: string; postcode: string };
  openingHours: OpeningHour[];
  bankHolidayNote: string;
  social: { facebook: string; instagram: string; x: string; tiktok: string; youtube: string };
  homeHeadline: string;
  homeIntro: string;
  financeText: string;
  warrantyText: string;
  reviews: DealerReview[];
  updatedAt?: Date | null;
  updatedBy?: string;
}

export const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function emptyDealerSite(id: string, name = ''): DealerSite {
  return {
    id,
    name,
    tagline: '',
    plan: 'showroom',
    domains: [],
    logoUrl: '',
    brandColour: '#e11d48',
    theme: 'default',
    phone: '',
    whatsapp: '',
    email: '',
    address: { line1: '', line2: '', town: '', county: '', postcode: '' },
    openingHours: WEEK_DAYS.map((day) => ({ day, open: day === 'Sunday' ? '' : '09:00', close: day === 'Sunday' ? '' : '18:00' })),
    bankHolidayNote: '',
    social: { facebook: '', instagram: '', x: '', tiktok: '', youtube: '' },
    homeHeadline: '',
    homeIntro: '',
    financeText: '',
    warrantyText: '',
    reviews: [],
  };
}

/** Fills any field missing from a stored dealer document with its default. */
export function dealerSiteFrom(id: string, x: Record<string, unknown>): DealerSite {
  const base = emptyDealerSite(id);
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
  return {
    ...base,
    ...(x as Partial<DealerSite>),
    id,
    address: { ...base.address, ...obj(x['address']) },
    social: { ...base.social, ...obj(x['social']) },
    openingHours: Array.isArray(x['openingHours']) && x['openingHours'].length ? (x['openingHours'] as OpeningHour[]) : base.openingHours,
    reviews: Array.isArray(x['reviews']) ? (x['reviews'] as DealerReview[]) : [],
    domains: Array.isArray(x['domains']) ? (x['domains'] as string[]) : [],
    updatedAt: (x['updatedAt'] as { toDate?: () => Date } | undefined)?.toDate?.() ?? null,
  };
}

export type StockStatus = 'live' | 'reserved' | 'sold' | 'draft';

/** A vehicle as the Hub stores it: Firestore `dealers/{id}/vehicles/{vehicleId}`. */
export interface HubVehicle extends Vehicle {
  status: StockStatus;
}

export const FUEL_TYPES: Vehicle['fuelType'][] = ['Petrol', 'Diesel', 'Hybrid', 'Plug-in Hybrid', 'Electric'];
export const BODY_TYPES = ['Hatchback', 'Saloon', 'Estate', 'SUV', 'Coupe', 'Convertible', 'MPV', 'Pickup', 'Panel Van', 'Other'];

export function blankVehicle(id: string): HubVehicle {
  return {
    id,
    make: '',
    model: '',
    derivative: '',
    year: new Date().getFullYear(),
    price: 0,
    mileage: 0,
    transmission: 'Manual',
    fuelType: 'Petrol',
    engineSize: 0,
    doors: 5,
    colour: '',
    bodyType: 'Hatchback',
    category: 'car',
    description: '',
    features: [],
    images: [],
    thumbnailImage: '',
    registration: '',
    previousOwners: 1,
    motExpiry: '',
    serviceHistory: 'Full',
    dateAdded: new Date().toISOString().slice(0, 10),
    status: 'draft',
  };
}

/** Vehicles that count towards the plan limit: those shown for sale on the website. */
export function onSaleCount(vehicles: { status: StockStatus }[]): number {
  return vehicles.filter((v) => v.status === 'live' || v.status === 'reserved').length;
}

/** "Title Case" for DVLA's upper-case values (FORD → Ford, BMW stays BMW). */
export function tidyCase(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  if (v.length <= 3) return v.toUpperCase();
  return v.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

/** Maps DVLA / DVSA fuel wording to the site's fuel types. */
export function fuelFromOfficial(value: string | null | undefined): Vehicle['fuelType'] | null {
  const v = (value ?? '').toLowerCase();
  if (!v) return null;
  if (v.includes('plug')) return 'Plug-in Hybrid';
  if (v.includes('hybrid')) return 'Hybrid';
  if (v.includes('electric')) return 'Electric';
  if (v.includes('diesel')) return 'Diesel';
  if (v.includes('petrol')) return 'Petrol';
  return null;
}
