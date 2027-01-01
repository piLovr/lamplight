import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('paperless: inbox and newest documents', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', token: 'k' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.number, 2);
  assert.equal(body.rows[0]!.value, 5);
  assert.ok(asked.some((a) => a.path.endsWith('added__date__gte=2026-12-23')));
  assert.equal(asked[0]!.headers.Authorization, 'Token k');
});
