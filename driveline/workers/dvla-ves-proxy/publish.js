/**
 * Publishing the website from SNA Hub (the deploy is .github/workflows/deploy-website.yml).
 *
 *   GET  /publish/status   What the website shows now (the deployed stock-version.json: each car with
 *                          the time SNA Hub last saved it) and the latest website deploys. Nothing in
 *                          it is private: the same file is public on the website, and no person's name
 *                          is in a run (the repository is public).
 *   POST /publish          Starts a website deploy that takes SNA Hub's cars ("Publish to website").
 *                          It needs the person's SNA Hub sign-in (Authorization: Bearer <Firebase ID
 *                          token>). The worker reads their own staff record with that token, so Firebase
 *                          itself checks the sign-in, and only an Owner or a Manager of the website's
 *                          dealer (or SNA Tech) may publish.
 *   scheduled              The evening publish, only when switched on (EVENING_PUBLISH = "on" and the
 *                          cron in wrangler.toml; both off since 7 December 2026, Saeed's call: the
 *                          website is published by hand from SNA Hub). At 7 pm UK time (the cron
 *                          fires at 18:00 and 19:00 UTC; the one that is 7 pm in London goes ahead)
 *                          it starts the deploy with if_changed, so it deploys only when SNA Hub's
 *                          stock differs from the website's.
 *
 * Secret: GITHUB_DEPLOY_TOKEN, a fine-grained GitHub token for the website's repository with only
 *         "Actions: Read and write" (it can start and read workflow runs, nothing else).
 * Vars:   FIREBASE_PROJECT_ID, FIRESTORE_DATABASE, PUBLISH_DEALER, GITHUB_REPO, DEPLOY_WORKFLOW, SITE_VERSION_URL,
 *         EVENING_PUBLISH ("on" switches the evening publish on; anything else is off).
 * Tests point FIRESTORE_BASE and GITHUB_API at stand-ins.
 */

export const EVENING_HOUR = 19;
/**
 * The hour (London) of the scheduled run: EVENING_HOUR in wrangler.toml [vars], else 7 pm. Once the
 * website reads SNA Hub live (a database per dealer), the run only refreshes the built pages that
 * search engines read, at night (e.g. "3"), and only when SNA Hub's stock changed.
 */
