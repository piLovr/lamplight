import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('number: follows the path', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service/stats', path: 'requests.today' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '412');
});
