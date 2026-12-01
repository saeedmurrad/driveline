import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { HubAdminService } from '../../../services/hub-admin.service';
import { LEGACY_DEALER_ID } from '../../../models/hub.model';

/**
 * Hub section links (Enquiries, Stock, Website, Help) and, for SNA Tech, the dealer
 * being managed. Stock and Website appear once the dealer is set up; SNA Tech always sees them
 * (they offer to set the dealer up).
 */
@Component({
  selector: 'app-hub-nav',
  imports: [RouterLink, RouterLinkActive],
  template: `
    @if (show()) {
      <div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" data-hub-nav>
        <nav class="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" aria-label="Hub">
          @for (l of links(); track l.path) {
            <a [routerLink]="l.path" routerLinkActive="!bg-stone-900 !text-white" [routerLinkActiveOptions]="{ exact: true }"
              class="shrink-0 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50">{{ l.label }}</a>
          }
        </nav>
        @if (hub.isSuper()) {
          <label class="flex items-center gap-2 text-sm text-stone-600">
            <span class="shrink-0 font-medium">Dealer</span>
            <select class="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base text-stone-900 sm:w-56 sm:flex-none" aria-label="Dealer being managed"
              [value]="hub.dealerId()" (change)="hub.openDealer($any($event.target).value)" data-hub-dealer-select>
              @for (d of options(); track d.id) {
                <option [value]="d.id" [selected]="d.id === hub.dealerId()">{{ d.name }}</option>
              }
            </select>
          </label>
        }
      </div>
    }
  `,
})
export class HubNavComponent {
  protected readonly hub = inject(HubAdminService);

  /** DriveLine staff see the Hub exactly as before until DriveLine is set up here. */
  readonly show = computed(() => this.hub.isSuper() || !!this.hub.dealer());

  readonly links = computed(() => {
    const links = [{ path: '/hub', label: 'Enquiries' }];
    if (this.hub.dealer() || this.hub.isSuper()) {
      links.push({ path: '/hub/stock', label: 'Stock' }, { path: '/hub/site', label: 'Website' });
    }
    if (this.hub.isSuper()) links.push({ path: '/hub/dealers', label: 'Dealers' });
    links.push({ path: '/hub/help', label: 'Help' });
    return links;
  });

  /** Dealers to choose from; DriveLine is always listed because its enquiries predate the dealer list. */
  readonly options = computed(() => {
    const list = this.hub.dealers().map((d) => ({ id: d.id, name: d.name || d.id }));
    if (!list.some((d) => d.id === LEGACY_DEALER_ID)) list.unshift({ id: LEGACY_DEALER_ID, name: 'DriveLine' });
    return list;
  });
}
