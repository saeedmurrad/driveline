import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/** Only on devices with a mouse, and never when the visitor asked for less motion. */
function motionAllowed(): boolean {
  return matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Card leans gently toward the mouse (Prestige theme). */
@Directive({ selector: '[prestigeTilt]', standalone: true })
export class PrestigeTiltDirective {
  constructor() {
    const el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (!motionAllowed()) return;
      const move = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = `perspective(900px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg) translateY(-2px)`;
      };
      const leave = () => (el.style.transform = '');
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', leave);
      destroyRef.onDestroy(() => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerleave', leave);
      });
    });
  }
}

/**
 * A soft light follows the mouse over a stage (Prestige theme): sets --mx/--my (px) on the host
 * once per frame and adds .pf-spot while the mouse is over it; the CSS draws the light.
 */
@Directive({ selector: '[prestigeSpotlight]', standalone: true })
export class PrestigeSpotlightDirective {
  constructor() {
    const el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (!motionAllowed()) return;
      let frame = 0;
      let cx = 0;
      let cy = 0;
      const paint = () => {
        frame = 0;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${Math.round(cx - r.left)}px`);
        el.style.setProperty('--my', `${Math.round(cy - r.top)}px`);
        el.classList.add('pf-spot');
      };
      const move = (e: PointerEvent) => {
        cx = e.clientX;
        cy = e.clientY;
        if (!frame) frame = requestAnimationFrame(paint);
      };
      const leave = () => {
        cancelAnimationFrame(frame);
        frame = 0;
        el.classList.remove('pf-spot');
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', leave);
      destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerleave', leave);
      });
    });
  }
}

/** Button drifts slightly toward the cursor when it is near (Prestige theme). */
@Directive({ selector: '[prestigeMagnetic]', standalone: true })
export class PrestigeMagneticDirective {
  constructor() {
    const el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (!motionAllowed()) return;
      const move = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = e.clientX - (r.left + r.width / 2);
        const y = e.clientY - (r.top + r.height / 2);
        el.style.transform = `translate(${(x * 0.18).toFixed(1)}px, ${(y * 0.25).toFixed(1)}px)`;
      };
      const leave = () => (el.style.transform = '');
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', leave);
      destroyRef.onDestroy(() => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerleave', leave);
      });
    });
  }
}
