// node --test workers/dvla-ves-proxy/publish.test.mjs   (no network: fetch is mocked)
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.js';
import { eveningPublish, publish, publishStatus, runReason, shortRun, tokenClaims, ukHour } from './publish.js';

const HUB = 'https://hub.snatech.co.uk';
const env = { GITHUB_DEPLOY_TOKEN: 'gh-token', FIREBASE_PROJECT_ID: 'driveline-car-sales', PUBLISH_DEALER: 'driveline', GITHUB_REPO: 'saeedmurrad/driveline', DEPLOY_WORKFLOW: 'deploy-website.yml', SITE_VERSION_URL: 'https://driveline-car-sales.web.app/stock-version.json' };
const RUNS = 'https://api.github.com/repos/saeedmurrad/driveline/actions/workflows/deploy-website.yml/runs';
const DISPATCH = 'https://api.github.com/repos/saeedmurrad/driveline/actions/workflows/deploy-website.yml/dispatches';
const STAFF = 'https://firestore.googleapis.com/v1/projects/driveline-car-sales/databases/(default)/documents/staff/';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (claims = {}) => `${b64({ alg: 'RS256' })}.${b64({ aud: 'driveline-car-sales', user_id: 'uid-1', sub: 'uid-1', exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}.signature`;
const staff = (role, dealerId = 'driveline') => new Response(JSON.stringify({ fields: { role: { stringValue: role }, dealerId: { stringValue: dealerId } } }), { status: 200 });
const runsBody = (runs) => new Response(JSON.stringify({ total_count: runs.length, workflow_runs: runs }), { status: 200 });
const run = (o = {}) => ({ id: 1, name: 'Deploy website', display_title: 'Publish from SNA Hub', event: 'workflow_dispatch', status: 'completed', conclusion: 'success', run_started_at: '2026-12-07T10:00:00Z', created_at: '2026-12-07T10:00:00Z', updated_at: '2026-12-07T10:02:00Z', ...o });
const version = { hash: 'abc123', cars: 2, source: 'SNA Hub', at: '2026-12-07T10:01:00Z', stock: [{ id: '1', price: 5000, u: '2026-12-07T09:00:00Z' }, { id: '2', price: 7000 }], left: [{ id: '3', why: 'no price' }] };

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return handler(String(url), init, calls.length); };
  return calls;
}
const post = (auth) => new Request('https://worker.test/publish', { method: 'POST', headers: { Origin: HUB, ...(auth ? { Authorization: auth } : {}) } });

test('who started a run, from its name and event', () => {
  assert.equal(runReason(run()), 'publish');
  assert.equal(runReason(run({ display_title: 'Evening publish from SNA Hub (if anything changed)' })), 'evening');
  assert.equal(runReason(run({ event: 'push', display_title: 'Publish from SNA Hub' })), 'code');
  assert.equal(runReason(run({ display_title: 'Deploy website (started by hand)' })), 'manual');
  assert.deepEqual(shortRun(run({ status: 'in_progress', conclusion: null })), { id: 1, reason: 'publish', state: 'running', ok: null, started: '2026-12-07T10:00:00Z', finished: null });
  assert.equal(shortRun(run({ status: 'queued', conclusion: null })).state, 'queued');
  assert.equal(shortRun(run({ conclusion: 'failure' })).ok, false);
  assert.equal(shortRun(run({ conclusion: 'cancelled' })).ok, false);
});

