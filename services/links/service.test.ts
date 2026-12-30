import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('links: only web pages become links', async () => {
  const { data } = await poll(import.meta.url, { links: 'Router | router.example\nBad | javascript:alert(1)\nhttps://example.net/x' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.deepEqual(body.rows.map((r) => r.href), ['http://router.example/', 'https://example.net/x']);
});
