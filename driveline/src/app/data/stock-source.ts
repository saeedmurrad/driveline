/**
 * Where the website's cars come from.
 *
 * false: the built-in list in vehicles.data.ts (as today).
 * true:  SNA Hub. Each deploy writes vehicles.data.ts from SNA Hub's cars before building
 *        (scripts/stock-from-hub.mjs). The dealer publishes from SNA Hub ("Publish to website",
 *        through the vehicle check worker), and changes still waiting at 7 pm UK time are published
 *        by the worker's evening run.
 *
 * Switched on 6 Dec 2026 on Saeed's yes. Turning it off again (false) puts the site back on the
 * committed list at the next deploy.
 */
export const STOCK_FROM_HUB = true;

/**
 * Whether an open page also asks SNA Hub for changes made since the build.
 *
 * true (since the switch-over of 7 Dec 2026, Saeed's decision: no publishing for data changes):
 *        an open page reads DriveLine's database in SNA Hub and shows its prices, statuses and
 *        cars within a minute of a change (each look reads every car, about 65 records, at most
 *        once a minute per visitor). The build still writes the cars into the pages for search
 *        engines and link previews; a nightly rebuild keeps those fresh.
 * false: the site shows exactly what the last build wrote (7 Dec 2026, until the switch-over).
 */
export const OPEN_PAGES_READ_HUB = true;
