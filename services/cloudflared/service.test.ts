import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('cloudflared: up while it has a connection', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service' });
  assert.equal(data.alerts!.length, 0);
});
