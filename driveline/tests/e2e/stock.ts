/**
 * The site's own stock list and reviews, read from the code on main (the live site is built from it), so tests can
 * compare what a page shows with the real figures of the day instead of numbers written into the sheet.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface StockCar {
  id: string;
  make: string;
  model: string;
  derivative: string;
  year: number;
  price: number;
  previousPrice?: number;
  mileage: number;
  transmission: string;
  fuelType: string;
  engineSize?: number;
  doors?: number;
  bodyType: string;
  category: 'car' | 'van';
  registration?: string;
  images: string[];
  photosPending?: boolean;
  monthlyPrice?: number;
  status?: string;
  [key: string]: unknown;
}

const root = join(__dirname, '..', '..');
const ts = readFileSync(join(root, 'src/app/data/vehicles.data.ts'), 'utf8');
const start = ts.indexOf('= [') + 2;
export const STOCK: StockCar[] = JSON.parse(ts.slice(start, ts.indexOf('\n];', start) + 2));
export const CARS = STOCK.filter((v) => v.category !== 'van');
export const VANS = STOCK.filter((v) => v.category === 'van');

const rts = readFileSync(join(root, 'src/app/data/reviews.data.ts'), 'utf8');
const rStart = rts.indexOf('[', rts.indexOf('export const REVIEWS'));
export const REVIEWS: { rating: number; author: string }[] = new Function(`return ${rts.slice(rStart, rts.indexOf('\n];', rStart) + 2)}`)();

/** "£10,950" → 10950 */
export const money = (s: string) => Number(s.replace(/[^\d.]/g, ''));