test('status: what the website shows and the latest runs', async () => {
  const calls = mockFetch((url) => {
    if (url.startsWith(env.SITE_VERSION_URL)) return new Response(JSON.stringify(version), { status: 200 });
    if (url.startsWith(RUNS)) return runsBody([run({ status: 'in_progress', conclusion: null }), run({ id: 0, event: 'push', display_title: 'A commit' })]);
    return new Response('no', { status: 500 });
  });
  const [status, body] = await publishStatus(env);
  assert.equal(status, 200);
  assert.equal(body.configured, true);
  assert.equal(body.deployed.hash, 'abc123');
  assert.equal(body.deployed.stock[0].u, '2026-12-07T09:00:00Z');
  assert.deepEqual(body.deployed.left, [{ id: '3', why: 'no price' }]);
  assert.equal(body.runs.length, 2);
  assert.equal(body.runs[1].reason, 'code');
  assert.equal(body.busy, true);
  assert.equal(body.evening, null, 'the evening publish is off unless EVENING_PUBLISH is "on"');
  const gh = calls.find((c) => c.url.startsWith(RUNS));
  assert.equal(gh.init.headers.Authorization, 'Bearer gh-token');
  assert.match(gh.init.headers['User-Agent'], /\S/);
  assert.match(calls.find((c) => c.url.startsWith(env.SITE_VERSION_URL)).url, /\?t=\d+$/);
});

test('status without the GitHub token: what the website shows, no runs, not configured', async () => {
  const calls = mockFetch((url) => (url.startsWith(env.SITE_VERSION_URL) ? new Response(JSON.stringify(version), { status: 200 }) : new Response('no', { status: 500 })));
  const [, body] = await publishStatus({ ...env, GITHUB_DEPLOY_TOKEN: '' });
  assert.equal(body.configured, false);
  assert.equal(body.runs, null);
  assert.equal(body.deployed.hash, 'abc123');
  assert.ok(!calls.some((c) => c.url.includes('api.github.com')));
});

test('status when the website file or GitHub cannot be read', async () => {
  mockFetch(() => new Response('down', { status: 503 }));
  const [status, body] = await publishStatus(env);
  assert.equal(status, 200);
  assert.equal(body.deployed, null);
  assert.equal(body.runs, null);
  assert.equal(body.busy, false);
});

test('publish: refused without a token on the worker, without a sign-in, or with a bad one', async () => {
  const calls = mockFetch(() => assert.fail('nothing may be asked'));
  assert.equal((await publish(post(`Bearer ${token()}`), { ...env, GITHUB_DEPLOY_TOKEN: '' }))[0], 503);
  assert.equal((await publish(post(null), env))[0], 401);
  assert.equal((await publish(post('Bearer not-a-token'), env))[0], 401);
  assert.equal((await publish(post(`Bearer ${token({ aud: 'another-project' })}`), env))[0], 401);
  assert.equal((await publish(post(`Bearer ${token({ exp: 1000 })}`), env))[0], 401);
  assert.equal((await publish(post(`Bearer ${token({ user_id: '../x', sub: '../x' })}`), env))[0], 401);
  assert.equal(calls.length, 0);
});

test('publish: Firebase checks the sign-in (the staff record is read with the person\'s own token)', async () => {
  const t = token();
  for (const [answer, want] of [[401, 401], [403, 403], [404, 403], [500, 502]]) {
    const calls = mockFetch((url) => (url.startsWith(STAFF) ? new Response('{}', { status: answer }) : assert.fail(`not asked: ${url}`)));
    const [status] = await publish(post(`Bearer ${t}`), env);
    assert.equal(status, want, `Firestore ${answer}`);
    assert.equal(calls[0].url, `${STAFF}uid-1`);
    assert.equal(calls[0].init.headers.Authorization, `Bearer ${t}`);
  }
});

test('publish: only an Owner or Manager of the website\'s dealer, or SNA Tech', async () => {
  for (const [role, dealerId, ok] of [['sales', 'driveline', false], ['workshop', 'driveline', false], ['accounts', 'driveline', false], ['owner', 'other-autos', false], ['manager', 'other-autos', false], ['', 'driveline', false], ['owner', 'driveline', true], ['manager', 'driveline', true], ['super', '', true]]) {
    const calls = mockFetch((url) => {
      if (url.startsWith(STAFF)) return staff(role, dealerId);
      if (url.startsWith(RUNS)) return runsBody([run()]);
      if (url === DISPATCH) return new Response(null, { status: 204 });
      return assert.fail(url);
    });
    const [status, body] = await publish(post(`Bearer ${token()}`), env);
    assert.equal(status, ok ? 202 : 403, `${role} of ${dealerId}`);
    assert.equal(calls.some((c) => c.url === DISPATCH), ok, `${role} of ${dealerId} dispatch`);
    if (!ok) assert.match(body.error, /owner or a manager/);
  }
});

