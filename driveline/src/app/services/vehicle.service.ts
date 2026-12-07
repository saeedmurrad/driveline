import { Injectable, PLATFORM_ID, inject, signal, computed, effect } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { Vehicle, SearchFilters } from '../models/vehicle.model';
import { PlatformApiService } from './platform-api.service';
import { DealerContextService } from './dealer-context.service';
import { environment } from '../../environments/environment';
import { VEHICLES } from '../data/vehicles.data';
import { OPEN_PAGES_READ_HUB, STOCK_FROM_HUB } from '../data/stock-source';
import { firestore } from './firebase-client';
import { monthlyPaymentForVehicle } from '../utils/finance-display';

@Injectable({
  providedIn: 'root',
})
export class VehicleService {
  private readonly api = inject(PlatformApiService);
  private readonly dealerContext = inject(DealerContextService);

  private readonly platformId = inject(PLATFORM_ID);
  readonly stockLoading = signal(false);
  /** True while the static site asks SNA Hub for changes made since the build (STOCK_FROM_HUB on). */
  readonly hubCheckPending = signal(false);
  /** Goes up each time SNA Hub's current cars replaced the list the page was built with. */
  readonly stockRevision = signal(0);
  private allVehicles = signal<Vehicle[]>([]);
  private filters = signal<SearchFilters>({});
  private sortBy = signal<string>('dateAdded-desc');

  /** Vehicles still for sale (reserved included); sold cars only appear in `recentlySold`. */
  private readonly onSale = computed(() => this.allVehicles().filter((v) => v.status !== 'sold'));

  /** Cars that left stock in the last few days, newest first (social proof on home). */
  readonly recentlySold = computed(() =>
    this.allVehicles()
      .filter((v) => v.status === 'sold' && v.images?.length)
      .sort((a, b) => (b.soldAt ?? '').localeCompare(a.soldAt ?? '')),
  );

  /** On-sale vehicles with a recent genuine price reduction: with photos first, then biggest saving. */
  readonly reducedVehicles = computed(() =>
    this.onSale()
      .filter((v) => v.previousPrice && v.previousPrice > v.price)
      .sort(
        (a, b) =>
          Number(!!a.photosPending) - Number(!!b.photosPending) ||
          b.previousPrice! - b.price - (a.previousPrice! - a.price),
      ),
  );

