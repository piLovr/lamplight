import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';
import { answer } from './service.ts';

test('fritzbox: rates from the UPnP answer', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'spark' && body.number === '40.0' && body.points[0] === 1);
  assert.equal(data.alerts!.length, 0);
});

test('fritzbox: usage per device for a signed-in user, busiest first', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service:49000', user: 'dash', password: '1example!' });
  const body = data.views[2]!.body;
  assert.ok(body.type === 'list');
  assert.deepEqual(body.rows.map((r) => r.title), ['laptop', 'television']);
  assert.deepEqual(body.rows[0]!.value, { t: 'svc.test.both', down: '2.00', up: '1.00' });
  assert.ok(asked.filter((a) => a.path.startsWith('/api/')).every((a) => a.port === '' && a.headers.Authorization === 'AVM-SID 1234567890abcdef'));
});

test("fritzbox: the answer to AVM's own example challenge", async () => {
  assert.equal(await answer('2$10000$5A1711$2000$5A1722', '1example!'), '5A1722$1798a1672bca7c6463d6b245f82b53703b0f50813401b03e4045a5861e689adb');
});

test('fritzbox: without a user, nothing signs in', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service' });
  assert.equal(data.views.length, 2);
  assert.ok(asked.every((a) => a.path.startsWith('/igdupnp/') && a.port === '49000'));
});
