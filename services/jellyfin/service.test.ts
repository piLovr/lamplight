import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('jellyfin: only what is playing counts', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '1');
  assert.deepEqual([body.rows[0]!.value, body.rows[0]!.progress], ['10:00 / 20:00', 0.5]);
});
