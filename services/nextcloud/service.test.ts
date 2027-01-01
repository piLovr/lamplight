import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('nextcloud: users, files and space', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', user: 'a', password: 'b' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.number, 186);
  assert.deepEqual(body.rows[1]!.value, { t: 'svc.test.upToDate' });
  assert.equal(body.rows[3]!.value, '250 GB');
});
