import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DvlaVehicleService } from '../../../services/dvla-vehicle.service';
import { HubSetupComponent } from '../hub-frame/hub-setup';
import { HubAdminService } from '../../../services/hub-admin.service';
import {
  BODY_TYPES,
  FUEL_TYPES,
  PLAN_LABELS,
  blankVehicle,
  fuelFromOfficial,
  tidyCase,
  type HubVehicle,
  type StockStatus,
} from '../../../models/hub.model';

type Filter = 'all' | 'onsale' | StockStatus;

const STATUS_LABELS: Record<StockStatus, string> = {
  live: 'On sale',
  reserved: 'Reserved',
  sold: 'Sold',
  draft: 'Draft (hidden)',
};

/** Hub: add, edit and remove vehicles, with photos and a registration lookup. */
@Component({
  selector: 'app-hub-stock',
  imports: [HubSetupComponent, FormsModule, DecimalPipe],
  templateUrl: './hub-stock.html',
  styleUrl: '../hub-frame/hub-forms.css',
})
export class HubStockComponent {
  protected readonly hub = inject(HubAdminService);
  private readonly dvla = inject(DvlaVehicleService);

  readonly fuelTypes = FUEL_TYPES;
  readonly bodyTypes = BODY_TYPES;
  readonly statusLabels = STATUS_LABELS;
  readonly statusOrder: StockStatus[] = ['live', 'reserved', 'sold', 'draft'];
  readonly filters: { key: Filter; label: string }[] = [
    { key: 'onsale', label: 'On sale' },
    { key: 'sold', label: 'Sold' },
    { key: 'draft', label: 'Drafts' },
    { key: 'all', label: 'All' },
  ];

  readonly filter = signal<Filter>('onsale');
  readonly search = signal('');
  readonly notice = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  /** Vehicle just marked sold, so the tap can be undone. */
  readonly undo = signal<{ vehicle: HubVehicle; was: StockStatus } | null>(null);

  // Editor
  readonly form = signal<HubVehicle | null>(null);
  readonly isNew = signal(false);
  readonly saving = signal(false);
  readonly uploading = signal(0);
  readonly lookupBusy = signal(false);
  readonly lookupNote = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  featuresText = '';
  /** Photos stored during this edit; removed again if the edit is cancelled. */
  private addedPhotos: string[] = [];
  /** Photos taken off the vehicle during this edit; deleted once it is saved. */
  private removedPhotos: string[] = [];
  /** Status the vehicle had when the editor opened. */
  private statusBefore: StockStatus | null = null;

  readonly lookupAvailable = this.dvla.isAvailable();
  readonly planLabel = computed(() => {
    const d = this.hub.dealer();
    return d ? PLAN_LABELS[d.plan] : '';
  });

  readonly counts = computed(() => {
    const c: Record<string, number> = { all: 0, onsale: 0, live: 0, reserved: 0, sold: 0, draft: 0 };
    for (const v of this.hub.vehicles()) {
      c['all']++;
      c[v.status] = (c[v.status] ?? 0) + 1;
      if (v.status === 'live' || v.status === 'reserved') c['onsale']++;
    }
    return c;
  });

  readonly visible = computed(() => {
    const f = this.filter();
    const q = this.search().trim().toLowerCase();
    return this.hub.vehicles().filter((v) => {
      if (f === 'onsale' ? v.status !== 'live' && v.status !== 'reserved' : f !== 'all' && v.status !== f) return false;
      if (!q) return true;
      return [v.make, v.model, v.derivative, v.registration, v.colour, String(v.year)].join(' ').toLowerCase().includes(q);
    });
  });

  /** Places left before the plan limit; null when the plan has no limit. */
  readonly placesLeft = computed(() => {
    const limit = this.hub.vehicleLimit();
    return limit === null ? null : Math.max(0, limit - this.hub.onSale());
  });

  private limitMessage(): string {
    return `Your ${this.planLabel()} plan allows ${this.hub.vehicleLimit()} vehicles on sale at once. Mark one as sold, or save this one as a draft. To list more, ask SNA Tech about the next plan.`;
  }

  statusClass(status: StockStatus): string {
    return {
      live: 'bg-emerald-100 text-emerald-800',
      reserved: 'bg-amber-100 text-amber-900',
      sold: 'bg-stone-200 text-stone-700',
      draft: 'bg-sky-100 text-sky-800',
    }[status];
  }

