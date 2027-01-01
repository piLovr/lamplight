import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('radarr: queue, upcoming and stuck downloads', async () => {
  const { data, asked, act } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  assert.equal(data.active, true);
  assert.equal(data.alerts![0]!.id, 'stuck');
  const views = data.views.map((v) => v.body);
  const [soon, library, queue] = [views[0], views[1], views.at(-1)];
  assert.ok(queue?.type === 'list' && queue.rows[0]!.progress === 0.75);
  assert.ok(soon!.type === 'list' && soon.rows.length === 1 && soon.number === 1 && soon.rows[0]!.title === 'The Harbour');
  assert.ok(library!.type === 'list' && library.number === 1 && library.action!.confirm);
  await act('search');
  assert.equal(asked.at(-1)!.body.name, 'MissingMoviesSearch');
  assert.ok(asked.every((r) => r.headers['X-Api-Key'] === 'key'));
});
