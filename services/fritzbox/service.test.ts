import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('fritzbox: rates from the UPnP answer', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'spark' && body.number === '40.0' && body.points[0] === 1);
  assert.equal(data.alerts!.length, 0);
});
