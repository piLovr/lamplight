import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('nginx proxy manager: certificates about to end are reported', async () => {
  const { data, asked, act } = await poll(import.meta.url, { url: 'http://service', email: 'a@example.net', password: 'pw' });
  assert.equal(data.alerts![0]!.level, 'warning');
  assert.equal(data.views.length, 2);
  assert.deepEqual(data.sites, [{ name: 'media.example.net', port: 80 }]);
  await act(data.alerts![0]!.actions![0]!.id);
  assert.equal(asked.at(-1)!.path, '/api/nginx/certificates/1/renew');
  assert.equal(asked.at(-1)!.headers.Authorization, 'Bearer abc');
});
