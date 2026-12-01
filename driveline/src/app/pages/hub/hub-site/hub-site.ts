import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HubSetupComponent } from '../hub-frame/hub-setup';
import { HubAdminService } from '../../../services/hub-admin.service';
import { PLAN_LABELS, type DealerReview, type DealerSite } from '../../../models/hub.model';

/** Hub: everything a dealer can change about their website without a developer. */
@Component({
  selector: 'app-hub-site',
  imports: [HubSetupComponent, FormsModule],
  templateUrl: './hub-site.html',
  styleUrl: '../hub-frame/hub-forms.css',
})
export class HubSiteComponent {
  protected readonly hub = inject(HubAdminService);

  readonly planLabels = PLAN_LABELS;
  readonly themes: { key: DealerSite['theme']; label: string; note: string }[] = [
    { key: 'default', label: 'Classic', note: 'Clean and friendly' },
    { key: 'prestige', label: 'Prestige', note: 'Editorial, dark and premium' },
    { key: 'forecourt', label: 'Forecourt', note: 'Bold, motorsport feel' },
  ];

  /** Working copy of the settings; saved only when "Save changes" is pressed. */
  readonly form = signal<DealerSite | null>(null);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly error = signal<string | null>(null);
  readonly logoBusy = signal(false);
  private loadedFor: string | null = null;

  constructor() {
    // Take a copy when the dealer first loads, or when SNA Tech switches dealer.
    effect(() => {
      const d = this.hub.dealer();
      if (!d) {
        this.loadedFor = null;
        this.form.set(null);
        return;
      }
      if (this.loadedFor === d.id) return;
      this.loadedFor = d.id;
      this.form.set(structuredClone(d));
      this.saved.set(false);
      this.error.set(null);
    });
  }

  touch(): void {
    this.saved.set(false);
  }

  async pickLogo(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    const f = this.form();
    if (!file || !f) return;
    this.logoBusy.set(true);
    this.error.set(null);
    try {
      const url = await this.hub.uploadLogo(file);
      this.form.set({ ...f, logoUrl: url });
      this.touch();
    } catch {
      this.error.set('Could not add that logo. Use a PNG or JPG image and check your connection.');
    } finally {
      this.logoBusy.set(false);
    }
  }

  removeLogo(): void {
    const f = this.form();
    if (f) this.form.set({ ...f, logoUrl: '' });
    this.touch();
  }

  addReview(): void {
    const f = this.form();
    if (!f) return;
    const review: DealerReview = {
      id: `r${Date.now()}`,
      author: '',
      date: new Date().toISOString().slice(0, 10),
      rating: 5,
      title: '',
      body: '',
      source: 'Google',
    };
    this.form.set({ ...f, reviews: [review, ...f.reviews] });
    this.touch();
  }

  removeReview(id: string): void {
    const f = this.form();
    if (!f) return;
    this.form.set({ ...f, reviews: f.reviews.filter((r) => r.id !== id) });
    this.touch();
  }

  async save(): Promise<void> {
    const f = this.form();
    if (!f || this.saving()) return;
    if (!f.name.trim()) {
      this.error.set('The dealer name is needed.');
      return;
    }
    this.saving.set(true);
    this.saved.set(false);
    this.error.set(null);
    try {
      const previousLogo = this.hub.dealer()?.logoUrl ?? '';
      const reviews = f.reviews
        .filter((r) => r.author.trim() || r.body.trim())
        .map((r) => ({ ...r, rating: Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5))) }));
      // The plan and web addresses are SNA Tech's to set; keep whatever is stored.
      const stored = this.hub.dealer();
      await this.hub.saveDealer({
        ...f,
        name: f.name.trim(),
        reviews,
        plan: stored?.plan ?? f.plan,
        domains: stored?.domains ?? f.domains,
      });
      this.form.set({ ...f, reviews });
      this.saved.set(true);
      if (previousLogo && previousLogo !== f.logoUrl) void this.hub.deleteFile(previousLogo);
    } catch {
      this.error.set('Could not save. Check the details and your connection, then try again.');
    } finally {
      this.saving.set(false);
    }
  }
}
