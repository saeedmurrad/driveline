# DriveLine Car Sales: project context for coding agents

Read this before changing anything. It records how the site works, how it is tested and
deployed, and the rules the owner (Saeed) expects. Last updated 2026-12-03.

## 1. What this is

- **Live site:** https://drivelinecarsales.co.uk. A used-car dealer website for DriveLine Car Sales in Peterborough, UK.
- **Repository:** GitHub `saeedmurrad/driveline`, branch `main`.
  - The git root is `/Users/saeedmurrad/StudioProjects/cursor`.
  - The app lives in **`driveline/`**. Run every npm command from there.
- **Deploys:** every push to `main` builds the site and deploys it to Firebase Hosting (site `driveline-car-sales`, project `driveline-car-sales`) through `.github/workflows/deploy-website.yml` (at the git root). There is no staging site, so whatever you push is live within about 2 minutes. Hosting settings (cache headers, ignored files) are in `firebase.json` under `hosting`. The same build is also deployed to GitHub Pages, because drivelinecarsales.co.uk still points there: its DNS is in the dealer's own Squarespace account. Once the domain is connected to Firebase Hosting, the Pages steps come out of the workflow and the repository is made private.
- **Stock:** the cars come from the dealer's adverts on fengatecarsales.co.uk (stock API). They are fetched by script and baked into `src/app/data/vehicles.data.ts`.
- **Folders that are not the app** (ignore them):
  - `../divinebytes/` (another project)
  - `dist/` (build output)
  - `platform/` and `data/platform` (an older multi-dealer platform mode, not used by the live site)
  - `.claude/`

## 2. Stack

- **Front end:** Angular 21. Zoneless, signals, standalone components, `@defer`, `afterNextRender`. Tailwind CSS, with themes driven by CSS variables.
- **Build:** server-side prerender to static files (`npm run build:gh-pages`). After building, copy `dist/driveline/browser/index.csr.html` to `404.html`; CI does this too.
  - Hydration is on, so the first browser render must match the prerendered HTML. That is why state from localStorage (theme, saved cars, alerts) loads in `afterNextRender`.
- **Installable app (PWA):** `@angular/service-worker`, configured in `ngsw-config.json`. Pages use the "freshness" strategy. `PwaService` handles install, the offline notice and update reloads.
- **Firebase** (project `driveline-car-sales`), loaded lazily, used for two things only:
  - **Firestore `leads/`:** every enquiry form saves here, and staff see them in `/hub`. Who may read them is set in `firestore.rules`, through the `staff/{uid}` list.
  - **Firestore `stats/`:** anonymous daily visit counts, with no cookies.
  - **Firebase Auth:** staff sign-in to `/hub`.
- **Cloudflare worker:** `workers/dvla-ves-proxy/`, live at https://driveline-dvla-ves-proxy.snatechltd.workers.dev, on Cloudflare account snatechltd@gmail.com. It handles:
  - `POST /`: DVLA Vehicle Enquiry Service lookup.
  - `GET /mot/{reg}`: DVSA MOT history, cached for 12 hours.
  - `GET /health`: reports which services are set up.
  - `POST /push/*`: alerts (web push), in `push.js`. Sign-ups are stored in the KV namespace `PUSH_KV`.
  - Only the DriveLine site may call it from a browser; other origins get 403.

## 3. Main parts of the site

**Pages** (`src/app/pages/`): home, cars and vans list, car page (`vehicle/:id`), finance, warranty, sell your car, part exchange, MOT check (`mot-check`), reviews, contact, FAQ, delivery, saved, compare, make pages (`used-cars/:make`), legal pages, and the staff hub (`/hub`).

