import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('jellyfin: only what is playing counts', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '1');
  assert.deepEqual([body.rows[0]!.value, body.rows[0]!.progress], ['10:00 / 20:00', 0.5]);
});

test('jellyfin: history, people and covers', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  const [, history, people, recent] = data.views.map((v) => v.body);
  assert.ok(history!.type === 'list' && history.rows.length === 2 && history.filters!.join() === 'Alex,Sam');
  assert.ok(people!.type === 'list' && people.rows.length === 2);
  assert.ok(recent!.type === 'covers' && recent.items[0]!.image === 'c3');
});
