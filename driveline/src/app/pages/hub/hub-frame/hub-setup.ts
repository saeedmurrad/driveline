import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HubAdminService } from '../../../services/hub-admin.service';
import { LEGACY_DEALER_ID, PLAN_LABELS, type DealerPlan } from '../../../models/hub.model';

/**
 * Shown on Stock and Website while the dealer being managed has no Hub record yet.
 * SNA Tech can switch it on from here; a dealer login is told who to ask.
 */
@Component({
  selector: 'app-hub-setup',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="mx-auto max-w-xl rounded-2xl bg-white p-5 ring-1 ring-stone-200 sm:p-6" data-hub-setup>
      <h1 class="text-xl font-bold">{{ section() }} is not switched on for {{ name() }} yet</h1>
      @if (hub.isSuper()) {
        <p class="mt-2 text-sm text-stone-600">Switch it on to add cars, photos and website details for {{ name() }}.</p>
        @if (isDriveLine()) {
          <p class="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200" data-hub-setup-driveline>
            Cars added here will not show on drivelinecarsales.co.uk yet. That site still lists the stock copied from the old website.
            To try the Hub with another dealer instead, use <a routerLink="/hub/dealers" class="font-semibold underline">Dealers</a>.
          </p>
        }
        <label class="mt-4 block text-sm font-medium text-stone-700">Plan
          <select [(ngModel)]="plan" name="plan" class="mt-1 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base">
            @for (p of plans; track p) { <option [value]="p">{{ planLabels[p] }}</option> }
          </select>
        </label>
        @if (error(); as e) { <p class="mt-3 text-sm font-medium text-rose-700" role="alert">{{ e }}</p> }
        <div class="mt-4 flex flex-col gap-2 sm:flex-row">
          <button type="button" (click)="setUp()" [disabled]="busy()" data-hub-setup-go
            class="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">
            {{ busy() ? 'Switching on…' : 'Switch on for ' + name() }}
          </button>
          <a routerLink="/hub/dealers" class="rounded-xl px-4 py-2.5 text-center text-sm font-semibold text-stone-700 ring-1 ring-stone-300 hover:bg-stone-50">Add a different dealer</a>
        </div>
      } @else {
        <p class="mt-2 text-sm text-stone-600">Ask SNA Tech to switch it on for your account.</p>
      }
    </section>
  `,
})
export class HubSetupComponent {
  protected readonly hub = inject(HubAdminService);
  /** "Stock" or "Website". */
  readonly section = input.required<string>();

  readonly planLabels = PLAN_LABELS;
  readonly plans: DealerPlan[] = ['showroom', 'forecourt', 'group'];
  plan: DealerPlan = 'showroom';
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly isDriveLine = computed(() => this.hub.dealerId() === LEGACY_DEALER_ID);
  readonly name = computed(() => {
    const id = this.hub.dealerId() ?? '';
    return this.hub.dealers().find((d) => d.id === id)?.name || (id === LEGACY_DEALER_ID ? 'DriveLine' : id);
  });

  async setUp(): Promise<void> {
    const id = this.hub.dealerId();
    if (!id) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.hub.createDealer(id, this.name(), this.plan);
    } catch (e) {
      this.error.set(e instanceof Error && e.message === 'exists'
        ? 'This dealer is already set up. Reload the page.'
        : 'Could not switch it on. Check your connection and try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
