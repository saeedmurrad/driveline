import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard and screen-reader behaviour for a pop-up (put it on the element with role="dialog",
 * rendered with @if so it lives exactly as long as the pop-up is open):
 *  - focus moves into the pop-up when it opens (onto the pop-up itself; Tab then reaches its first field)
 *  - Tab and Shift+Tab stay inside it
 *  - when it closes, focus goes back to the button that opened it
 */
@Directive({ selector: '[appDialogFocus]' })
export class DialogFocusDirective {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    let opener: HTMLElement | null = null;
    let onKey: ((e: KeyboardEvent) => void) | null = null;
    afterNextRender(() => {
      const root = this.el.nativeElement;
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const items = () =>
        [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null || e === document.activeElement);
      // Focus the pop-up itself, not its first field: screen readers announce its title, the next Tab
      // reaches the first field, and phones do not throw the keyboard up over the form.
      if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1');
      root.style.outline = 'none';
      root.focus({ preventScroll: true });
      onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Tab') return;
        const list = items();
        if (!list.length) return;
        const i = list.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && (i <= 0 || !root.contains(document.activeElement))) {
          e.preventDefault();
          list[list.length - 1].focus();
        } else if (!e.shiftKey && (i === list.length - 1 || !root.contains(document.activeElement))) {
          e.preventDefault();
          list[0].focus();
        }
      };
      root.addEventListener('keydown', onKey);
    });
    inject(DestroyRef).onDestroy(() => {
      if (onKey) this.el.nativeElement.removeEventListener('keydown', onKey);
      // The pop-up is being removed: give focus back to what opened it, if it is still on the page
      if (opener?.isConnected) setTimeout(() => opener?.focus({ preventScroll: true }), 0);
    });
  }
}