  // ---------- list actions ----------

  async markSold(v: HubVehicle): Promise<void> {
    const was = v.status;
    await this.run(async () => {
      await this.hub.setStatus(v, 'sold');
      this.undo.set({ vehicle: v, was });
      this.notice.set(`${v.make} ${v.model} marked as sold.`);
    });
  }

  async undoSold(): Promise<void> {
    const u = this.undo();
    if (!u) return;
    await this.run(async () => {
      await this.hub.setStatus(u.vehicle, u.was);
      this.undo.set(null);
      this.notice.set(`${u.vehicle.make} ${u.vehicle.model} is back as it was.`);
    });
  }

  async putOnSale(v: HubVehicle): Promise<void> {
    if (this.hub.atLimit()) {
      this.error.set(this.limitMessage());
      return;
    }
    await this.run(async () => {
      await this.hub.setStatus(v, 'live');
      this.notice.set(`${v.make} ${v.model} is on sale.`);
    });
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.error.set(null);
    this.notice.set(null);
    this.undo.set(null);
    try {
      await fn();
    } catch {
      this.error.set('Could not save. Check your connection and try again.');
    }
  }

  // ---------- editor ----------

  async startNew(): Promise<void> {
    const v = blankVehicle(await this.hub.newVehicleId());
    // At the limit a new vehicle can still be prepared as a draft.
    v.status = this.hub.atLimit() ? 'draft' : 'live';
    this.open(v, true);
  }

  edit(v: HubVehicle): void {
    this.open(structuredClone(v), false);
  }

  private open(v: HubVehicle, isNew: boolean): void {
    this.addedPhotos = [];
    this.removedPhotos = [];
    this.statusBefore = isNew ? null : v.status;
    this.featuresText = (v.features ?? []).join('\n');
    this.formError.set(null);
    this.lookupNote.set(null);
    this.notice.set(null);
    this.error.set(null);
    this.undo.set(null);
    this.isNew.set(isNew);
    this.form.set(v);
    window.scrollTo({ top: 0 });
  }

  async cancel(): Promise<void> {
    const added = this.addedPhotos;
    this.form.set(null);
    this.addedPhotos = [];
    this.removedPhotos = [];
    await Promise.all(added.map((url) => this.hub.deleteFile(url)));
  }

  async lookup(): Promise<void> {
    const f = this.form();
    const reg = (f?.registration ?? '').replace(/\s+/g, '').toUpperCase();
    if (!f || reg.length < 2) {
      this.lookupNote.set('Type the registration first.');
      return;
    }
    this.lookupBusy.set(true);
    this.lookupNote.set(null);
    try {
      const [d, mot] = await Promise.all([
        firstValueFrom(this.dvla.lookupByRegistration(reg)),
        // The DVLA record has no model name; the MOT record does. A new car has no MOT record yet.
        firstValueFrom(this.dvla.motHistory(reg)).catch(() => null),
      ]);
      const next: HubVehicle = { ...f, registration: reg };
      const filled: string[] = [];
      const set = <K extends keyof HubVehicle>(key: K, value: HubVehicle[K] | null | undefined | '', label: string) => {
        if (value === null || value === undefined || value === '') return;
        next[key] = value as HubVehicle[K];
        filled.push(label);
      };
      set('make', tidyCase(d.make ?? mot?.make), 'make');
      set('model', tidyCase(mot?.model), 'model');
      set('year', d.yearOfManufacture, 'year');
      set('fuelType', fuelFromOfficial(d.fuelType), 'fuel');
      set('colour', tidyCase(d.colour), 'colour');
      set('engineSize', d.engineCapacity ? Math.round(d.engineCapacity / 100) / 10 : null, 'engine');
      set('motExpiry', d.motExpiryDate, 'MOT date');
      set('co2Emissions', d.co2Emissions, 'CO2');
      this.form.set(next);
      this.lookupNote.set(
        filled.length
          ? `Filled in from the official record: ${filled.join(', ')}.${filled.includes('model') ? '' : ' Type the model yourself.'} Please check them.`
          : 'The official record had nothing to fill in. Type the details yourself.',
      );
    } catch (e) {
      this.lookupNote.set(e instanceof Error ? e.message : 'Lookup failed. Type the details yourself.');
    } finally {
      this.lookupBusy.set(false);
    }
  }

