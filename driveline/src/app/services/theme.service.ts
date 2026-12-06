import { Injectable, PLATFORM_ID, afterNextRender, inject, signal } from '@angular/core';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';

/**
 * Site themes. "prestige" is the cream, charcoal and gold editorial look and has been the default
 * since 2 Dec 2026; "default" is Classic, the original DriveLine rose look (the id is kept so
 * visitors' saved choices and dealers' Hub settings still work); "forecourt" is the bold charcoal
 * and signal-red dealer look. A theme is just html[data-theme] (Classic has none) — all colours and
 * fonts read CSS variables (see tailwind.config.js and src/styles.css), so switching is instant.
 *
 * The choice is stored in localStorage ('dlTheme') and applied by the inline script in
 * index.html before the first paint (Prestige when nothing is stored), so there is no flash of
 * the other theme.
 *
 * Since 3 Dec 2026 visitors cannot choose: the site is Prestige only (Saeed's decision). Classic
 * and Forecourt stay in the code for later. To offer the choice again, set THEME_CHOICE to true
 * here and dlChoice to true in index.html. Until then index.html ignores a stored 'dlTheme' and
 * only reads 'dlThemePreview', which nothing on the site sets: the test scripts use it to check
 * that the other two themes still work. Other dealers' sites still get the theme chosen in their
 * Hub (DealerContextService), applied once their settings have loaded.
 */
export type SiteTheme = 'default' | 'prestige' | 'forecourt';

/** Whether visitors get the theme menu (header). Keep in step with dlChoice in index.html. */
export const THEME_CHOICE = false;

export const SITE_THEMES: { id: SiteTheme; label: string; hint: string; swatch: string[] }[] = [
  { id: 'prestige', label: 'Prestige', hint: 'Cream, charcoal and gold', swatch: ['#b8925a', '#16161a', '#f6f3ee'] },
  { id: 'default', label: 'Classic', hint: 'The original DriveLine rose', swatch: ['#f43f5e', '#fb923c', '#fffbf7'] },
  { id: 'forecourt', label: 'Forecourt', hint: 'Charcoal and signal red', swatch: ['#e2330e', '#121214', '#f4f2ee'] },
];

/** Themes with their own home page and their own fonts (everything except Classic). */
export const DISPLAY_THEMES: SiteTheme[] = ['prestige', 'forecourt'];

/** Forecourt's condensed motorsport fonts, only downloaded when Forecourt is used. Keep in sync with index.html. */
export const FORECOURT_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,500;0,600;0,700;0,800;1,700;1,800&family=Barlow:wght@400;500;600;700&display=swap';

/** Classic's fonts (Forecourt falls back to them). Not downloaded on Prestige. Keep in sync with index.html. */
export const CLASSIC_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,500&family=Poppins:wght@500;600;700;800&display=swap';

/** Extra fonts for Prestige, only downloaded when that theme is used. Keep in sync with index.html. */
export const PRESTIGE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,500..800&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap';

const STORAGE_KEY = 'dlTheme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /**
   * Starts as the theme visitors get, the same on the server and in the browser, so the prerendered
   * HTML is the page people actually see (it paints before any script runs, and search engines read
   * it) and the browser's first render matches it (Angular hydration). That is Prestige while
   * visitors have no choice (THEME_CHOICE false); with the choice on it is Classic. Right after the
   * first render the theme set by index.html is applied (the test scripts' preview key, or a stored
   * choice); pages with a Prestige-only layout show a dark placeholder until then.
   */
  readonly theme = signal<SiteTheme>(THEME_CHOICE ? 'default' : 'prestige');

  constructor() {
    if (this.browser) afterNextRender(() => this.theme.set(this.readInitial()));
  }

  /** Logo mark that matches the theme */
  logoMark(): string {
    return this.theme() === 'prestige' ? 'brand/driveline-mark-prestige.svg' : 'brand/driveline-mark.svg';
  }

  set(theme: SiteTheme): void {
    this.theme.set(theme);
    if (!this.browser) return;
    const root = this.document.documentElement;
    if (theme === 'default') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    if (theme !== 'prestige') this.loadFonts('dl-classic-fonts', CLASSIC_FONTS_HREF);
    if (theme === 'prestige') this.loadFonts('dl-prestige-fonts', PRESTIGE_FONTS_HREF);
    if (theme === 'forecourt') this.loadFonts('dl-forecourt-fonts', FORECOURT_FONTS_HREF);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  }

  private readInitial(): SiteTheme {
    if (!this.browser) return 'default';
    // index.html already applied the stored theme before Angular started
    const t = this.document.documentElement.getAttribute('data-theme');
    return t === 'prestige' || t === 'forecourt' ? t : 'default';
  }

  private loadFonts(id: string, href: string): void {
    if (this.document.getElementById(id)) return;
    const link = this.document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    this.document.head.appendChild(link);
  }

}
