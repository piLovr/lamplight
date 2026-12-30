import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app.ts';
import { Store } from '../src/store.ts';

test('only a JPEG becomes the wallpaper, and only for someone logged in', async () => {
  const app = await buildApp({ store: new Store(':memory:'), services: fileURLToPath(new URL('../../../services', import.meta.url)) });
  const setup = await app.inject({ method: 'POST', url: '/api/setup', payload: { password: 'a long test password' } });
  const cookies = Object.fromEntries(setup.cookies.map((c) => [c.name, c.value]));
  const put = (data: Buffer) => app.inject({ method: 'PUT', url: '/api/wallpaper', cookies, payload: { data: data.toString('base64') } });
  assert.equal((await put(Buffer.from('<svg/>'))).statusCode, 400);
  assert.equal((await put(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/wallpaper', cookies })).headers['content-type'], 'image/jpeg');
  assert.equal((await app.inject({ url: '/api/wallpaper' })).statusCode, 401);
  await app.close();
});
