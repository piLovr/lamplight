import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('ntfy: the messages of the last day, newest first', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', topic: 'alerts' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.rows[0]!.title, 'Backup');
  assert.equal(body.number, '1');
});
