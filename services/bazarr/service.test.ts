import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('bazarr: counts what is missing', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', apiKey: 'k' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.number, '6');
  assert.equal(asked[0]!.headers['X-API-KEY'], 'k');
});
