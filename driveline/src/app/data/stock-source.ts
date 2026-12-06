/**
 * Where the website's cars come from.
 *
 * false: the built-in list in vehicles.data.ts (as today).
 * true:  SNA Hub. Each deploy writes vehicles.data.ts from SNA Hub's cars before building
 *        (scripts/stock-from-hub.mjs), a scheduled check rebuilds the site when stock changes,
 *        and an open page picks up price and status changes made since the last build.
 *
 * Switching this on is Saeed's decision: leave it false until he says yes.
 */
export const STOCK_FROM_HUB = false;
