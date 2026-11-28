import { Component, OnDestroy, OnInit, effect, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { HubAdminService } from '../../../services/hub-admin.service';
import { LeadsService } from '../../../services/leads.service';
import { HubNavComponent } from './hub-nav';

/** Page frame for the Hub's Stock, Website, Dealers and Help screens. Sign-in happens on /hub. */
@Component({
  selector: 'app-hub-frame',
  imports: [RouterLink, RouterOutlet, HubNavComponent],
  template: `
    <div class="min-h-screen bg-stone-100 text-stone-900 [color-scheme:light]">
      @if (!hub.staff()) {
        <div class="flex min-h-screen items-center justify-center text-sm text-stone-500" role="status">Loading…</div>
      } @else {
        <header class="sticky top-0 z-20 border-b border-stone-200 bg-white">
          <div class="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
            <div class="min-w-0">
              <p class="truncate text-xs font-semibold uppercase tracking-widest text-rose-700" data-hub-dealer-name>{{ hub.displayName() }} Hub</p>
              <p class="truncate text-sm text-stone-500">{{ hub.staff()!.email }}</p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <a routerLink="/" class="hidden rounded-lg px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100 sm:block">Website</a>
              <button type="button" (click)="signOut()" class="rounded-lg bg-stone-900 px-3 py-2 text-sm font-semibold text-white hover:bg-stone-700">Sign out</button>
            </div>
          </div>
        </header>
        <main class="mx-auto max-w-7xl px-4 py-5">
          <app-hub-nav />
          <router-outlet />
        </main>
      }
    </div>
  `,
})
export class HubFrameComponent implements OnInit, OnDestroy {
  protected readonly hub = inject(HubAdminService);
  private readonly leads = inject(LeadsService);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);

  constructor() {
    // Signed out (or not staff): the sign-in form is on /hub.
    effect(() => {
      if (this.hub.staff() === null) void this.router.navigateByUrl('/hub');
    });
  }

  ngOnInit(): void {
    this.title.setTitle('Hub');
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this.leads.watchAuth();
  }

  ngOnDestroy(): void {
    this.meta.removeTag("name='robots'");
  }

  signOut(): void {
    void this.leads.signOut();
  }
}
