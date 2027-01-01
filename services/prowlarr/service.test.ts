import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('prowlarr: failing indexers come first', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', apiKey: 'k' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.number, '1');
  assert.equal(body.rows[0]!.title, 'Beta');
});
