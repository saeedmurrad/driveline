import { DOCUMENT, isPlatformBrowser, NgClass } from '@angular/common';
import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { VehicleService } from '../../services/vehicle.service';
import { VehicleCardComponent } from '../../components/vehicles/vehicle-card/vehicle-card';
import { SearchWidgetComponent } from '../../components/search/search-widget/search-widget';
import { TestimonialCardComponent } from '../../components/shared/testimonial-card/testimonial-card';
import { RevealOnScrollDirective } from '../../directives/reveal-on-scroll.directive';
import { computed } from '@angular/core';
import { DealerContextService, telHref } from '../../services/dealer-context.service';
import { FindMeACarComponent } from '../../components/shared/find-me-a-car/find-me-a-car';
import { GarageService } from '../../services/garage.service';
import { meetsUlezStandard } from '../../utils/vehicle-insights';
import { makeSlug } from '../../utils/make-slug';
import { FINANCE_DISCLAIMER_SHORT } from '../../utils/finance-display';
import { ThemeService } from '../../services/theme.service';
import { DEALER_SCHEMA_ID, dealerSchema } from '../../utils/dealer-schema';
import { PrestigeHomeComponent } from './prestige/prestige-home';
import { ForecourtHomeComponent } from './forecourt/forecourt-home';
import { VehicleCheckBandComponent } from '../../components/shared/vehicle-check-band/vehicle-check-band';

