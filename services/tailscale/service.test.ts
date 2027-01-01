import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('tailscale: who is online, and a key that ends', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'k' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.number, 1);
  assert.deepEqual(data.views.map(({ body: b }) => b.type === 'list' && b.rows.length), [1, 2]);
  assert.deepEqual(body.sub, { t: 'svc.test.ofOld', total: 2, count: 1 });
  assert.equal(data.alerts![0]!.id, 'expiry');
});
