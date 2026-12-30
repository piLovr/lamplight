import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app.ts';
import { Store } from '../src/store.ts';

test('the host and a paired machine can be renamed', async () => {
  const app = await buildApp({ store: new Store(':memory:'), services: fileURLToPath(new URL('../../../services', import.meta.url)) });
  const setup = await app.inject({ method: 'POST', url: '/api/setup', payload: { password: 'a long test password' } });
  const cookies = Object.fromEntries(setup.cookies.map((c) => [c.name, c.value]));
  const state = async () => (await app.inject({ url: '/api/state', cookies })).json();
  const rename = (id: string, name: string) => app.inject({ method: 'PUT', url: `/api/machines/${id}`, cookies, payload: { name } });
  const { code } = (await app.inject({ method: 'POST', url: '/api/machines/code', cookies })).json();
  await app.inject({ method: 'POST', url: '/api/agent/pair', payload: { code, name: 'box', kind: 'pc' } });
  const id = (await state()).machines[0].id;
  assert.equal((await rename(id, 'Desk')).statusCode, 200);
  assert.equal((await rename('host', 'Cellar')).statusCode, 200);
  assert.equal((await rename('nobody', 'x')).statusCode, 404);
  const after = await state();
  assert.deepEqual([after.machines[0].name, after.hostName], ['Desk', 'Cellar']);
  await app.close();
});