@Component({
  selector: 'app-home',
  imports: [
    NgClass,
    RouterLink,
    VehicleCardComponent,
    SearchWidgetComponent,
    TestimonialCardComponent,
    RevealOnScrollDirective,
    FindMeACarComponent,
    PrestigeHomeComponent,
    ForecourtHomeComponent,
    VehicleCheckBandComponent,
  ],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class HomeComponent {
  private vehicleService = inject(VehicleService);
  private destroyRef = inject(DestroyRef);
  private platformId = inject(PLATFORM_ID);

  private dealerContext = inject(DealerContextService);
  /** Dealer's own home page text, on websites run from the Hub. */
  protected readonly site = this.dealerContext;
  protected readonly themeService = inject(ThemeService);

  featuredVehicles = this.vehicleService.featuredVehicles;
  readonly reducedVehicles = this.vehicleService.reducedVehicles;
  readonly recentlySold = this.vehicleService.recentlySold;
  readonly stockCounts = this.vehicleService.inventoryCategoryCounts;
  protected readonly garage = inject(GarageService);
  readonly financeNote = FINANCE_DISCLAIMER_SHORT;

  /** Quick ways in: by body type (with live counts) and by budget. */
  readonly bodyTypes = computed(() => {
    const counts = new Map<string, number>();
    for (const v of this.vehicleService.allStock()) {
      if (v.category === 'van') continue;
      counts.set(v.bodyType, (counts.get(v.bodyType) ?? 0) + 1);
    }
    return [...counts.entries()]
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));
  });

  readonly budgets = computed(() => {
    const stock = this.vehicleService.allStock().filter((v) => v.category !== 'van');
    const bands = [
      { label: 'Under £5,000', max: 5000 },
      { label: 'Under £8,000', max: 8000 },
      { label: 'Under £12,000', max: 12000 },
      { label: 'Under £20,000', max: 20000 },
    ];
    return bands
      .map((b) => ({ ...b, count: stock.filter((v) => v.price <= b.max).length }))
      .filter((b) => b.count > 0);
  });

  /** Makes in stock (most first) for the "By make" links. */
  readonly makes = computed(() => {
    const counts = new Map<string, number>();
    for (const v of this.vehicleService.allStock()) counts.set(v.make, (counts.get(v.make) ?? 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count, slug: makeSlug(name) }));
  });

  readonly ulezCount = computed(
    () => this.vehicleService.allStock().filter((v) => meetsUlezStandard(v)).length,
  );
  readonly automaticCount = computed(
    () => this.vehicleService.allStock().filter((v) => v.transmission === 'Automatic').length,
  );
  reviews = computed(() => this.dealerContext.reviews().slice(0, 3));
  business = this.dealerContext.businessInfo;
  /** Phone link that dials from any phone (tel:+44…, no spaces). */
  protected readonly tel = telHref;
  dealerName = this.dealerContext.dealerName;

  /**
   * Hero backgrounds: the DriveLine showroom photos in `public/hero/*`, with the DriveLine logo on
   * the number plates instead of a registration (showroom-0N; hero-04 has no plate). showroom-05 is
   * left out until its photo is in the repo (it is not served, so its slide showed no picture).
   */
  readonly heroSlides: readonly { src: string; alt: string }[] = [
    { src: 'hero/showroom-01-1600.webp', alt: '' },
    { src: 'hero/showroom-02-1600.webp', alt: '' },
    { src: 'hero/showroom-03-1600.webp', alt: '' },
    { src: 'hero/hero-04-1600.webp', alt: '' },
    { src: 'hero/showroom-06-1600.webp', alt: '' },
    { src: 'hero/showroom-07-1600.webp', alt: '' },
    { src: 'hero/showroom-08-1600.webp', alt: '' },
  ];

  heroActiveIndex = signal(0);
  private heroRotateTimer: number | undefined;

  private readonly document = inject(DOCUMENT);

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.heroRotateTimer !== undefined) clearInterval(this.heroRotateTimer);
      this.document.getElementById(DEALER_SCHEMA_ID)?.remove();
    });
    // The dealer's details for Google (schema.org AutoDealer). Also written while prerendering,
    // so it is in the home page HTML.
    effect(() => {
      const b = this.business();
      if (!b) return;
      const domain = this.dealerContext.dealer()?.customDomains?.[0];
      const base = domain ? `https://${domain}` : isPlatformBrowser(this.platformId) ? window.location.origin : '';
      let script = this.document.getElementById(DEALER_SCHEMA_ID) as HTMLScriptElement | null;
      if (!script) {
        script = this.document.createElement('script');
        script.type = 'application/ld+json';
        script.id = DEALER_SCHEMA_ID;
        this.document.head.appendChild(script);
      }
      script.textContent = JSON.stringify(dealerSchema(b, this.dealerName(), base));
    });
    afterNextRender(() => {
      if (!isPlatformBrowser(this.platformId)) return;
      this.heroRotateTimer = window.setInterval(() => {
        this.heroMoved.set(true);
        this.heroActiveIndex.update((i) => (i + 1) % this.heroSlides.length);
      }, 8000);
    });
  }

  /** True once the slides have moved, so there is a previous slide fading out. */
  private readonly heroMoved = signal(false);

  /** Slide on show, the next one (preloading) and the previous one (still fading out). */
  heroNear(idx: number): boolean {
    const n = this.heroSlides.length;
    const a = this.heroActiveIndex();
    return idx === a || idx === (a + 1) % n || (this.heroMoved() && idx === (a - 1 + n) % n);
  }

  heroSrcset(src: string): string {
    const base = src.replace(/(-1600)?\.(jpe?g|webp)$/i, '');
    return `${base}-960.webp 960w, ${base}-1600.webp 1402w`;
  }

  setHeroSlide(index: number): void {
    const n = this.heroSlides.length;
    if (n === 0) return;
    this.heroMoved.set(true);
    this.heroActiveIndex.set(((index % n) + n) % n);
  }

  /** Average of the reviews on the site, or null when there are none. */
  readonly rating = computed(() => {
    const r = this.dealerContext.reviews();
    if (!r.length) return null;
    return { avg: (r.reduce((s, x) => s + x.rating, 0) / r.length).toFixed(1), count: r.length };
  });

  /**
   * Only figures the site can work out itself (fix list, 4 Dec 2026): no "cars sold" count or
   * other claims the dealer has not confirmed. Years count from 2006, when DriveLine started.
   */
  readonly stats = computed(() => {
    const c = this.stockCounts();
    const r = this.rating();
    return [
      ...(this.site.isTenant ? [] : [{ value: String(new Date().getFullYear() - 2006), label: 'Years trading' }]),
      { value: String(c.car + c.van), label: 'In stock now' },
      ...(r ? [{ value: r.avg, label: `Average of ${r.count} reviews` }] : []),
      { value: 'Included', label: 'Warranty on every car' },
    ];
  });
}