test('publish: starts the deploy on main with reason "publish", nothing else', async () => {
  const calls = mockFetch((url) => {
    if (url.startsWith(STAFF)) return staff('owner');
    if (url.startsWith(RUNS)) return runsBody([run({ status: 'in_progress', conclusion: null })]);
    if (url === DISPATCH) return new Response(null, { status: 204 });
    return assert.fail(url);
  });
  const [status, body] = await publish(post(`Bearer ${token()}`), env);
  assert.equal(status, 202);
  assert.deepEqual(body, { started: true });
  const d = calls.find((c) => c.url === DISPATCH);
  assert.equal(d.init.method, 'POST');
  assert.deepEqual(JSON.parse(d.init.body), { ref: 'main', inputs: { reason: 'publish' } });
  assert.equal(d.init.headers.Authorization, 'Bearer gh-token');
  assert.ok(!d.init.body.includes('uid-1'), 'no person in the run');
});

test('publish: a publish still waiting to start takes this change too (no second one)', async () => {
  const calls = mockFetch((url) => {
    if (url.startsWith(STAFF)) return staff('manager');
    if (url.startsWith(RUNS)) return runsBody([run({ status: 'queued', conclusion: null }), run({ id: 0, status: 'in_progress', conclusion: null })]);
    return assert.fail(url);
  });
  const [status, body] = await publish(post(`Bearer ${token()}`), env);
  assert.equal(status, 202);
  assert.deepEqual(body, { started: false, waiting: true });
  assert.ok(!calls.some((c) => c.url === DISPATCH));
});

test('publish: GitHub refusing to start it is said plainly', async () => {
  mockFetch((url) => {
    if (url.startsWith(STAFF)) return staff('owner');
    if (url.startsWith(RUNS)) return runsBody([]);
    if (url === DISPATCH) return new Response('{"message":"Bad credentials"}', { status: 401 });
    return assert.fail(url);
  });
  const [status, body] = await publish(post(`Bearer ${token()}`), env);
  assert.equal(status, 502);
  assert.match(body.error, /did not start/);
  assert.ok(!JSON.stringify(body).includes('gh-token'));
});

test('the hour in London, winter and summer', () => {
  assert.equal(ukHour(new Date('2026-12-07T19:00:00Z')), 19);
  assert.equal(ukHour(new Date('2026-12-07T18:00:00Z')), 18);
  assert.equal(ukHour(new Date('2027-07-07T18:00:00Z')), 19);
  assert.equal(ukHour(new Date('2027-07-07T19:00:00Z')), 20);
});

test('evening: switched off unless EVENING_PUBLISH is "on" (off since 7 Dec 2026)', async () => {
  const calls = mockFetch((url) => (url === DISPATCH ? new Response(null, { status: 204 }) : assert.fail(url)));
  for (const value of [undefined, '', 'off', 'yes']) {
    assert.equal(await eveningPublish({ ...env, EVENING_PUBLISH: value }, new Date('2026-12-07T19:00:00Z')), 'switched off');
  }
  assert.equal(calls.length, 0);
});

