import {
  Injectable,
  inject,
  signal,
  computed,
  PLATFORM_ID,
  effect,
} from '@angular/core';
import { isPlatformBrowser, DOCUMENT } from '@angular/common';
import { PlatformApiService } from './platform-api.service';
import type { DealerRecord } from '../models/dealer.model';
import type { Review } from '../models/review.model';
import type { BusinessInfo } from '../models/contact.model';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { DRIVELINE_DEALER, DRIVELINE_REVIEWS } from '../data/driveline-dealer.data';
import { dealerSiteFrom, type DealerSite } from '../models/hub.model';
import { firestore } from './firebase-client';
import { LeadsService } from './leads.service';
import { ThemeService } from './theme.service';

/** DriveLine's WhatsApp number (international format, digits only). */
const DRIVELINE_WHATSAPP = '447423374244';
const DRIVELINE_PHONE = '01733 563559';
const TENANT_KEY = 'dl.tenant';

/** UK number as WhatsApp wants it: digits only, 07… becomes 447… */
export function whatsAppDigits(number: string): string {
  let d = (number ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '44' + d.slice(1);
  return d.length >= 10 ? d : '';
}

/** A phone link that dials from any phone: tel:+441733563559 (no spaces, international). */
export function telHref(number: string): string {
  const d = whatsAppDigits(number);
  return d ? `tel:+${d}` : 'tel:' + (number ?? '').replace(/[^\d+]/g, '');
}

/** A dealer's Hub settings in the shape the public pages already read. */
export function dealerRecordFromSite(site: DealerSite): DealerRecord {
  const stamp = (site.updatedAt ?? new Date()).toISOString();
  return {
    id: site.id,
    slug: site.id,
    name: site.name,
    tagline: site.tagline,
    theme: 'driveline',
    colors: { primary: site.brandColour, accent: site.brandColour },
    logoUrl: site.logoUrl || undefined,
    customDomains: site.domains,
    plan: site.plan === 'showroom' ? 'starter' : site.plan === 'forecourt' ? 'growth' : 'pro',
    pageFlags: { finance: true, warranty: true, sellYourCar: true, reviews: site.reviews.length > 0 },
    financeDisclaimer: site.financeText,
    business: {
      name: site.name,
      tagline: site.tagline,
      address: { ...site.address },
      phone: site.phone,
      mobile: site.whatsapp || site.phone,
      email: site.email,
      social: {
        facebook: site.social.facebook,
        instagram: site.social.instagram,
        x: site.social.x,
        tiktok: site.social.tiktok,
      },
      openingHours: site.openingHours.filter((h) => h.open && h.close),
      bankHolidayNote: site.bankHolidayNote,
    },
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function reviewsFromSite(site: DealerSite): Review[] {
  return site.reviews.map((r) => ({
    id: r.id,
    author: r.author,
    date: r.date,
    rating: r.rating,
    title: r.title,
    body: r.body,
    source: r.source as Review['source'],
    verified: false,
  }));
}

/** Rose palette steps as [name, lightness %, saturation factor]; the dealer's colour sits at 500 to 600. */
const BRAND_RAMP: [string, number, number][] = [
  ['50', 97, 1], ['100', 94, 1], ['200', 88, 1], ['300', 79, 1], ['400', 68, 1], ['500', 58, 1],
  ['600', 49, 1], ['700', 41, 1], ['800', 34, 0.95], ['900', 29, 0.9], ['950', 16, 0.9],
];

function hexToHsl(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

function hslToRgb(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `${f(0)} ${f(8)} ${f(4)}`;
}

/** CSS variables that recolour the site's brand palette from one colour. */
export function brandPalette(hex: string): Record<string, string> {
  const hsl = hexToHsl(hex);
  if (!hsl) return {};
  const [h, s] = hsl;
  const vars: Record<string, string> = {};
  for (const [step, light, sat] of BRAND_RAMP) vars[`--p-rose-${step}`] = hslToRgb(h, s * sat, light);
  vars['--dl-brand-rgb'] = vars['--p-rose-500'];
  vars['--dl-brand-deep-rgb'] = vars['--p-rose-600'];
  vars['--dl-brand-soft-rgb'] = vars['--p-rose-50'];
  return vars;
}

@Injectable({ providedIn: 'root' })
export class DealerContextService {
  private readonly api = inject(PlatformApiService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  private readonly leads = inject(LeadsService);
  private readonly themes = inject(ThemeService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly dealer = signal<DealerRecord | null>(null);
  readonly reviews = signal<Review[]>([]);

  /** Hub settings for tenant builds (null on DriveLine's own static site). */
  readonly site = signal<DealerSite | null>(null);
  /** True when this build takes the dealer and stock from the Hub. */
  readonly isTenant = environment.firestoreTenant;

  /** Dealer's own logo, when they have uploaded one. */
  readonly logoUrl = computed(() => this.site()?.logoUrl ?? '');
  readonly homeHeadline = computed(() => this.site()?.homeHeadline.trim() ?? '');
  readonly homeIntro = computed(() => this.site()?.homeIntro.trim() ?? '');
  readonly financeText = computed(() => this.site()?.financeText.trim() ?? '');
  readonly warrantyText = computed(() => this.site()?.warrantyText.trim() ?? '');

  /** WhatsApp number in international digits; empty when the dealer has none. */
  readonly whatsAppNumber = computed(() => {
    if (!this.isTenant) return DRIVELINE_WHATSAPP;
    const s = this.site();
    return s ? whatsAppDigits(s.whatsapp) : '';
  });

  /** Main phone number as shown to customers. */
  readonly phone = computed(() => (this.isTenant ? (this.site()?.phone ?? '') : DRIVELINE_PHONE));
  readonly telHref = computed(() => telHref(this.phone()));
  readonly callLabel = computed(() =>
    this.isTenant ? `Call ${this.dealerName()} on ${this.phone()}` : `Call DriveLine on ${DRIVELINE_PHONE}`,
  );
  /** WhatsApp number as shown to customers. */
  readonly whatsAppDisplay = computed(() => (this.isTenant ? (this.site()?.whatsapp ?? '') : '07423 374244'));

  /** Link that opens a WhatsApp chat with the dealer, optionally with a message typed in. */
  whatsAppUrl(text?: string): string {
    const n = this.whatsAppNumber();
    // A dealer with no WhatsApp number: the button rings them instead.
    if (!n) return this.telHref();
    return `https://wa.me/${n}` + (text ? `?text=${encodeURIComponent(text).replace(/'/g, '%27')}` : '');
  }

  readonly businessInfo = computed<BusinessInfo | null>(() => {
    const d = this.dealer();
    return d?.business ?? null;
  });

  readonly salesEmail = computed(() => this.businessInfo()?.email ?? '');
  readonly dealerName = computed(() => this.dealer()?.name ?? 'Dealer');
  readonly pageFlags = computed(
    () =>
      this.dealer()?.pageFlags ?? {
        finance: true,
        warranty: true,
        sellYourCar: true,
        reviews: true,
      },
  );

  constructor() {
    if (environment.firestoreTenant) {
      if (isPlatformBrowser(this.platformId)) void this.loadTenant();
      else this.loading.set(false);
      return;
    }
    if (environment.useStaticData) {
      this.dealer.set(DRIVELINE_DEALER);
      this.reviews.set(DRIVELINE_REVIEWS);
      this.loading.set(false);
    } else if (isPlatformBrowser(this.platformId)) {
      void this.load();
    } else {
      this.loading.set(false);
    }

    effect(() => {
      const d = this.dealer();
      if (!d || !isPlatformBrowser(this.platformId)) return;
      const root = this.document.documentElement;
      root.style.setProperty('--color-primary', d.colors.primary);
      root.style.setProperty('--color-accent', d.colors.accent);
      root.style.setProperty('--tenant-primary', d.colors.primary);
      root.style.setProperty('--tenant-accent', d.colors.accent);
    });
  }

  /** Which dealer this address shows: `?dealer=` on localhost, else the dealer that lists this web address. */
  private async resolveTenantId(): Promise<string> {
    const host = this.document.location.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') {
      try {
        const q = new URLSearchParams(this.document.location.search).get('dealer')?.trim().toLowerCase();
        if (q) sessionStorage.setItem(TENANT_KEY, q);
        return sessionStorage.getItem(TENANT_KEY) || environment.defaultDealerSlug;
      } catch {
        return environment.defaultDealerSlug;
      }
    }
    const db = await firestore();
    const { collection, getDocs, limit, query, where } = await import('firebase/firestore');
    const snap = await getDocs(query(collection(db, 'dealers'), where('domains', 'array-contains', host), limit(1)));
    return snap.docs[0]?.id ?? environment.defaultDealerSlug;
  }

  /** Tenant builds: read the dealer's Hub settings and apply their design and colour. */
  async loadTenant(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const id = await this.resolveTenantId();
      const db = await firestore();
      const { doc, getDoc } = await import('firebase/firestore');
      const snap = await getDoc(doc(db, 'dealers', id));
      if (!snap.exists()) throw new Error('This website has not been set up yet.');
      const site = dealerSiteFrom(id, snap.data());
      this.leads.siteDealerId.set(id);
      this.site.set(site);
      this.reviews.set(reviewsFromSite(site));
      this.dealer.set(dealerRecordFromSite(site));
      this.themes.set(site.theme);
      const root = this.document.documentElement;
      for (const [name, value] of Object.entries(brandPalette(site.brandColour))) root.style.setProperty(name, value);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load this website.');
    } finally {
      this.loading.set(false);
    }
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const profile = await firstValueFrom(this.api.fetchDealerProfile());
      this.dealer.set(profile.dealer);
      this.reviews.set(profile.reviews);
    } catch (e) {
      this.error.set(
        e instanceof Error ? e.message : 'Could not load dealer configuration',
      );
    } finally {
      this.loading.set(false);
    }
  }

  /** SEO-friendly location string */
  locationLabel(): string {
    const b = this.businessInfo();
    if (!b) return environment.defaultDealerSlug;
    const parts = [b.address.town, b.address.county].filter(Boolean);
    return parts.join(', ') || b.name;
  }
}
