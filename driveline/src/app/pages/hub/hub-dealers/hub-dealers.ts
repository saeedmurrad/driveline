import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HubAdminService } from '../../../services/hub-admin.service';
import { PLAN_LABELS, PLAN_VEHICLE_LIMITS, type DealerPlan, type DealerSite } from '../../../models/hub.model';

/** Hub, SNA Tech only: every dealer, their plan and web addresses, and a way in to manage each one. */
@Component({
  selector: 'app-hub-dealers',
  imports: [FormsModule],
  styleUrl: '../hub-frame/hub-forms.css',
  template: `
    @if (!hub.isSuper()) {
      <p class="rounded-2xl bg-white p-6 text-sm text-stone-600 ring-1 ring-stone-200">This screen is for SNA Tech only.</p>
    } @else {
      <h1 class="mb-4 text-xl font-bold">Dealers</h1>

      @if (message(); as m) {
        <p class="mb-4 rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-900 ring-1 ring-emerald-200" role="status" data-dealers-message>{{ m }}</p>
      }
      @if (error(); as e) {
        <p class="mb-4 rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-800 ring-1 ring-rose-200" role="alert" data-dealers-error>{{ e }}</p>
      }

      <ul class="mb-6 grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label="Dealers">
        @for (d of hub.dealers(); track d.id) {
          <li class="min-w-0 rounded-2xl bg-white p-4 ring-1 ring-stone-200" data-dealer>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="truncate font-semibold">{{ d.name }}</p>
                <p class="truncate text-sm text-stone-500">{{ d.id }}</p>
              </div>
              <button type="button" (click)="open(d.id)" class="rounded-lg bg-stone-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-stone-700" data-open-dealer>Manage</button>
            </div>
            <div class="mt-3 grid gap-2 sm:grid-cols-[9rem_1fr_auto] sm:items-end">
              <label class="hub-field"><span>Plan</span>
                <select class="hub-input" [name]="'plan-' + d.id" [(ngModel)]="d.plan">
                  @for (p of plans; track p) { <option [value]="p">{{ planLabels[p] }} ({{ limits[p] ?? 'no limit' }})</option> }
                </select>
              </label>
              <label class="hub-field"><span>Web addresses, separated by commas</span>
                <input class="hub-input" [name]="'domains-' + d.id" [ngModel]="d.domains.join(', ')" (ngModelChange)="setDomains(d, $event)" placeholder="smithsmotors.co.uk, www.smithsmotors.co.uk" />
              </label>
              <button type="button" (click)="save(d)" class="rounded-xl px-4 py-2.5 text-sm font-semibold text-stone-800 ring-1 ring-stone-300 hover:bg-stone-50" data-save-dealer>Save</button>
            </div>
          </li>
        } @empty {
          <li class="rounded-2xl bg-white p-6 text-sm text-stone-500 ring-1 ring-stone-200 lg:col-span-2">No dealers set up yet.</li>
        }
      </ul>

      <form (ngSubmit)="create()" class="max-w-xl rounded-2xl bg-white p-4 ring-1 ring-stone-200 sm:p-5" data-new-dealer>
        <h2 class="mb-3 text-sm font-semibold uppercase tracking-wider text-stone-500">Add a dealer</h2>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="hub-field"><span>Dealer name</span><input name="name" [(ngModel)]="newName" required class="hub-input" /></label>
          <label class="hub-field"><span>Short id (letters, numbers, dashes)</span><input name="id" [(ngModel)]="newId" required placeholder="smiths-motors" autocapitalize="none" class="hub-input" /></label>
          <label class="hub-field"><span>Plan</span>
            <select name="plan" [(ngModel)]="newPlan" class="hub-input">@for (p of plans; track p) { <option [value]="p">{{ planLabels[p] }}</option> }</select>
          </label>
        </div>
        <button type="submit" [disabled]="busy()" class="mt-4 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">Add dealer</button>
        <p class="mt-3 text-sm text-stone-500">Logins are added separately, in the Firebase console. See Help for the steps.</p>
      </form>
    }
  `,
})
export class HubDealersComponent {
  protected readonly hub = inject(HubAdminService);
  private readonly router = inject(Router);

  readonly plans: DealerPlan[] = ['showroom', 'forecourt', 'group'];
  readonly planLabels = PLAN_LABELS;
  readonly limits = PLAN_VEHICLE_LIMITS;
  readonly busy = signal(false);
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  newName = '';
  newId = '';
  newPlan: DealerPlan = 'showroom';

  open(id: string): void {
    this.hub.openDealer(id);
    void this.router.navigateByUrl('/hub/stock');
  }

  setDomains(d: DealerSite, text: string): void {
    d.domains = text
      .split(',')
      .map((x) => x.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
      .filter(Boolean);
  }

  async save(d: DealerSite): Promise<void> {
    await this.run(async () => {
      await this.hub.saveDealer(d);
      this.message.set(`${d.name} saved.`);
    });
  }

  async create(): Promise<void> {
    const id = this.newId.trim().toLowerCase();
    const name = this.newName.trim();
    if (!name || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(id)) {
      this.error.set('Give the dealer a name and a short id made of lower-case letters, numbers and dashes.');
      return;
    }
    await this.run(async () => {
      try {
        await this.hub.createDealer(id, name, this.newPlan);
      } catch (e) {
        if (e instanceof Error && e.message === 'exists') {
          this.error.set(`The id "${id}" is already in use.`);
          return;
        }
        throw e;
      }
      this.message.set(`${name} added. Press Manage to set up their website and stock.`);
      this.newName = this.newId = '';
    });
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    this.error.set(null);
    try {
      await fn();
    } catch {
      this.error.set('Could not save. Check your connection and try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
