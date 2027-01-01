import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('couchdb: sizes of the own databases only', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', user: 'a', password: 'b' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.rows.length, 3);
  assert.deepEqual(body.number, { at: Date.parse('2026-12-30T11:56:00Z'), clock: true });
  assert.equal(body.rows[0]!.value, 40);
  assert.ok(asked.every((a) => !a.path.startsWith('/_users')));
});