  filteredVehicles = computed(() => {
    let result = [...this.onSale()];
    const f = this.filters();

    if (f.category) {
      result = result.filter((v) => v.category === f.category);
    }
    if (f.make) {
      result = result.filter(
        (v) => v.make.toLowerCase() === f.make!.toLowerCase(),
      );
    }
    if (f.model) {
      const q = f.model.toLowerCase().trim();
      result = result.filter((v) => {
        const haystack = [
          v.make,
          v.model,
          v.derivative,
          v.fuelType,
          v.transmission,
          v.bodyType,
          v.colour,
          v.registration || '',
          v.description || '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    }
    if (f.transmission) {
      result = result.filter(
        (v) => v.transmission.toLowerCase() === f.transmission!.toLowerCase(),
      );
    }
    if (f.fuelType) {
      result = result.filter(
        (v) => v.fuelType.toLowerCase() === f.fuelType!.toLowerCase(),
      );
    }
    if (f.doors) {
      result = result.filter((v) => v.doors === f.doors);
    }
    if (f.minEngineSize !== undefined) {
      result = result.filter((v) => v.engineSize >= f.minEngineSize!);
    }
    if (f.maxEngineSize !== undefined) {
      result = result.filter((v) => v.engineSize <= f.maxEngineSize!);
    }
    if (f.minPrice !== undefined) {
      result = result.filter((v) => v.price >= f.minPrice!);
    }
    if (f.maxPrice !== undefined) {
      result = result.filter((v) => v.price <= f.maxPrice!);
    }
    if (f.maxMonthly !== undefined) {
      result = result.filter((v) => {
        const monthly = monthlyPaymentForVehicle(v);
        return monthly !== undefined && monthly <= f.maxMonthly!;
      });
    }
    if (f.minYear !== undefined) {
      result = result.filter((v) => v.year >= f.minYear!);
    }
    if (f.maxYear !== undefined) {
      result = result.filter((v) => v.year <= f.maxYear!);
    }
    if (f.bodyType) {
      result = result.filter((v) => v.bodyType.toLowerCase() === f.bodyType!.toLowerCase());
    }
    if (f.maxMileage !== undefined) {
      result = result.filter((v) => v.mileage <= f.maxMileage!);
    }

    const sort = this.sortBy();
    switch (sort) {
      case 'price-asc':
        result.sort((a, b) => a.price - b.price);
        break;
      case 'price-desc':
        result.sort((a, b) => b.price - a.price);
        break;
      case 'mileage-asc':
        result.sort((a, b) => a.mileage - b.mileage);
        break;
      case 'year-desc':
        result.sort((a, b) => b.year - a.year);
        break;
      case 'dateAdded-desc':
      default:
        result.sort(
          (a, b) =>
            new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime(),
        );
    }

    // Cars with real photos first; those still awaiting photos keep their order at the end.
    return [...result.filter((v) => !v.photosPending), ...result.filter((v) => v.photosPending)];
  });

  /** Every vehicle still for sale, unfiltered (for "similar" cars and home counts). */
  readonly allStock = computed(() => this.onSale());

  featuredVehicles = computed(() =>
    this.onSale()
      .filter((v) => v.isFeatured)
      .slice(0, 6),
  );

  inventoryCategoryCounts = computed(() => {
    const all = this.onSale();
    let car = 0;
    let van = 0;
    for (const v of all) {
      if (v.category === 'van') van++;
      else car++;
    }
    return { car, van };
  });

  constructor() {
    if (environment.useStaticData) {
      this.allVehicles.set(VEHICLES);
      if (isPlatformBrowser(this.platformId)) this.checkHubAfterLoad();
      return;
    }

    effect(() => {
      const dealer = this.dealerContext.dealer();
      if (!dealer) return;
      if (environment.firestoreTenant) void this.loadFromHub(dealer.id);
      else void this.reloadFromPlatform();
    });
  }

  /**
   * Static site with STOCK_FROM_HUB and OPEN_PAGES_READ_HUB on: the page was built with SNA Hub's
   * cars; once it has loaded, one look at SNA Hub picks up price, status and stock changes made
   * since. If SNA Hub can't be reached the built list stays. Off since 7 Dec 2026: the site shows
   * what the dealer last published. Browser tests on this computer turn it on with
   * `localStorage.hubStockEmulator` (see hub-stock.ts).
   */
  private checkHubAfterLoad(): void {
    let test: string | null = null;
    try {
      if (['localhost', '127.0.0.1'].includes(location.hostname)) test = localStorage.getItem('hubStockEmulator');
    } catch {
      /* no storage */
    }
    if (!(STOCK_FROM_HUB && OPEN_PAGES_READ_HUB) && !test) return;
    this.hubCheckPending.set(true);
    const check = () =>
      import('./hub-stock')
        .then((m) =>
          m.hubStock(this.allVehicles(), test, {
            project: environment.firebase?.projectId ?? 'driveline-car-sales',
            database: environment.firebase?.databaseId || '(default)',
          }),
        )
        .then((list) => {
          if (!list) return;
          this.allVehicles.set(list);
          this.stockRevision.update((n) => n + 1);
        })
        .catch(() => undefined)
        .finally(() => this.hubCheckPending.set(false));
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const soon = () => (idle ? idle(check, { timeout: 1500 }) : setTimeout(check, 200));
    if (document.readyState === 'complete') soon();
    else window.addEventListener('load', soon, { once: true });
  }

  /** Tenant builds: the dealer's stock from the Hub. Drafts are never sent to the public. */
  async loadFromHub(dealerId: string): Promise<void> {
    this.stockLoading.set(true);
    try {
      const db = await firestore();
      const { collection, getDocs, query, where } = await import('firebase/firestore');
      const snap = await getDocs(
        query(collection(db, 'dealers', dealerId, 'vehicles'), where('status', 'in', ['live', 'reserved', 'sold'])),
      );
      // Sold vehicles stay on show for a week, then drop off the website.
      const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
      this.allVehicles.set(
        snap.docs
          .map((d) => ({ ...(d.data() as Vehicle), id: d.id }))
          .filter((v) => v.status !== 'sold' || (v.soldAt ?? '') >= cutoff),
      );
    } catch {
      this.allVehicles.set([]);
    } finally {
      this.stockLoading.set(false);
    }
  }

  async reloadFromPlatform(): Promise<void> {
    this.stockLoading.set(true);
    try {
      const res = await firstValueFrom(this.api.fetchPublicVehicles());
      this.allVehicles.set(res.vehicles);
    } catch {
      this.allVehicles.set([]);
    } finally {
      this.stockLoading.set(false);
    }
  }

  setFilters(filters: SearchFilters) {
    this.filters.set(filters);
  }

  updateFilters(partial: Partial<SearchFilters>) {
    this.filters.update((prev) => ({ ...prev, ...partial }));
  }

  /** Clears every filter but keeps the page's category (cars stay cars, vans stay vans). */
  clearFilters() {
    const category = this.filters().category;
    this.filters.set(category ? { category } : {});
  }

  setSortBy(sort: string) {
    this.sortBy.set(sort);
  }

  getVehicleById(id: string): Vehicle | undefined {
    return this.allVehicles().find((v) => v.id === id);
  }

  getVehiclesByCategory(category: string): Vehicle[] {
    return this.allVehicles().filter((v) => v.category === category);
  }

  getCurrentFilters(): SearchFilters {
    return this.filters();
  }
}
