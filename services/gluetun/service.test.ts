import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('gluetun: up, with the address the world sees', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.rows[0]!.value, '198.51.100.7');
  assert.equal(data.alerts!.length, 0);
});
