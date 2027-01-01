import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('watchtower: what the last run did', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', token: 'k' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.number, '2');
  assert.equal(body.rows[0]!.value, '12');
});
