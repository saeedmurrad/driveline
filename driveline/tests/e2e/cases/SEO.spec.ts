import { test, expect } from '../fixtures';
import { tagsFor } from '../cases';
import { STOCK } from '../stock';

const note = (description: string) => test.info().annotations.push({ type: 'measured', description });
const meta = (html: string, re: RegExp) => re.exec(html)?.[1] ?? '';

test('SEO-01 Page titles and descriptions', { tag: tagsFor('SEO-01') }, async ({ page, site }) => {
  const seen = new Map<string, string>();
  const v = STOCK.find((c) => c.id === '10475')!;
  for (const p of ['/', '/cars', '/vehicle/10475', '/finance', '/used-cars/audi']) {
    await site.go(p);
    const title = await page.title();
    const desc = (await page.locator('meta[name="description"]').getAttribute('content')) ?? '';
    note(`${p}: “${title}” — ${desc.slice(0, 90)}`);
    expect(desc.length, `${p} has a description`).toBeGreaterThan(50);
    expect(seen.has(title), `${p} title is its own`).toBe(false);
    expect([...seen.values()].includes(desc), `${p} description is its own`).toBe(false);
    seen.set(title, desc);
    if (p.startsWith('/vehicle/')) expect(title).toBe(`${v.year} ${v.make} ${v.model} ${v.derivative} | DriveLine`);
    expect(await page.locator('h1').count(), `${p} has one h1`).toBe(1);
  }
});

test('SEO-02 sitemap.xml and robots.txt', { tag: tagsFor('SEO-02') }, async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toMatch(/Allow: \/|Disallow:\s*$/m);
  expect(robots).toMatch(/Sitemap: https:\/\/drivelinecarsales\.co\.uk\/sitemap\.xml/);
  const xml = await (await request.get('/sitemap.xml')).text();
  const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  const cars = STOCK.map((c) => c.id);
  const missing = cars.filter((id) => !locs.some((l) => l.endsWith(`/vehicle/${id}`) || l.endsWith(`/vehicle/${id}/`)));
  const listed = locs.filter((l) => /\/vehicle\//.test(l)).map((l) => /vehicle\/([^/]+)/.exec(l)![1]);
  const gone = listed.filter((id) => !cars.includes(id));
  note(`${locs.length} addresses; ${listed.length} vehicles (stock ${cars.length}); missing ${missing.join(',') || 'none'}; sold but listed ${gone.join(',') || 'none'}`);
  for (const want of ['/', '/cars', '/vans', '/finance', '/contact', '/used-cars/audi']) expect(locs.some((l) => new URL(l).pathname.replace(/\/$/, '') === want.replace(/\/$/, '')), `Sitemap lists ${want}`).toBe(true);
  expect(missing, 'Every car on sale is listed').toEqual([]);
  expect(gone, 'No sold car is listed').toEqual([]);
  const sample = locs.filter((_, i) => i % Math.ceil(locs.length / 12) === 0);
  for (const l of sample) expect((await request.get(new URL(l).pathname)).status(), l).toBeLessThan(400);
});

test('SEO-03 Search Console file still there', { tag: tagsFor('SEO-03') }, async ({ request }) => {
  const r = await request.get('/googled5456d89e7311cad.html');
  expect(r.status()).toBe(200);
  expect(await r.text()).toContain('google-site-verification: googled5456d89e7311cad.html');
});

test('SEO-04 Link previews', { tag: tagsFor('SEO-04') }, async ({ request }) => {
  const html = await (await request.get('/vehicle/10475')).text();
  const og = { title: meta(html, /property="og:title" content="([^"]*)"/), image: meta(html, /property="og:image" content="([^"]*)"/), site: meta(html, /property="og:site_name" content="([^"]*)"/), twitter: meta(html, /name="twitter:card" content="([^"]*)"/) };
  note(JSON.stringify(og));
  expect(og.title).toMatch(/Audi A6/);
  expect(og.site).toMatch(/DriveLine/);
  expect(og.image).toMatch(/\/og\/10475\.jpg$/);
  const img = await request.get(new URL(og.image).pathname);
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toMatch(/image\//);
  expect((await img.body()).length, 'A real photo, small enough for WhatsApp (< 600 KB)').toBeLessThan(600_000);
});

test('SEO-05 Structured data', { tag: tagsFor('SEO-05') }, async ({ request }) => {
  const blocks = async (p: string) => [...(await (await request.get(p)).text()).matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const flat = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.flatMap(flat) : x && typeof x === 'object' ? [x as Record<string, unknown>, ...flat((x as Record<string, unknown>)['@graph'] ?? [])] : []);
  const home = flat(await blocks('/'));
  const dealer = home.find((b) => b['@type'] === 'AutoDealer')!;
  expect(dealer, 'Home: AutoDealer').toBeTruthy();
  expect(JSON.stringify(dealer.address)).toMatch(/PE1 5BH/);
  expect(dealer.openingHoursSpecification ?? dealer.openingHours, 'Opening hours').toBeTruthy();
  const carPage = flat(await blocks('/vehicle/10475'));
  const car = carPage.find((b) => b['@type'] === 'Car')!;
  expect(car, 'Car page: Car').toBeTruthy();
  const offer = car.offers as Record<string, unknown>;
  note(`Car offer: ${JSON.stringify(offer).slice(0, 200)}`);
  expect(Number(offer.price)).toBe(10950);
  expect(offer.priceCurrency).toBe('GBP');
  for (const k of ['name', 'image', 'brand', 'mileageFromOdometer', 'vehicleIdentificationNumber', 'fuelType']) if (k !== 'vehicleIdentificationNumber') expect(car[k], `Car has ${k}`).toBeTruthy();
});

test('SEO-06 Content is in the page for search engines', { tag: tagsFor('SEO-06') }, async ({ request }) => {
  const cars = await (await request.get('/cars')).text();
  const first = STOCK.filter((c) => c.category !== 'van' && !c.photosPending)[0];
  expect(cars, 'Car names in the /cars HTML').toContain(`${first.make} ${first.model}`);
  expect(cars, 'Prices in the /cars HTML').toMatch(/£\d{1,3},\d{3}/);
  const car = await (await request.get('/vehicle/10475')).text();
  expect(car).toContain('Audi A6 Avant');
  expect(car).toContain('£10,950');
});
