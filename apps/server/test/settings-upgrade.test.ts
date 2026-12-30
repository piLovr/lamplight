import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LOOK } from '@lamplight/schema';
import { buildApp } from '../src/app.ts';
import { Store } from '../src/store.ts';

test('a look saved by an older version gains the new choices and can be saved again', async () => {
  const store = new Store(':memory:');
  const { badges: _, ...older } = DEFAULT_LOOK;
  store.set('settings', { look: older, layouts: {}, sizes: {}, hidden: [] });
  const app = await buildApp({ store, services: fileURLToPath(new URL('../../../services', import.meta.url)) });
  const setup = await app.inject({ method: 'POST', url: '/api/setup', payload: { password: 'a long test password' } });
  const cookies = Object.fromEntries(setup.cookies.map((c) => [c.name, c.value]));
  const settings = (await app.inject({ url: '/api/settings', cookies })).json();
  assert.equal(settings.look.badges, true);
  assert.equal((await app.inject({ method: 'PUT', url: '/api/settings', cookies, payload: settings })).statusCode, 200);
  await app.close();
});
