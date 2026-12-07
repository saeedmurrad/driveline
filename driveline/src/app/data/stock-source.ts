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
 * false (since 7 Dec 2026, Saeed's choice): the site shows exactly what was last published, and a
 * visit reads nothing from SNA Hub's database (each such look read every car, about 65 records).
 * true:  an open page shows SNA Hub's prices and statuses within seconds, before they are published.
 */
export const OPEN_PAGES_READ_HUB = false;