**Themes** (`ThemeService`, `src/styles.css`). These are three different designs, not just colour sets. **Since 3 Dec 2026 visitors get Prestige only** (the owner's decision): there is no theme menu, only the dark mode switch. Classic and Forecourt stay in the code for later (see "How themes are switched").
- **Prestige (the default since 2 Dec 2026):** editorial look, cream, charcoal and gold. It has its own home page in `pages/home/prestige/`. In its hero the photos fill the background behind the words, as on Classic (the dealer's choice, 3 Dec 2026): each fades in over the last with a slow zoom, under a charcoal (dark) or cream (light) veil, and a dark caption card at the bottom right links each photo to its page (slide lines and arrows; captions slide in from the right going forward, from the left going back). On phones the whole photo sits across the top instead, so the DRIVELINE CAR SALES sign on the wall always shows (the owner asked for this). On DriveLine's own site it shows the showroom photos (DRIVELINE CAR SALES on the wall), each linking to one service; their number plates show the DriveLine logo instead of a registration (`public/hero/showroom-0N-*.webp`, made by `~/StudioProjects/tools/iopaint/hero_plates.py`). The originals show real registrations, so they were moved out of the website on 3 Dec 2026 to `~/StudioProjects/tools/iopaint/hero-originals/`; only `hero-04` (no plate) is still in `public/hero`. Never put photos with real registrations back on the site. Other dealers' sites show their five dearest cars. Then comes the DriveLine car that drives across a road (night in dark mode, day in light mode) as you scroll: since 3 Dec 2026 it is DriveLine's own blue Audi SQ7, from its side-on stock photo (stock 10441, photo 04), cut out with rembg into `public/road/` with the two rims as separate discs that turn while the tyres stay put. The owner chose a real photo of their own car over a drawing; do not use a photo of a car from the internet (licences, and a maker's badge next to the DriveLine name). It sits in an inline SVG; `driveCar()` sets CSS variables, sections that slide in (`appReveal` with `data-reveal="left|right|up|zoom"` and a `--d` stagger), and its own fonts (Archivo, Inter, JetBrains Mono). The owner likes lots of animation on Prestige; keep it, but always honour reduced motion. `film-renderer.ts` (the old WebGL film) is no longer used.
  - **Light and dark mode must look clearly different** (the owner, 3 Dec 2026). In light mode the hero, the road band (a daytime road), the page banners and the car-page gallery band are cream/sand; in dark mode they are charcoal. Small accent cards (price panel, finance quote) and the footer stay dark in both. Never add a full-width band that stays dark in light mode; compare light and dark screenshots of every page you change.
  - **Premium motion on the home page** (the owner asked for "premium style animations" on 3 Dec 2026), in `prestige-home.css` and `prestige-motion.ts`, all off with reduced motion:
    - a soft light that follows the mouse over the hero, road band and part-exchange band (`prestigeSpotlight`; mouse only);
    - a gold foil sheen through "honestly priced.";
    - headings that wipe up, and gold curtains that open on the two big photos, which then drift as you scroll;
    - the hero glides back and dims as it scrolls away;
    - a sheen across car and body-type photos on hover;
    - gold lines on the steps, stars that light one by one, and FAQ answers that rise in.

    Four traps that each left something still or hidden:
    1. Angular renames a component's `@keyframes`, but in a rule nested inside `@supports`/`@media` it misses `animation:` when it is the rule's first declaration. Put another declaration first.
    2. `animation-timeline: view()` follows the nearest scroll container, and `overflow: hidden` makes one that never scrolls. Name the timeline (`view-timeline`) on an element whose scroller is the page.
    3. Never clip shut an element that `appReveal` watches itself. The reveal waits for 6% of it to be on screen, so it never appears.
    4. Angular adds one attribute per selector part, so `.a .b + .b` outranks `.a .b.c` whatever the order. That is how the second word's 0.3s delay once started the foil early.
- **Classic:** the original rose/stone look, called "Default" until 2 Dec 2026. Its id is still `default` (saved choices, dealers' Hub settings), and it is the only theme without `html[data-theme]`.
- **Forecourt:** motorsport look, charcoal and signal red. It has its own home page in `pages/home/forecourt/` with a showcase slider, ticker, finder, timeline and finance tabs, and its own fonts (Barlow Condensed and Barlow).

How themes are switched:
- `html[data-theme]` holds the theme, and the choice is saved under the `dlTheme` localStorage key.
- An inline script in `index.html` applies it before the first paint: Prestige when nothing is saved.
- **The lock:** `THEME_CHOICE` in `theme.service.ts` and `dlChoice` in `index.html` are both `false`. While they are, the header shows no theme menu and `index.html` ignores a saved `dlTheme` (visitors who chose Classic or Forecourt before now get Prestige). It reads only `dlThemePreview`, which nothing on the site sets: the test scripts set it (with `dlTheme`) to check that Classic and Forecourt still work. To offer the choice again, set both flags to `true`.
- Other dealers' sites still get the theme chosen in their Hub (`DealerContextService`), applied once their settings have loaded.
- The prerendered HTML is the Classic markup (it is what search engines read); Prestige and Forecourt visitors see a placeholder on the home page (cream in light mode, charcoal in dark mode) until their own home page loads.
- `data-theme-only="…"` and `data-theme-hide="…"` take space-separated theme lists.
- **Classic must not change** unless the task is explicitly about Classic.

**Car page features:**
- Gallery
- Finance calculator (illustrative HP: 9.9% APR, no deposit, 36/48/60 months; see `utils/finance-display.ts`)
- Running costs
- MOT history tab
- Official DVLA/DVSA records panel
- Delivery check
- Test drive, reserve and video viewing requests (no payment is taken)
- Part exchange form with a reg lookup
- Print sheet with QR code
- Price alert button

**Stock list:**
- Filters, including **max per month** (`maxMonthly`, kept in the page address).
- Compare tray and saved cars.
- New-arrival alert button for the search in force.

**Alerts** (live since 2026-11-24):
- `AlertsService` and `components/shared/alert-button` handle the site side; the worker's `push.js` sends the notifications.
- **Visitors:** a price drop on a car they follow, or a new arrival that matches a saved search.
- **Staff:** "Turn on alerts" in the hub gives that device a notification for every new enquiry. The notification shows the type only, never customer details.
- **Customer alerts go out by themselves** while the cars come from SNA Hub (since 6 Dec 2026). Each deploy saves a short car summary in `stock-version.json`. Before deploying, `scripts/send-stock-alerts.mjs --prepare` compares the live site's summary with the new build's. After the Firebase Hosting deploy, `--send` passes the price drops and new arrivals to the worker (it runs even if the GitHub Pages copy fails, because the Firebase copy already shows the new cars). It needs the repository secret `PUSH_ADMIN_KEY` (the worker's admin key); without it the step only warns. If the live site can't be read, nothing is sent (never wrong alerts). The worker never announces the same change twice in a row. While the switch is off, `npm run alerts:send` compares the last two commits of `vehicles.data.ts` as before; while it is on, it only explains.
- On iPhone and iPad, alerts work only when the site is installed to the Home Screen.

**Stock sync:** `npm run sync:stock` runs fetch, then price history (genuine "Reduced" labels), DVLA/DVSA verification, photo filtering, tagging, DriveLine photo branding, optimising, share images and the sitemap. It is manual. Then commit and push. (Since 6 Dec 2026 the 65 cars on the site and their photos are the truth: no re-sync from fengatecarsales.co.uk unless the dealer asks.)

**Cars from SNA Hub (built 6 Dec 2026; switched ON the same day on Saeed's yes):** the switch is `STOCK_FROM_HUB` in `src/app/data/stock-source.ts`. Change cars in SNA Hub, not in `vehicles.data.ts`: the deploy overwrites that file from SNA Hub (the committed copy is only the fallback). With `false` the site would use `vehicles.data.ts` as committed. With `true`:
- **Each deploy** first runs `scripts/stock-from-hub.mjs --if-on`, which writes `vehicles.data.ts` from SNA Hub's public cars (`dealers/driveline/vehicles`: on sale, reserved, or sold in the last 7 days; never drafts). It reads with no key, like any visitor. Photos the repo holds are written in the site's own form (`stock/driveline/…jpg`); photos added in SNA Hub keep their storage address. Fields, field order and car order follow the current file, so today's 65 cars give exactly today's file. It refuses an empty answer, and if SNA Hub can't be read, the build uses the committed list. The deploy then makes share images for new cars and changed prices.
- **Publish to website (built 7 Dec 2026, replaces the hourly check; live once the go-live steps below are done):** SNA Hub shows a bar, "N changes not on your website yet", and a list on its Website screen. The Owner or a Manager presses **Publish to website**; Sales see the changes but not the button. SNA Hub calls the worker's `POST /publish` (`workers/dvla-ves-proxy/publish.js`), which checks the person's own SNA Hub sign-in and staff record, then starts this workflow (`workflow_dispatch`, reason `publish`). No person's name goes into the GitHub run.
- **7 pm safety net:** the worker's cron starts the workflow at 19:00 UK time (reason `evening`, `if_changed`), which rebuilds only when SNA Hub's stock differs from the deployed `stock-version.json`. Nothing runs on a timer in GitHub any more.
- **How SNA Hub knows what is waiting:** every SNA Hub save stamps `updatedAt`. Each build writes each car's save time (`u`) and the cars left out (`left`, with the reason) into `stock-version.json`; SNA Hub compares its own cars with that file. The worker's `GET /publish/status` returns the file plus the latest runs (cached 5 s). No server, no extra Firestore reads.
- **Open pages show the published list only** (`OPEN_PAGES_READ_HUB = false` in `stock-source.ts`): visitors' pages never read SNA Hub, so a change appears when it is published, and visitor traffic costs no Firestore reads. `src/app/services/hub-stock.ts` stays for the test switch (`localStorage.hubStockEmulator`) and for turning that back on.
- **Go-live steps (each needs Saeed's yes):** 1) Saeed creates a fine-grained GitHub token (repository `saeedmurrad/driveline` only, Actions: read and write) and runs `wrangler secret put GITHUB_DEPLOY_TOKEN` in `workers/dvla-ves-proxy`; 2) deploy the worker; 3) deploy SNA Hub online (its `websitePublish` setting points at the worker); 4) push this repo (the workflow and the website change; the push deploys the site).
- `npm run stock:hub:check` lists what would change without writing anything.
- **Customer alerts** follow SNA Hub's changes: each deploy compares the live site's car summary with the new one and sends price drops and new arrivals (see Alerts above).

**Photo branding** (`scripts/brand-stock-photos.mjs`, since 2 Dec 2026): the source photos were taken in front of the old Fengate Car Sales banner. Every new photo goes through the photo tool on Saeed's Mac (`~/StudioProjects/tools/iopaint`, see its README): old signs are removed, outside shots of the whole car go on the DriveLine studio background, and every other shot gets a small DriveLine badge (top right). `scripts/stock-photo-branding.json` records each branded photo and the source photo it came from, so the fetcher keeps branded photos and only new or changed photos are processed. Unbranded originals are kept in `~/StudioProjects/tools/iopaint/originals/driveline/`. Without the tool (another computer) the step is skipped with a warning and the photos stay unbranded. The stock photo cache in the installable app (`ngsw-config.json`, data group `stock-photos`) has `"version": 2` so installed copies dropped the old photos; raise it again if all photos are ever replaced at the same addresses.
- 29 adverts show a mileage lower than the last MOT reading. The owner is fixing them at source; the site shows the official reading as information.

## 3a. Hub admin panel and multi-dealer (branch `hub-admin`, not yet live)

The Hub at `/hub` is being turned into the admin panel SNA Tech sells with the site
(plans: Showroom up to 15 vehicles on sale, Forecourt up to 40, Group no limit; see
`PLAN_VEHICLE_LIMITS` in `src/app/models/hub.model.ts`). It runs on Firebase directly
(sign-in, Firestore, Storage); there is no server.

- **Screens** (`src/app/pages/hub/`): Enquiries (`hub-leads`, also the sign-in), Stock
  (`hub-stock`), Website (`hub-site`), Dealers (`hub-dealers`, SNA Tech only), Help
  (`hub-help`). `hub-frame` holds the shared header and section links. All data goes
  through `HubAdminService`.
- **Data, per dealer:**
  - `dealers/{id}`: website settings and plan (public to read).
  - `dealers/{id}/vehicles/{id}`: stock. The public never sees `status: 'draft'`.
  - `dealers/{id}/leads/{id}`: enquiries.
  - Storage `dealers/{id}/...`: photos and logo.
  - **DriveLine's own enquiries stay in the original top-level `leads/`**; nothing was moved.
- **Who sees what:** `staff/{uid}` gains optional `dealerId` (missing = DriveLine) and
  `role: 'super'` (SNA Tech, every dealer). `firestore.rules` and `storage.rules` enforce
  it. Staff entries are still created by hand in the Firebase console, never from the website.
- **DriveLine live build is unchanged:** DriveLine has no `dealers/driveline` document, so
  its staff see the Hub exactly as before, and the public pages still use the baked-in
  stock. Its phone, WhatsApp and wording now come from `DealerContextService`, with the
  same values.
- **Tenant build** (`environment.tenant.ts`, `firestoreTenant: true`): a dealer website that
  reads its details and stock from the Hub. The dealer is chosen by the web address
  (`dealers.domains`), or `?dealer=ID` on localhost.
- **Not done yet:** hosting and a deploy pipeline for tenant sites; the public pages' body
  text and hero photos are still DriveLine's (only name, logo, colour, design, contact
  details, hours, social links, home headline and introduction, finance and warranty
  wording and reviews are per dealer); the vehicle check worker only accepts the DriveLine
  site's address; Storage and the new rules are not deployed; dealer logins are made by hand.
- **The old platform Hub** (`hub-shell`, `hub-login`, `hub-dashboard`, `hub-enquiries`,
  `platform/`) is no longer routed. Builds without Firebase have no Hub.

**Testing the Hub** (emulators only, made-up dealers):
```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21 PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH"
npx firebase emulators:start --only auth,firestore,storage --project driveline-car-sales   # terminal 1
node scripts/mock-vehicle-apis.mjs                                                          # terminal 2
npx ng serve --configuration tenant --port 4210                                             # terminal 3
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
node scripts/hub-seed-emulator.mjs && node scripts/hub-admin-check.mjs                      # 100 checks; ENGINE=webkit too
npm run test:rules                                                                          # rules, incl. multi-dealer and photos
```
Reseed before each run of `hub-admin-check.mjs`. To look around by hand, open
`http://localhost:4210/hub?emulators=1`; the logins are listed at the top of
`scripts/hub-seed-emulator.mjs`.

## 4. Commands (run in `driveline/`)

```bash
npm ci
npx ng serve                                  # dev server
npx ng test --watch=false                     # unit tests (47)
npm run test:worker                           # Cloudflare worker tests (21)
npm run test:stock-hub                        # cars from SNA Hub: export checks on a local emulator (47; Java 21+)
npm run stock:hub:check                       # what SNA Hub's cars would change in vehicles.data.ts (writes nothing)
npm run build:gh-pages && cp dist/driveline/browser/index.csr.html dist/driveline/browser/404.html
node scripts/serve-dist.mjs                   # serve the build like the live host on :4310
```

## 5. Testing before deploys

**Keep the cycle short (the owner, 3 Dec 2026: the full cycle took too long).** Test what the change touches, and what it could break, in Chrome and WebKit, then stop. Something already checked is not checked again unless a change touches it. Run the full list below only for changes that reach every page (global CSS, header, fonts, routing, the service worker).

Build, serve on port 4310, then run the checks that apply. Use Chrome **and** WebKit (Safari's engine); desktop Chrome's phone mode misses iPhone problems.

- **Unit tests:** `npx ng test --watch=false`, and `npm run test:worker` if the worker changed.
- **Layout:** `node scripts/layout-audit.mjs` in Chrome and with `ENGINE=webkit`, run for each `THEME=` (empty = Prestige, the default; `default` = Classic; `forecourt`). Covers 22 pages and 9 widths from 360 to 2560.
- **Accessibility:** `node scripts/a11y-check.mjs` for each `THEME=` (empty, `default`, `forecourt`). It must report 0 issues.
- **Pop-ups and forms:** `node scripts/interaction-audit.mjs` for each `SITE_THEME=` (empty, `default`, `forecourt`). Include short screens with `WIDTHS=360x560,844x390`, because the phone menu must scroll inside itself. **Any global CSS change needs this audit too.**
- **End to end:** `scripts/e2e-site-check.mjs` (about 140 checks), run against the Firebase emulators so no test enquiry reaches the live database. Most checks run in Classic (stored before each page loads, under both `dlTheme` and `dlThemePreview`); the home page, the Prestige-only lock and the Prestige home page with its slider are checked as a first visit (Prestige):
  ```bash
  export JAVA_HOME=/opt/homebrew/opt/openjdk@21 PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH"
  npx firebase emulators:exec --config firebase.alt-ports.json --only auth,firestore --project driveline-car-sales \
    "FIRESTORE_EMULATOR_HOST=127.0.0.1:8380 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9399 node scripts/e2e-site-check.mjs"
  ```
  Use `firebase.alt-ports.json` when ports 8080 or 9099 are taken by another project's emulators. Never stop those emulators.
- **Customer alerts from SNA Hub:** `npm run test:stock-alerts` (34 checks): test cars on the emulator, a stand-in live site, the real worker code with throwaway keys, and stand-in browsers that decrypt what they get. It never reads the real admin key or calls the real worker.
- **Cars from SNA Hub:** `npm run test:stock-hub` (47 checks), and for the browser side `DIST=<build> node scripts/stock-from-hub-browser.mjs` under the same emulator command (26 checks, Chrome and WebKit). The build needs a `404.html`. Both use test copies of the cars on the emulator and never touch the real car file or switch. The emulator needs Java 21+; Android Studio's runtime works: `export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`.
- **Installable app:** `npm run test:pwa` (42 checks: install, offline, update). Every other script blocks the service worker on purpose.
- **Classic unchanged:** take `THEME=default OUT=before.json node scripts/style-snapshot.mjs` on a build of the commit before your change, then the same on your build, and `node scripts/style-snapshot.mjs --diff before.json after.json` proves Classic looks the same. Compare two local builds (or the live site with itself): the live build has the MOT lookup parts that a local build lacks, so live-vs-local reports false differences.
- **Alerts:** `scripts/alerts-check.mjs` sends real notifications in a visible Chrome window against a local copy of the worker (`scripts/local-push-worker.mjs`, which reads `workers/dvla-ves-proxy/.dev.vars`). After a deploy, `scripts/alerts-live-check.mjs` checks the live site and removes its own test sign-up.
- **MOT band, MOT check page and "Look up" button:** these only render in a build where `dvlaLookupUrl` is set.
  1. Temporarily point `src/environments/environment.github-pages.ts` at `http://127.0.0.1:4320`.
  2. Build to `dist/e2e-vehicle-check`, then restore the file.
  3. Serve the build on 4311 and `scripts/mock-vehicle-apis.mjs` on 4320.
  4. Run `scripts/e2e-vehicle-check.mjs` with `BASE_URL=http://127.0.0.1:4311`.

  Without this, audits on the normal build report "scope not found: app-vehicle-check-band"; that report is expected. While visitors get Prestige only, the pop-up audit also reports "scope not found: [aria-label="Website theme"]" (the phone menu has no theme buttons); that is expected too.

After pushing, watch the deploy with `gh run watch`, then check the live site (for example `BASE_URL=https://drivelinecarsales.co.uk` with the layout audit or the budget and alerts checks).

## 6. Deploying

- **Website:** commit in `driveline/`, then push to `main`. The GitHub account is `saeedmurrad`:
  ```bash
  T=$(gh auth token --user saeedmurrad)
  git push "https://x-access-token:${T}@github.com/saeedmurrad/driveline.git" HEAD:main
  ```
  CI injects the worker URL (secret `DVLA_LOOKUP_URL`) and checks `/health` before turning on the lookup button.
- **Worker:** run `npx wrangler deploy` in `workers/dvla-ves-proxy/` (Cloudflare account snatechltd@gmail.com).
  - Its secrets are `DVLA_API_KEY`, `MOT_CLIENT_ID`, `MOT_CLIENT_SECRET`, `MOT_TOKEN_URL`, `MOT_API_KEY`, `VAPID_PRIVATE_JWK` and `PUSH_ADMIN_KEY`. They live only on Cloudflare; never put them in the repo or print them.
  - Check it with `curl -H "Origin: https://drivelinecarsales.co.uk" https://driveline-dvla-ves-proxy.snatechltd.workers.dev/health`, which should return `{"dvla":true,"mot":true,"push":true}`.
  - The DVSA MOT key must be used at least every 90 days; the live car pages do that.
- **Firestore and Storage rules: do not deploy them from this repo.** Since 5 December 2026 the project's live rules are a combined file (this site's rules plus SNA Hub's), built and deployed from the private SNA Hub repo. Deploying `firestore.rules` or `storage.rules` from here would put the website-only rules back and lock every SNA Hub login out, so `npm run deploy:rules` now stops with a message.
  - To change a rule: edit it here and run `npm run test:rules`. Then the SNA Hub repo takes a copy of the file, rebuilds the combined rules, runs both rule tests and deploys them. That deploy needs Saeed's yes.
  - The website's automatic deploy (`.github/workflows/deploy-website.yml`) publishes pages only, never rules.
  - The Firebase account is saeedmurrad@gmail.com.
- **Local secret files** (git-ignored; **never delete them**):
  - `.env.push-admin.local`: the admin key for `alerts:send`.
  - `workers/dvla-ves-proxy/.env.vapid-private.local`: the alert signing key. Making a new pair switches off alerts for everyone who signed up.
  - `workers/dvla-ves-proxy/.dev.vars`: local worker secrets.

## 7. Rules from the owner (must follow)

- **Never delete any of Saeed's data without asking first and getting an explicit "yes"** for that specific deletion: files, folders, database records, branches, commits and cloud resources. That includes `rm`, `git reset --hard`, `git clean`, `git checkout -- .`, force-push and overwriting without a backup. Testing is no exception: never wipe or overwrite real data.
- **Never send test enquiries or forms to the live database.** Use the emulators.
- **Never commit these:**
  - `scripts/firebase-deploy-apphosting.sh` (local edits)
  - `.firebaseignore`, `.claude/`, `STOCK-CHECK-REPORT.md`
  - anything in `../divinebytes/`
  - `../TECHNICAL_INTERVIEW_PREP_200_PLUS_QA.md`
  - any secret file
- **A "theme" or "redesign" means a different design:** its own components, section layouts, image treatment and animations, built with DriveLine's real content. A recolour with new fonts is not a theme. Never invent numbers, reviews or claims.
- **Design for big screens too, not only phones.** The showroom PCs have 1920px monitors. From 1600px the page fills the width (`BIG SCREENS` in `src/styles.css`; `.pf-wrap` and `.fc-wrap` match it) and text scales up a little: no wide empty margins at the sides. Outlined background words (DRIVELINE) always show whole, never cut off at an edge. Check 1920 and 2560 screenshots of every page you change.
- **Test what you changed before saying it is done (how far: section 5), and verify on the live site after deploying.** Report test failures honestly.
- **Keep load low on the Mac:** at most two test streams at once and no multi-agent swarms. Heavy parallel runs have frozen it before. Shut down any iOS simulator you boot.
- **Saeed writes in Hindi/Urdu/English.** Reply in plain English with short progress updates during long work; long silence annoys him.
- **Deposit amounts, refund terms, finance wording, price promises or guarantees** must be approved by the dealer before going live (FCA and consumer-law sensitive).
- **Home page figures are worked out from data** (years since 2006, stock on sale, the average of the reviews on the site). Never hard-code a sales count, rating or "100%" claim. A "was" price must be a real earlier price held for at least 28 days (`scripts/stock-history.mjs`). Phone links use `telHref()` (tel:+44…).

## 8. Open items and ideas (not built)

- **Paid reservation with a refundable deposit:** needs a Stripe account plus the owner's amount and refund terms.
- **Finance eligibility (soft search):** needs the dealer's finance broker tool and FCA number. The FCA number is still missing from the site.
- **Developer fix list, 4 Dec 2026** (Claude Doc https://claude.ai/artifact/XFYTfbLzTjPHUHV5nwquXf): still waiting on the dealer for a full finance representative example with the lender's name, the FCA firm reference number and broker statement, real Facebook/Instagram/X profile links (icons stay hidden until then), confirmation of nationwide delivery and of the finance-partner logos.
- **Instant part-exchange price:** needs a paid valuation data service.
- **Live Google review score:** needs a Google API key.
- **Automatic stock sync on a timer:** built as "cars from SNA Hub" (section 3, switched on 6 Dec 2026), with customer alerts from its changes. Since 7 Dec 2026 SNA Hub's "Publish to website" button and a 7 pm automatic publish replace the hourly check (section 3).
- **Buying guides and a blog** for local search traffic, plus pages for paint protection, extended warranty and sale-or-return if the dealer offers them.
- **Email alerts for enquiries** (staff get push notifications only today); this would need an email-sending account.
- **Presentation plan for the owner:** a Claude artifact at https://claude.ai/artifact/McqWAFQQKMyDomMAQRmTh3 (private to Saeed).
