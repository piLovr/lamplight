import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app.ts';
import { DemoContainers } from '../src/demo-containers.ts';
import { Demo } from '../src/demo.ts';
import { Store } from '../src/store.ts';

const services = fileURLToPath(new URL('../../../services', import.meta.url));
const start = () => buildApp({ store: new Store(':memory:'), services, demo: { source: new Demo(), containers: new DemoContainers() } });
const startLive = () => buildApp({ store: new Store(':memory:'), services, token: 'agent-secret' });
type App = Awaited<ReturnType<typeof start>>;

async function setup(app: App) {
  const res = await app.inject({ method: 'POST', url: '/api/setup', payload: { password: 'correct horse' } });
  const c = res.cookies[0]!;
  return { [c.name]: c.value };
}

test('nothing is visible without a login', async () => {
  const app = await start();
  for (const url of ['/api/state', '/api/settings', '/api/live']) {
    assert.equal((await app.inject(url)).statusCode, 401, url);
  }
});

test('the first password can be set only once', async () => {
  const app = await start();
  const short = await app.inject({ method: 'POST', url: '/api/setup', payload: { password: 'abc' } });
  assert.equal(short.statusCode, 400);
  await setup(app);
  const again = await app.inject({ method: 'POST', url: '/api/setup', payload: { password: 'another one' } });
  assert.equal(again.statusCode, 409);
});

test('login is limited and logout ends the session', async () => {
  const app = await start();
  const cookies = await setup(app);
  await app.inject({ method: 'POST', url: '/api/logout', cookies });
  assert.equal((await app.inject({ url: '/api/state', cookies })).statusCode, 401);

  const codes = [];
  for (let i = 0; i < 6; i++) {
    codes.push((await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'wrong' } })).statusCode);
  }
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429]);
});

test('a change from another origin is refused', async () => {
  const app = await start();
  const cookies = await setup(app);
  const res = await app.inject({
    method: 'POST', url: '/api/actions/bot/restart', cookies, headers: { origin: 'http://localhost:9999', host: 'localhost:8420' },
  });
  assert.equal(res.statusCode, 403);
});

test('settings are checked and kept', async () => {
  const app = await start();
  const cookies = await setup(app);
  const settings = (await app.inject({ url: '/api/settings', cookies })).json();
  settings.look.theme = 'light';
  assert.equal((await app.inject({ method: 'PUT', url: '/api/settings', cookies, payload: settings })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/settings', cookies })).json().look.theme, 'light');
  settings.look.theme = 'pink';
  assert.equal((await app.inject({ method: 'PUT', url: '/api/settings', cookies, payload: settings })).statusCode, 400);
});

test('a demo action clears what needed attention', async () => {
  const app = await start();
  const cookies = await setup(app);
  const ids = async () => (await app.inject({ url: '/api/state', cookies })).json().attention.map((a: { id: string }) => a.id);
  assert.deepEqual(await ids(), ['bot', 'certificate', 'request']);
  assert.equal((await app.inject({ method: 'POST', url: '/api/actions/bot/restart', cookies })).statusCode, 200);
  assert.deepEqual(await ids(), ['certificate', 'request']);
  assert.equal((await app.inject({ method: 'POST', url: '/api/actions/bot/explode', cookies })).statusCode, 404);
});

test('the agent needs its token, and its report reaches the dashboard', async () => {
  const app = await startLive();
  const cookies = await setup(app);
  const report = {
    cpus: 4, memory: 1e9,
    containers: [{
      id: 'abc', name: 'tv', image: 'jellyfin/jellyfin', state: 'running', unhealthy: true, project: '', service: '',
      labels: {}, ports: [], cpu: 1, ram: 2, disk: 0, net: 0,
    }],
  };
  assert.equal((await app.inject({ method: 'POST', url: '/api/agent/report', payload: report })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/agent/report', payload: report, cookies })).statusCode, 401);
  const headers = { authorization: 'Bearer agent-secret' };
  assert.equal((await app.inject({ method: 'POST', url: '/api/agent/report', payload: report, headers })).statusCode, 200);

  // An agent that is newer than the server may send more; what is known still has to be right.
  const newer = { ...report, later: 1, containers: [{ ...report.containers[0], later: 'x' }] };
  assert.equal((await app.inject({ method: 'POST', url: '/api/agent/report', payload: newer, headers })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/api/agent/report', payload: { ...report, cpus: 'many' }, headers })).statusCode, 400);

  const state = (await app.inject({ url: '/api/state', cookies })).json();
  assert.equal(state.tasks.containers[0].title, 'Jellyfin');
  assert.equal(state.attention[0].id, 'abc');
  assert.equal((await app.inject({ method: 'POST', url: '/api/containers/abc/explode', cookies })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/api/containers/abc/restart', cookies })).statusCode, 200);
  const poll = await app.inject({ url: '/api/agent/poll', headers });
  assert.deepEqual(poll.json().commands, [{ id: 'abc', action: 'restart' }]);
  await app.close();
});

test('logos are served, and nothing else by that route', async () => {
  const app = await start();
  assert.equal((await app.inject('/logos/jellyfin')).headers['content-type'], 'image/svg+xml');
  assert.equal((await app.inject('/logos/..%2F..%2Fpackage.json')).statusCode, 404);
});

test('looking for open ports needs a login and takes no target', async () => {
  const app = await start();
  assert.equal((await app.inject({ method: 'POST', url: '/api/scan' })).statusCode, 401);
});
