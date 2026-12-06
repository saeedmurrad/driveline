import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { DOCUMENT, isPlatformServer } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { VehicleService } from '../../../services/vehicle.service';
import { DealerContextService } from '../../../services/dealer-context.service';
import { Vehicle } from '../../../models/vehicle.model';
import { meetsUlezStandard } from '../../../utils/vehicle-insights';
import { webpSrcset, IMG_SIZES } from '../../../utils/stock-image';
import { ThumbPipe } from '../../../pipes/thumb.pipe';
import {
  FINANCE_DISCLAIMER_SHORT,
  FINANCE_ILLUSTRATIVE_PARAMS,
  financeTermOptionsForPrice,
  monthlyPaymentForVehicle,
} from '../../../utils/finance-display';
import { FindMeACarComponent } from '../../../components/shared/find-me-a-car/find-me-a-car';
import { RevealOnScrollDirective } from '../../../directives/reveal-on-scroll.directive';
import { PrestigeTiltDirective, PrestigeMagneticDirective, PrestigeSpotlightDirective } from './prestige-motion';
import { VehicleCheckBandComponent } from '../../../components/shared/vehicle-check-band/vehicle-check-band';

type Chip = { id: string; label: string; test: (v: Vehicle) => boolean };

/** One picture in the hero slider: a showroom photo with something we offer, or a car from stock. */
type HeroSlide = {
  id: string;
  link: string;
  src: string;
  /** Showroom photos: the sizes of the photo (all webp). */
  srcset: string | null;
  /** Stock photos: the webp versions next to the original JPEG. */
  webp: string | null;
  width: number;
  height: number;
  alt: string;
  kicker: string;
  title: string;
  /** Stock cars: price and monthly payment. Showroom photos: where the photo leads (\`go\`). */
  price: number | null;
  monthly: number | null;
  go: string | null;
  /** For the slider lines: "Show …" */
  name: string;
};

/**
 * The hero slider on DriveLine's own site: photos of the DriveLine showroom (DRIVELINE CAR SALES
 * on the wall), each with one thing we offer. Their number plates show the DriveLine logo instead
 * of a registration (made by ~/StudioProjects/tools/iopaint/hero_plates.py from the original
 * photos, which show real registrations and so are kept in that folder's hero-originals/, not in
 * the website; hero-04 has no plate). The wording is the site's own, from the hero film that
 * was here before 2 Dec 2026. Photo 05 is not used: it is a portrait photo and the hero is wide.
 */
const SHOWROOM: { photo: string; alt: string; kicker: string; title: string; go: string; link: string }[] = [
  { photo: 'showroom-01', alt: 'Grey Audi SUV in the DriveLine showroom', kicker: 'Our stock', title: 'Every car inspected', go: 'Browse our cars', link: '/cars' },
  { photo: 'showroom-02', alt: 'BMW X7 in the DriveLine showroom', kicker: 'Finance', title: 'Drive now. Pay monthly.', go: 'Explore finance', link: '/finance' },
  { photo: 'showroom-03', alt: 'Toyota Land Cruiser in the DriveLine showroom', kicker: 'Part exchange', title: 'Your old car, our best price.', go: 'Get a valuation', link: '/part-exchange' },
  { photo: 'hero-04', alt: 'Range Rover in the DriveLine showroom', kicker: 'Warranty', title: 'Our own in-house warranty', go: 'About the warranty', link: '/warranty' },
  { photo: 'showroom-06', alt: 'Audi and BMW in the DriveLine showroom', kicker: 'Delivery', title: 'Delivered across the UK', go: 'Delivery & collection', link: '/delivery' },
  { photo: 'showroom-07', alt: 'Audi and BMW from behind in the DriveLine showroom', kicker: 'Sell your car', title: 'We buy cars too', go: 'Value my car', link: '/sell-your-car' },
  { photo: 'showroom-08', alt: 'BMW saloon in the DriveLine showroom', kicker: 'Visit us', title: 'Come and see us', go: 'Find us', link: '/contact' },
];
const SHOWROOM_SLIDES: HeroSlide[] = SHOWROOM.map((s) => ({
  id: s.photo,
  link: s.link,
  src: `hero/${s.photo}-1600.webp`,
  srcset: `hero/${s.photo}-960.webp 960w, hero/${s.photo}-1600.webp 1402w`,
  webp: null,
  width: 1402,
  height: 1122,
  alt: s.alt,
  kicker: s.kicker,
  title: s.title,
  price: null,
  monthly: null,
  go: s.go,
  name: s.kicker,
}));

