import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { Demo } from '../src/demo.ts';
import { Store } from '../src/store.ts';

const start = () => buildApp({ store: new Store(':memory:'), source: new Demo() });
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
