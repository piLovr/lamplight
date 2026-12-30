import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('web page: says whether it answers', async () => {
  const up = await poll(import.meta.url, { url: 'http://service/x' });
  const down = await poll(import.meta.url, { url: 'http://service/missing' });
  assert.ok(up.data.views[0]!.body.type === 'list' && up.data.views[0]!.body.unit === 'ms');
  assert.ok(down.data.views[0]!.body.type === 'list' && down.data.views[0]!.body.number === '–');
});