/** Hero car slider: time on each car (slower than Forecourt's 6.5 s, at the owner's request). Keep in step with .pf-fill.run in the CSS. */
const SLIDE_MS = 9000;
/** How long the hero numbers take to count up. */
const COUNT_MS = 2200;
/** Set once the home page has been shown in this tab (later visits are in-app moves, not prerendered pages). */
let prestigeHomeShown = false;
/** Share of the remaining distance the DriveLine car covers each frame: it glides behind the scrolling. */
const CAR_GLIDE = 0.075;
/** Tyre radius of the road-band car (the SQ7 photo) in the picture's own units (viewBox 640 wide), for turning the rims by distance. */
const CAR_WHEEL_R = 45;
const CAR_VIEW_W = 640;

/**
 * Home page for the Prestige theme: a hero with a photo slider in Prestige's look (the DriveLine
 * showroom; other dealers' sites show their dearest cars), the
 * DriveLine car that drives across a night road as you scroll, a filterable stock grid with a
 * sticky finance panel, and editorial sections that slide in. Loaded only when Prestige is active
 * (@defer in home.html), so Classic visitors never download it.
 */
@Component({
  selector: 'app-prestige-home',
  imports: [RouterLink, FormsModule, ThumbPipe, FindMeACarComponent, RevealOnScrollDirective, PrestigeTiltDirective, PrestigeMagneticDirective, PrestigeSpotlightDirective, VehicleCheckBandComponent],
  templateUrl: './prestige-home.html',
  styleUrl: './prestige-home.css',
})
export class PrestigeHomeComponent {
  private readonly vehicles = inject(VehicleService);
  protected readonly dealer = inject(DealerContextService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly counts = this.vehicles.inventoryCategoryCounts;
  readonly stock = this.vehicles.allStock;
  readonly business = this.dealer.businessInfo;
  readonly yearsTrading = new Date().getFullYear() - 2006;
  readonly financeNote = FINANCE_DISCLAIMER_SHORT;
  readonly apr = FINANCE_ILLUSTRATIVE_PARAMS.representativeApr;
  readonly sizes = IMG_SIZES.card;

  // ---------------- Hero ----------------
  private readonly hero = viewChild<ElementRef<HTMLElement>>('hero');
  /** 0 → 1 once, as the page opens: the hero numbers count up from 0. */
  /** 1 = the real numbers. They are in the prerendered page; the count-up replays them in the browser. */
  private readonly statProgress = signal(1);
  countUp(n: number): number {
    return Math.round(n * this.statProgress());
  }

  // ---------------- The DriveLine car (drives in, parks, drives off as you scroll) ----------------
  private readonly road = viewChild<ElementRef<HTMLElement>>('road');

  readonly rating = computed(() => {
    const r = this.dealer.reviews();
    if (!r.length) return null;
    return { avg: (r.reduce((s, x) => s + x.rating, 0) / r.length).toFixed(1), count: r.length };
  });

  // ---------------- Quick search ----------------
  readonly makes = computed(() => [...new Set(this.stock().map((v) => v.make))].sort());
  readonly bodies = computed(() => [...new Set(this.stock().filter((v) => v.category !== 'van').map((v) => v.bodyType))].sort());
  readonly budgets = [5000, 8000, 10000, 15000, 20000];
  search = { make: '', bodyType: '', maxPrice: '' };

  runSearch(): void {
    const qp: Record<string, string> = {};
    if (this.search.make) qp['make'] = this.search.make;
    if (this.search.bodyType) qp['bodyType'] = this.search.bodyType;
    if (this.search.maxPrice) qp['maxPrice'] = this.search.maxPrice;
    this.router.navigate(['/cars'], { queryParams: qp });
  }

  // ---------------- Hero slider (Forecourt's showcase mechanism, in Prestige's look) ----------------
  /** Other dealers' sites (no DriveLine showroom): their five dearest cars with photos (not vans). */
  private readonly showcaseCars = computed(() =>
    this.stock()
      .filter((v) => v.category !== 'van' && v.images?.length && !v.photosPending)
      .sort((a, b) => b.price - a.price)
      .slice(0, 5),
  );
  /** DriveLine: the showroom photos (until 3 Dec 2026 it showed the five dearest cars, as other dealers' sites still do). */
  readonly slides = computed<HeroSlide[]>(() =>
    this.dealer.isTenant
      ? this.showcaseCars().map((v) => ({
          id: v.id,
          link: '/vehicle/' + v.id,
          src: v.images[0],
          srcset: null,
          webp: webpSrcset(v.images?.[0], !!v.mainHiRes),
          width: 800,
          height: 600,
          alt: `${v.year} ${v.make} ${v.model}`,
          kicker: `${v.year} · ${v.category === 'van' ? 'Van' : v.bodyType} · ${v.mileage.toLocaleString('en-GB')} miles`,
          title: `${v.make} ${v.model}`,
          price: v.price,
          monthly: monthlyPaymentForVehicle(v) ?? null,
          go: null,
          name: `${v.make} ${v.model}`,
        }))
      : SHOWROOM_SLIDES,
  );
  readonly slide = signal(0);
  /** 1: the next photo slides in from the right; -1: the previous one slides in from the left. */
  readonly slideDir = signal<1 | -1>(1);
  /** The photo sliding out while the new one slides in (-1 before the first change). */
  readonly lastSlide = signal(-1);
  readonly showPaused = signal(false);
  private readonly showInView = signal(false);
  private readonly reduceMotion = signal(false);
  /** True while the slider moves by itself; it drives the progress line under the current photo. */
  readonly showRunning = computed(() => !this.showPaused() && this.showInView() && !this.reduceMotion());
  /** The hero photos in the page: the current one, the next (so it is ready) and the one fading out. */
  slideNear(i: number): boolean {
    const cur = this.slide();
    return i === cur || i === (cur + 1) % this.slides().length || i === this.lastSlide();
  }
  private showTimer: ReturnType<typeof setTimeout> | null = null;

  /** Shows photo i. Going forward (arrow, dot further on, or the timer) slides in from the right. */
  goSlide(i: number): void {
    const n = this.slides().length;
    if (!n) return;
    const current = this.slide();
    const next = ((i % n) + n) % n;
    if (next !== current) {
      this.slideDir.set(i > current ? 1 : -1);
      this.lastSlide.set(current);
      this.slide.set(next);
    }
    this.scheduleSlide();
  }
  pauseShow(on: boolean): void {
    this.showPaused.set(on);
    this.scheduleSlide();
  }
  private scheduleSlide(): void {
    this.clearSlideTimer();
    if (!this.showRunning()) return;
    this.showTimer = setTimeout(() => this.goSlide(this.slide() + 1), SLIDE_MS);
  }
  private clearSlideTimer(): void {
    if (this.showTimer) clearTimeout(this.showTimer);
    this.showTimer = null;
  }

  // ---------------- Stock grid + finance panel ----------------
  // No "Reduced" chip or badge on this page (Saeed, 5 Dec 2026); the price-drop data stays.
  readonly chips: Chip[] = [
    { id: 'all', label: 'All', test: (v) => v.category !== 'van' },
    { id: 'suv', label: 'SUV', test: (v) => v.category !== 'van' && /suv|4x4/i.test(v.bodyType) },
    { id: 'hatch', label: 'Hatchback', test: (v) => v.category !== 'van' && /hatch/i.test(v.bodyType) },
    { id: 'estate', label: 'Estate', test: (v) => v.category !== 'van' && /estate/i.test(v.bodyType) },
    { id: 'auto', label: 'Automatic', test: (v) => v.category !== 'van' && v.transmission === 'Automatic' },
    { id: 'u10', label: 'Under £10k', test: (v) => v.category !== 'van' && v.price < 10000 },
    { id: 'vans', label: 'Vans', test: (v) => v.category === 'van' },
  ];
  readonly chip = signal('all');
  readonly chipCounts = computed(() => {
    const s = this.stock();
    return Object.fromEntries(this.chips.map((c) => [c.id, s.filter(c.test).length]));
  });
  readonly grid = computed(() => {
    const c = this.chips.find((x) => x.id === this.chip()) ?? this.chips[0];
    return this.stock()
      .filter(c.test)
      .filter((v) => v.images?.length && !v.photosPending)
      .slice(0, 6);
  });
  readonly selectedId = signal<string | null>(null);
  readonly selected = computed<Vehicle | null>(() => {
    const g = this.grid();
    return g.find((v) => v.id === this.selectedId()) ?? g[0] ?? null;
  });
  readonly term = signal<number>(60);
  readonly terms = computed(() => {
    const v = this.selected();
    return v ? financeTermOptionsForPrice(v.price) : [];
  });
  readonly monthly = computed(() => this.terms().find((t) => t.termMonths === this.term())?.monthly);

  setChip(id: string): void {
    this.chip.set(id);
    this.selectedId.set(null);
  }

  badge(v: Vehicle): string | null {
    if (v.isNew) return 'New in';
    if (meetsUlezStandard(v)) return 'London ULEZ';
    return null;
  }

  srcset(v: Vehicle): string | null {
    return webpSrcset(v.thumbnailImage || v.images?.[0]);
  }

  // ---------------- Shop by type ----------------
  readonly types = computed(() => {
    const groups = new Map<string, Vehicle[]>();
    for (const v of this.stock()) {
      const key = v.category === 'van' ? 'Vans' : v.bodyType;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(v);
    }
    return [...groups.entries()]
      .map(([name, list]) => {
        const withPhoto = list.find((v) => v.images?.length && !v.photosPending);
        return {
          name,
          count: list.length,
          from: Math.min(...list.map((v) => v.price)),
          image: withPhoto?.thumbnailImage || withPhoto?.images?.[0] || null,
          link: name === 'Vans' ? ['/vans'] : ['/cars'],
          query: name === 'Vans' ? {} : { bodyType: name },
        };
      })
      .filter((t) => t.image)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  });

  // ---------------- Reviews + FAQ ----------------
  readonly reviews = computed(() => this.dealer.reviews().slice(0, 3));
  initials(name: string): string {
    return name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  }
  readonly faqs = [
    { q: 'Are your cars checked before they go on sale?', a: 'Yes. Every vehicle has a thorough multi-point safety inspection before we offer it for sale.' },
    { q: 'Do your cars come with a warranty?', a: 'Every vehicle comes with our own in-house warranty: no third parties and no call-centre queues.' },
    { q: 'Do you offer finance?', a: 'Yes. We are authorised and regulated by the Financial Conduct Authority and offer finance packages for all credit histories.' },
    { q: 'Can I see a car if I can’t get to Peterborough?', a: 'Yes. Ask for a video viewing on the car’s page and we will walk you round the car on a WhatsApp or FaceTime call. We also deliver across the UK.' },
  ];
  readonly openFaq = signal(0);

  // ---------------- Statement (words light up as you scroll) ----------------
  readonly statement = 'A family-run dealer with honest prices, cars we would buy ourselves and no pressure, ever.'.split(' ');
  readonly accentWords = new Set(['honest', 'prices,', 'no', 'pressure,', 'ever.']);
  readonly lit = signal(0);
  private readonly statementEl = viewChild<ElementRef<HTMLElement>>('statementRef');

  /**
   * The DriveLine car: 0 while the road band is still below the screen, 1 once it has scrolled
   * off the top. The car drives in, parks in the middle while the band is centred, then drives
   * off; its wheels turn by the distance it moves. Values go to CSS variables on the band.
   */
  private driveCar(road: HTMLElement, reduce: boolean): void {
    const car = road.querySelector<HTMLElement>('.pf-car');
    if (!car) return;
    const r = road.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight - r.top) / (innerHeight + r.height)));
    const e = reduce ? 0.5 : p < 0.36 ? (p / 0.36) * 0.5 : p > 0.64 ? 0.5 + ((p - 0.64) / 0.36) * 0.5 : 0.5;
    const w = car.offsetWidth;
    this.carTarget = e * (road.clientWidth + w) - w;
    // First call (page load) or less motion: put the car straight where it belongs.
    if (this.carX === null || reduce) {
      this.carX = this.carTarget;
      this.paintCar(road, w, false);
      return;
    }
    if (!this.carFrame) this.carFrame = requestAnimationFrame(() => this.glideCar(road));
  }

  private carX: number | null = null;
  private carTarget = 0;
  private carFrame = 0;

  /** One frame of the car gliding towards where the scrolling has put it. */
  private glideCar(road: HTMLElement): void {
    this.carFrame = 0;
    const car = road.querySelector<HTMLElement>('.pf-car');
    if (!car || this.carX === null) return;
    const gap = this.carTarget - this.carX;
    const moving = Math.abs(gap) >= 0.5;
    this.carX = moving ? this.carX + gap * CAR_GLIDE : this.carTarget;
    this.paintCar(road, car.offsetWidth, moving);
    if (moving) this.carFrame = requestAnimationFrame(() => this.glideCar(road));
  }

  private paintCar(road: HTMLElement, w: number, moving: boolean): void {
    const x = this.carX ?? 0;
    const turn = (x / (2 * Math.PI * CAR_WHEEL_R * (w / CAR_VIEW_W))) * 360;
    road.style.setProperty('--car-x', `${x.toFixed(1)}px`);
    road.style.setProperty('--wheel', `${turn.toFixed(1)}deg`);
    road.style.setProperty('--road', `${(-x * 1.6).toFixed(1)}px`);
    road.classList.toggle('pf-moving', moving);
  }

  constructor() {
    // The first hero photo is the largest thing on the page: tell the browser about it in <head>, so its
    // download starts with the page instead of after the browser has read down to the hero (prerender only;
    // the prerendered home page keeps the link).
    if (isPlatformServer(inject(PLATFORM_ID))) {
      const first = this.slides()[0];
      const doc = inject(DOCUMENT);
      if (first?.src && !doc.head.querySelector('link[data-hero-preload]')) {
        const link = doc.createElement('link');
        link.setAttribute('rel', 'preload');
        link.setAttribute('as', 'image');
        link.setAttribute('href', first.src);
        if (first.srcset) {
          link.setAttribute('imagesrcset', first.srcset);
          link.setAttribute('imagesizes', '100vw');
        }
        link.setAttribute('fetchpriority', 'high');
        link.setAttribute('data-hero-preload', '');
        // near the top of <head>: after it come ~100 KB of first-paint styles, which the browser reads first
        const after = doc.head.querySelector('meta[name="viewport"]');
        if (after) after.after(link);
        else doc.head.prepend(link);
      }
    }
    // Hero slider: it only moves while the hero is on screen (otherwise visitors scrolling back up
    // would arrive half-way through the photos).
    let showObserver: IntersectionObserver | null = null;
    effect(() => {
      const el = this.hero()?.nativeElement;
      if (!el || typeof IntersectionObserver === 'undefined') return;
      showObserver?.disconnect();
      showObserver = new IntersectionObserver(
        (entries) => {
          this.showInView.set(entries.some((e) => e.isIntersecting));
          this.scheduleSlide();
        },
        { threshold: 0.3 },
      );
      showObserver.observe(el);
    });
    this.destroyRef.onDestroy(() => {
      showObserver?.disconnect();
      this.clearSlideTimer();
    });

    afterNextRender(() => {
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.reduceMotion.set(reduce);
      this.scheduleSlide();

      // Hero numbers count up from 0 (eased), once.
      // On the first page load the numbers are already on screen from the prerendered page: count up
      // only while the hero is still fading in (so a slow phone never sees them jump back to 0).
      let countFrame = 0;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const landedHere = !prestigeHomeShown && (!nav || new URL(nav.name).pathname === location.pathname);
      const countUp = !reduce && (!landedHere || performance.now() < 1500);
      prestigeHomeShown = true;
      if (!countUp) {
        this.statProgress.set(1);
      } else {
        this.statProgress.set(0);
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / COUNT_MS);
          this.statProgress.set(1 - Math.pow(1 - t, 3));
          countFrame = t < 1 ? requestAnimationFrame(tick) : 0;
        };
        countFrame = requestAnimationFrame(tick);
      }

      let frame = 0;
      const update = () => {
        frame = 0;
        // The site header is see-through, with light text, over the top of the dark hero; as soon
        // as the visitor scrolls it turns solid, so the hero never shows through the menu.
        const heroEl = this.hero()?.nativeElement;
        if (heroEl) document.documentElement.classList.toggle('prestige-over-film', heroEl.getBoundingClientRect().top > -40);
        const roadEl = this.road()?.nativeElement;
        if (roadEl) this.driveCar(roadEl, reduce);
        const st = this.statementEl()?.nativeElement;
        if (st) {
          const r = st.getBoundingClientRect();
          const t = Math.max(0, Math.min(1, (innerHeight * 0.85 - r.top) / (r.height + innerHeight * 0.35)));
          this.lit.set(reduce ? this.statement.length : Math.round(t * this.statement.length));
        }
      };
      const onScroll = () => {
        if (!frame) frame = requestAnimationFrame(update);
      };
      addEventListener('scroll', onScroll, { passive: true });
      addEventListener('resize', onScroll, { passive: true });
      update();
      this.destroyRef.onDestroy(() => {
        removeEventListener('scroll', onScroll);
        removeEventListener('resize', onScroll);
        if (frame) cancelAnimationFrame(frame);
        if (countFrame) cancelAnimationFrame(countFrame);
        if (this.carFrame) cancelAnimationFrame(this.carFrame);
        document.documentElement.classList.remove('prestige-over-film');
      });
    });
  }

  formatPrice(n: number): string {
    return '£' + n.toLocaleString('en-GB');
  }
}