test('evening, when switched on: only at 7 pm in London, and only "if changed"', async () => {
  const on = { ...env, EVENING_PUBLISH: 'on' };
  const calls = mockFetch((url) => (url === DISPATCH ? new Response(null, { status: 204 }) : assert.fail(url)));
  assert.equal(await eveningPublish(on, new Date('2026-12-07T18:00:00Z')), 'not 7 pm in London (18:00)');
  assert.equal(calls.length, 0);
  assert.equal(await eveningPublish(on, new Date('2026-12-07T19:00:00Z')), 'started');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main', inputs: { reason: 'evening', if_changed: 'true' } });
  assert.equal(await eveningPublish(on, new Date('2027-07-07T19:00:00Z')), 'not 7 pm in London (20:00)');
  assert.equal(await eveningPublish({ ...on, GITHUB_DEPLOY_TOKEN: '' }, new Date('2026-12-07T19:00:00Z')), 'not set up');
  assert.equal(calls.length, 1);
  mockFetch((url) => (url.startsWith(env.SITE_VERSION_URL) ? new Response(JSON.stringify(version), { status: 200 }) : runsBody([run()])));
  assert.equal((await publishStatus(on))[1].evening, '19:00');
});

test('the scheduled run at another hour (EVENING_HOUR): a night-time refresh of the built pages', async () => {
  const night = { ...env, EVENING_PUBLISH: 'on', EVENING_HOUR: '3' };
  const calls = mockFetch((url) => (url === DISPATCH ? new Response(null, { status: 204 }) : assert.fail(url)));
  assert.equal(await eveningPublish(night, new Date('2026-12-07T19:00:00Z')), 'not 3 am in London (19:00)');
  assert.equal(await eveningPublish(night, new Date('2026-12-08T03:00:00Z')), 'started');
  assert.equal(await eveningPublish(night, new Date('2027-07-08T02:00:00Z')), 'started', 'summer time: 02:00 UTC is 3 am in London');
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main', inputs: { reason: 'evening', if_changed: 'true' } });
  for (const odd of ['24', '-1', 'x', '']) assert.equal(await eveningPublish({ ...night, EVENING_HOUR: odd }, new Date('2026-12-07T18:00:00Z')), 'not 7 pm in London (18:00)');
  mockFetch((url) => (url.startsWith(env.SITE_VERSION_URL) ? new Response(JSON.stringify(version), { status: 200 }) : runsBody([run()])));
  assert.equal((await publishStatus(night))[1].evening, '03:00');
});

test('the worker: SNA Hub may send its sign-in, other sites may not ask, the cron runs the evening publish when it is on', async () => {
  const pre = await worker.fetch(new Request('https://worker.test/publish', { method: 'OPTIONS', headers: { Origin: HUB } }), env);
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  const other = await worker.fetch(new Request('https://worker.test/publish', { method: 'POST', headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(other.status, 403);
  mockFetch((url) => (url.startsWith(env.SITE_VERSION_URL) ? new Response(JSON.stringify(version), { status: 200 }) : runsBody([run()])));
  const status = await worker.fetch(new Request('https://worker.test/publish/status', { headers: { Origin: HUB } }), env);
  assert.equal(status.status, 200);
  assert.equal(status.headers.get('Access-Control-Allow-Origin'), HUB);
  assert.equal((await status.json()).deployed.hash, 'abc123');
  const health = await (await worker.fetch(new Request('https://worker.test/health'), env)).json();
  assert.equal(health.publish, true);
  const calls = mockFetch((url) => (url === DISPATCH ? new Response(null, { status: 204 }) : assert.fail(url)));
  const waits = [];
  await worker.scheduled({ scheduledTime: Date.parse('2026-12-07T19:00:00Z') }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(calls.length, 0, 'switched off: the cron starts nothing');
  await worker.scheduled({ scheduledTime: Date.parse('2026-12-07T19:00:00Z') }, { ...env, EVENING_PUBLISH: 'on' }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(calls.length, 1);
});

test('token claims are read without trusting them (Firestore checks the signature)', () => {
  assert.equal(tokenClaims(token()).user_id, 'uid-1');
  assert.equal(tokenClaims('x'), null);
});
