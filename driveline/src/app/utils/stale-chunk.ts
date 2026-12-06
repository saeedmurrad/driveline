import { ErrorHandler, Injectable } from '@angular/core';

/**
 * After a deploy the old code chunks are gone from the server. A page that was already open then fails to load
 * the next chunk it needs (a pop-up, the photo viewer, another page) and that part stops working. The fix is to
 * load the page again, which fetches the new version. One reload per minute at most, so a real outage can never
 * cause a reload loop.
 */
const STALE = /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|ChunkLoadError|Loading chunk [\w-]+ failed/i;
const KEY = 'dl_stale_chunk_reload';

export function reloadIfStaleChunk(error: unknown): boolean {
  if (typeof window === 'undefined') return false;
  const e = error as { message?: unknown; rejection?: { message?: unknown } } | null;
  const message = String(e?.message ?? e?.rejection?.message ?? error ?? '');
  if (!STALE.test(message)) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false; // no storage: never risk a loop
  }
  window.location.reload();
  return true;
}

@Injectable()
export class AppErrorHandler extends ErrorHandler {
  override handleError(error: unknown): void {
    if (reloadIfStaleChunk(error)) return;
    super.handleError(error);
  }
}
