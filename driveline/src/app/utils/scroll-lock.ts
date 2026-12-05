/**
 * Stops the page behind a pop-up from scrolling, and lets it scroll again when the last pop-up closes.
 *
 * `body { overflow: hidden }` on its own does not do it here: styles.css gives <html> `overflow-x: clip`, so the
 * body's overflow is not passed up to the window, the window keeps its scrollbar and the page behind still scrolls
 * (and Safari and Windows show the scrollbar as a strip beside a full-screen viewer). Locking <html> as well fixes
 * both; the scrollbar's width is put back as padding so the page does not jump sideways.
 */
let locks = 0;
let saved: { html: string; body: string; padding: string } | null = null;

export function lockPageScroll(doc: Document): void {
  if (locks++ > 0) return;
  const html = doc.documentElement;
  const gap = (doc.defaultView?.innerWidth ?? html.clientWidth) - html.clientWidth;
  saved = { html: html.style.overflow, body: doc.body.style.overflow, padding: html.style.paddingRight };
  html.style.overflow = 'hidden';
  doc.body.style.overflow = 'hidden';
  if (gap > 0) html.style.paddingRight = `${gap}px`;
}

export function unlockPageScroll(doc: Document): void {
  if (locks === 0 || --locks > 0) return;
  const html = doc.documentElement;
  html.style.overflow = saved?.html ?? '';
  doc.body.style.overflow = saved?.body ?? '';
  html.style.paddingRight = saved?.padding ?? '';
  saved = null;
}
