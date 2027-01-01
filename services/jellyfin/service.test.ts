import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('jellyfin: only what is playing counts', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === 1 && body.rows.length === 3);
  assert.deepEqual(body.sub, { t: 'svc.test.outConverting', speed: '8.0', count: 1 });
  assert.equal((body.rows[0]!.detail as unknown as { height: string }).height, '1080');
  assert.deepEqual([body.rows[0]!.value, body.rows[0]!.progress], ['10:00 / 20:00', 0.5]);
});

test('jellyfin: history, people and covers', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  const [, history, people, recent] = data.views.map((v) => v.body);
  assert.ok(history!.type === 'list' && history.rows.length === 2 && history.filters!.join() === 'Alex,Sam');
  assert.deepEqual(history.sub, { t: 'svc.test.total', hours: 2, minutes: 0 });
  assert.ok(people!.type === 'list' && people.rows.length === 2);
  assert.ok(recent!.type === 'covers' && recent.items[0]!.image === 'c3' && recent.items[0]!.href === 'http://service/web/#/details?id=c3');
});