  async addPhotos(input: HTMLInputElement): Promise<void> {
    const f = this.form();
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!f || !files.length) return;
    this.formError.set(null);
    const room = 40 - f.images.length;
    if (files.length > room) this.formError.set('A vehicle can have up to 40 photos. Only the first ones were added.');
    const batch = files.slice(0, Math.max(0, room));
    this.uploading.set(batch.length);
    for (const file of batch) {
      try {
        const url = await this.hub.uploadVehiclePhoto(f.id, file);
        this.addedPhotos.push(url);
        const current = this.form();
        if (current?.id === f.id) this.form.set({ ...current, images: [...current.images, url] });
        else void this.hub.deleteFile(url);
      } catch {
        this.formError.set(`Could not add "${file.name}". Use a JPG or PNG photo and check your connection.`);
      } finally {
        this.uploading.update((n) => Math.max(0, n - 1));
      }
    }
  }

  /** Moves a photo one place earlier (-1) or later (+1). */
  movePhoto(index: number, by: number): void {
    const f = this.form();
    const to = index + by;
    if (!f || to < 0 || to >= f.images.length) return;
    const images = [...f.images];
    [images[index], images[to]] = [images[to], images[index]];
    this.form.set({ ...f, images });
  }

  makeMain(index: number): void {
    const f = this.form();
    if (!f || index <= 0) return;
    const images = [...f.images];
    images.unshift(...images.splice(index, 1));
    this.form.set({ ...f, images });
  }

  removePhoto(index: number): void {
    const f = this.form();
    if (!f) return;
    const images = [...f.images];
    this.removedPhotos.push(...images.splice(index, 1));
    this.form.set({ ...f, images });
  }

  async save(): Promise<void> {
    const f = this.form();
    if (!f || this.saving()) return;
    if (!f.make.trim() || !f.model.trim()) {
      this.formError.set('Make and model are needed.');
      return;
    }
    if (this.uploading()) {
      this.formError.set('Photos are still uploading. Wait a moment, then save.');
      return;
    }
    const goingOnSale = f.status === 'live' || f.status === 'reserved';
    const wasOnSale = this.statusBefore === 'live' || this.statusBefore === 'reserved';
    if (goingOnSale && !wasOnSale && this.hub.atLimit()) {
      this.formError.set(this.limitMessage());
      return;
    }
    this.saving.set(true);
    this.formError.set(null);
    try {
      const vehicle: HubVehicle = {
        ...f,
        make: f.make.trim(),
        model: f.model.trim(),
        derivative: (f.derivative ?? '').trim(),
        year: Math.round(Number(f.year) || 0),
        price: Number(f.price) || 0,
        mileage: Number(f.mileage) || 0,
        engineSize: Number(f.engineSize) || 0,
        doors: Number(f.doors) || 0,
        previousOwners: Number(f.previousOwners) || 0,
        features: this.featuresText.split('\n'),
      };
      if (vehicle.status === 'sold') vehicle.soldAt ??= new Date().toISOString().slice(0, 10);
      else delete vehicle.soldAt;
      await this.hub.saveVehicle(vehicle);
      const removed = this.removedPhotos;
      this.addedPhotos = [];
      this.removedPhotos = [];
      this.form.set(null);
      this.notice.set(`${vehicle.make} ${vehicle.model} saved.`);
      if (vehicle.status === 'draft') this.filter.set('draft');
      else if (vehicle.status === 'sold') this.filter.set('sold');
      else this.filter.set('onsale');
      await Promise.all(removed.map((url) => this.hub.deleteFile(url)));
    } catch {
      this.formError.set('Could not save. Check the details and your connection, then try again.');
    } finally {
      this.saving.set(false);
    }
  }

  async remove(): Promise<void> {
    const f = this.form();
    if (!f || this.isNew()) return;
    if (!confirm(`Delete ${f.make} ${f.model} and its photos for good? This cannot be undone. To keep a record, mark it as sold instead.`)) return;
    try {
      await this.hub.deleteVehicle({ ...f, images: [...f.images, ...this.removedPhotos] });
      this.form.set(null);
      this.notice.set(`${f.make} ${f.model} deleted.`);
    } catch {
      this.formError.set('Could not delete. Check your connection and try again.');
    }
  }
}
