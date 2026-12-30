import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('sonarr: queue, upcoming and stuck downloads', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  assert.equal(data.active, true);
  assert.equal(data.alerts![0]!.id, 'stuck');
  const [queue, soon] = data.views.map((v) => v.body);
  assert.ok(queue!.type === 'list' && queue.rows[0]!.progress === 0.75);
  assert.ok(soon!.type === 'list' && soon.rows.length === 1 && soon.rows[0]!.value!.toString().startsWith('2027-01-0'));
  assert.ok(asked.every((r) => r.headers['X-Api-Key'] === 'key'));
});