export const runHour = (env) => {
  const h = Number(String(env.EVENING_HOUR ?? '').trim() || EVENING_HOUR);
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : EVENING_HOUR;
};
const hourWords = (h) => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} am` : `${h - 12} pm`);
/** Whether the evening publish is switched on (wrangler.toml [vars] EVENING_PUBLISH = "on"). */
export const eveningOn = (env) => String(env.EVENING_PUBLISH ?? '').trim().toLowerCase() === 'on';
const RUNS_SHOWN = 5;
const CACHE_SECONDS = 5;
const UA = 'driveline-website-publisher';

const repo = (env) => env.GITHUB_REPO || 'saeedmurrad/driveline';
const workflow = (env) => env.DEPLOY_WORKFLOW || 'deploy-website.yml';
const api = (env) => (env.GITHUB_API || 'https://api.github.com').replace(/\/+$/, '');
const firestoreBase = (env) => (env.FIRESTORE_BASE || 'https://firestore.googleapis.com/v1').replace(/\/+$/, '');
const project = (env) => env.FIREBASE_PROJECT_ID || 'driveline-car-sales';
const database = (env) => env.FIRESTORE_DATABASE || '(default)';
const dealer = (env) => env.PUBLISH_DEALER || 'driveline';
const versionUrl = (env) => env.SITE_VERSION_URL || 'https://driveline-car-sales.web.app/stock-version.json';

export const publishConfigured = (env) => !!env.GITHUB_DEPLOY_TOKEN;

const github = (env, path, init = {}) =>
  fetch(`${api(env)}/repos/${repo(env)}/actions/workflows/${workflow(env)}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${env.GITHUB_DEPLOY_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': UA,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });

/** Who started a run, from its name (see run-name in the workflow) and its event. */
export function runReason(run) {
  const name = String(run.display_title ?? run.name ?? '');
  if (run.event === 'workflow_dispatch' && name.startsWith('Publish from SNA Hub')) return 'publish';
  if (run.event === 'workflow_dispatch' && name.startsWith('Evening publish')) return 'evening';
  return run.event === 'push' ? 'code' : 'manual';
}

/** A run as SNA Hub shows it. */
export function shortRun(run) {
  const done = run.status === 'completed';
  return {
    id: run.id,
    reason: runReason(run),
    state: done ? 'done' : run.status === 'in_progress' ? 'running' : 'queued',
    ok: done ? run.conclusion === 'success' : null,
    started: run.run_started_at ?? run.created_at ?? null,
    finished: done ? run.updated_at ?? null : null,
  };
}

async function recentRuns(env) {
  const r = await github(env, `/runs?per_page=${RUNS_SHOWN}`);
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const body = await r.json();
  return (Array.isArray(body.workflow_runs) ? body.workflow_runs : []).map(shortRun);
}

async function deployedVersion(env) {
  const r = await fetch(`${versionUrl(env)}?t=${Date.now()}`, { headers: { 'User-Agent': UA }, cf: { cacheTtl: 0 } });
  if (!r.ok) return null;
  const v = await r.json();
  if (!v || typeof v.hash !== 'string' || !Array.isArray(v.stock)) return null;
  return { hash: v.hash, at: v.at ?? null, cars: v.cars ?? v.stock.length, stock: v.stock, left: Array.isArray(v.left) ? v.left : [] };
}

/** GET /publish/status. A few seconds' cache, so many open SNA Hub screens ask GitHub once. */
export async function publishStatus(env, ctx) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request('https://cache.driveline.internal/publish/status');
  const hit = cache && (await cache.match(key));
  if (hit) return [200, await hit.json()];
  const [deployed, runs] = await Promise.all([
    deployedVersion(env).catch(() => null),
    publishConfigured(env) ? recentRuns(env).catch(() => null) : Promise.resolve(null),
  ]);
  const body = {
    configured: publishConfigured(env),
    deployed,
    runs,
    busy: Array.isArray(runs) && runs.some((r) => r.state !== 'done'),
    // When the evening publish runs, UK time; null while it is switched off (SNA Hub then promises no automatic publish).
    evening: eveningOn(env) ? `${String(runHour(env)).padStart(2, '0')}:00` : null,
  };
  if (cache) {
    const put = cache.put(key, new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${CACHE_SECONDS}` } }));
    ctx?.waitUntil ? ctx.waitUntil(put) : await put;
  }
  return [200, body];
}

/** The claims of a Firebase ID token, unchecked (Firestore checks the signature when the token is used). */
export function tokenClaims(token) {
  try {
    const part = token.split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** The person's staff record, read with their own sign-in (so Firestore checks it), or a refusal. */
async function staffOf(token, env) {
  const claims = tokenClaims(token);
  const uid = claims?.user_id ?? claims?.sub;
  if (!uid || typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return { refuse: [401, 'Sign in to SNA Hub again, then publish.'] };
  if (claims.aud !== project(env)) return { refuse: [401, 'This sign-in is not for this website.'] };
  if (typeof claims.exp === 'number' && claims.exp * 1000 < Date.now()) return { refuse: [401, 'Your sign-in has run out. Sign in to SNA Hub again, then publish.'] };
  const r = await fetch(`${firestoreBase(env)}/projects/${project(env)}/databases/${database(env)}/documents/staff/${uid}`, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': UA },
  });
  if (r.status === 401) return { refuse: [401, 'Sign in to SNA Hub again, then publish.'] };
  if (r.status === 403 || r.status === 404) return { refuse: [403, 'Only the owner or a manager can publish the website.'] };
  if (!r.ok) return { refuse: [502, 'Your sign-in could not be checked just now. Try again in a minute.'] };
  const fields = (await r.json()).fields ?? {};
  return { role: fields.role?.stringValue ?? '', dealerId: fields.dealerId?.stringValue ?? '' };
}

async function dispatch(env, inputs) {
  const r = await github(env, '/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', inputs }) });
  if (r.status !== 204 && !r.ok) throw new Error(`GitHub answered ${r.status}`);
}

/** POST /publish: [status, body]. */
export async function publish(request, env) {
  if (!publishConfigured(env)) return [503, { error: 'Publishing is not set up yet. Tell SNA Tech.' }];
  const m = /^Bearer\s+(\S+)$/.exec(request.headers.get('Authorization') ?? '');
  if (!m) return [401, { error: 'Sign in to SNA Hub, then publish.' }];
  const who = await staffOf(m[1], env);
  if (who.refuse) return [who.refuse[0], { error: who.refuse[1] }];
  const allowed = who.role === 'super' || (who.dealerId === dealer(env) && (who.role === 'owner' || who.role === 'manager'));
  if (!allowed) return [403, { error: 'Only the owner or a manager can publish the website.' }];
  // A publish that has not started yet reads SNA Hub when it starts, so it takes this change too.
  let runs = [];
  try { runs = await recentRuns(env); } catch { runs = []; }
  if (runs.some((r) => r.reason === 'publish' && r.state === 'queued')) return [202, { started: false, waiting: true }];
  try {
    await dispatch(env, { reason: 'publish' });
  } catch {
    return [502, { error: 'GitHub did not start the website update. Try again in a minute; if it keeps failing, tell SNA Tech.' }];
  }
  return [202, { started: true }];
}

/** The hour in London (0 to 23) at `now`. */
export const ukHour = (now) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' }).format(now));

/** The scheduled run: at its hour UK time (7 pm unless EVENING_HOUR says), rebuild if SNA Hub's stock changed. Nothing while it is switched off. */
export async function eveningPublish(env, now = new Date()) {
  if (!eveningOn(env)) return 'switched off';
  if (!publishConfigured(env)) return 'not set up';
  const hour = runHour(env);
  if (ukHour(now) !== hour) return `not ${hourWords(hour)} in London (${ukHour(now)}:00)`;
  await dispatch(env, { reason: 'evening', if_changed: 'true' });
  return 'started';
}
