# DriveLine vehicle check worker (Cloudflare Workers, free)

One small worker lets the static website use the two **free official** UK vehicle APIs
without ever putting a key in the browser:

| Route | Upstream | Gives |
|---|---|---|
| `POST /` body `{"registrationNumber":"AB12CDE"}` | DVLA Vehicle Enquiry Service | make, colour, fuel, engine, year, tax + MOT status |
| `GET /mot/AB12CDE` | DVSA MOT History API | make, **model**, colour, fuel, engine, recall status, every MOT test with mileage, advisories and failures |
| `GET /health` | – | which features are set up (`dvla`, `mot`, `push`, `publish`) |
| `GET /publish/status` | the deployed `stock-version.json` + GitHub Actions | what the website shows and the latest website updates (for SNA Hub's "changes not on your website yet") |
| `POST /publish` (SNA Hub sign-in) | GitHub Actions | starts a website update; Owner, Manager or SNA Tech only |

Only drivelinecarsales.co.uk (and localhost) may call it from a browser. MOT answers are
cached for 12 hours. The website switches each feature on by itself:
**Sell Your Car → Look up** and the **MOT history** tab on every car page.

Live worker: `https://driveline-dvla-ves-proxy.snatechltd.workers.dev` on the SNA Tech
Cloudflare account (snatechltd@gmail.com), stored in the GitHub secret `DVLA_LOOKUP_URL`
since 11 Nov 2026. (An older copy of the first version still runs on another Cloudflare
account at `driveline-dvla-ves-proxy.driveline-dvla-ves-proxy.workers.dev`; nothing uses it.)

## 1. Get the free keys (Saeed, once)

**Applied 11 Nov 2026** by SNATECH LTD (contact info@snatech.co.uk): DVLA VES application
submitted; DVSA MOT History form reference **AW3LC5AD**. Keys arrive by email.

- **DVLA VES key**: https://register-for-ves.driver-vehicle-licensing.api.gov.uk
- **DVSA MOT History**: https://documentation.history.mot.api.gov.uk/mot-history-api/register
  (review takes up to 5 working days; the email contains client ID, client secret,
  token URL and API key). The key is revoked after 90 days without use, which the live
  site prevents.

## 2. Put them on the worker

```bash
cd driveline/workers/dvla-ves-proxy
wrangler login                      # opens Cloudflare in the browser
wrangler secret put DVLA_API_KEY
wrangler secret put MOT_CLIENT_ID
wrangler secret put MOT_CLIENT_SECRET
wrangler secret put MOT_TOKEN_URL   # https://login.microsoftonline.com/<tenant>/oauth2/v2.0/token
wrangler secret put MOT_API_KEY
wrangler deploy
```

## 3. Redeploy the site

Push to `main` (or re-run the Pages workflow). The deploy asks the worker's `/health`
and only switches the features on when it answers; until then the Look up button and
MOT tab stay hidden, so customers never see a broken button.

## 4. Publish to website (SNA Hub, built 7 Dec 2026)

`publish.js`. SNA Hub's **Publish to website** button calls `POST /publish` with the person's
own Firebase sign-in. The worker reads that person's `staff/{uid}` record through Firestore with
their own token (so Firestore checks the sign-in) and allows role `super`, or `owner`/`manager`
of the dealer in `PUBLISH_DEALER`. It then starts `deploy-website.yml` on `main`
(`workflow_dispatch`, reason `publish`); no name goes into the GitHub run. A second press while
one is already queued waits for it instead of starting another.

The cron in `wrangler.toml` (`0 18,19 * * *`, UTC) goes ahead only when it is 19:00 in the UK
(so it follows summer time) and starts the workflow with `if_changed`: it rebuilds only when SNA
Hub's stock differs from the deployed site.

It needs one secret, set by Saeed (never in chat or a file):

```bash
cd driveline/workers/dvla-ves-proxy
wrangler secret put GITHUB_DEPLOY_TOKEN   # fine-grained token: repo saeedmurrad/driveline only, Actions read and write
wrangler deploy
```

Without it `/publish/status` says `configured: false`, SNA Hub says "Publishing is not switched on
yet", and `POST /publish` answers 503. The plain settings (`PUBLISH_DEALER`, `GITHUB_REPO`,
`DEPLOY_WORKFLOW`, `SITE_VERSION_URL`) are in `[vars]`.

## Tests

- `node --test workers/dvla-ves-proxy/worker.test.mjs workers/dvla-ves-proxy/publish.test.mjs`
  (or `npm run test:worker`): worker logic with mocked APIs.
- `node scripts/mock-vehicle-apis.mjs` runs this worker locally with stand-in DVLA/DVSA
  servers; `scripts/e2e-vehicle-check.mjs` then tests the website features in Chrome.

`dvsa-mot-history-openapi.yml` is the official DVSA spec (Open Government Licence v3.0).
