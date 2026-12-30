import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('nginx proxy manager: certificates about to end are reported', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', email: 'a@example.net', password: 'pw' });
  assert.equal(data.alerts![0]!.level, 'warning');
  assert.equal(data.views.length, 2);
  assert.equal(asked.at(-1)!.headers.Authorization, 'Bearer abc');
});
