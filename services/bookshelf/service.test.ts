import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('bookshelf: queue and what is missing', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'k' });
  const [queue, missing] = data.views.map((v) => v.body);
  assert.ok(queue!.type === 'list' && queue.rows[0]!.progress === 0.75);
  assert.ok(missing!.type === 'list' && missing.number === '3');
});
