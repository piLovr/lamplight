import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('feed: titles, ages and web links', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service/feed' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.deepEqual([body.rows[0]!.title, body.rows[0]!.href], ['One & two', 'https://example.net/1']);
});
