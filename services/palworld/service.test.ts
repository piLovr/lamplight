import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('palworld: who is on the server', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', password: 'pw' });
  assert.equal(data.active, true);
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '1' && body.rows[0]!.title === 'Alex');
  assert.equal(asked[0]!.headers.Authorization, 'Basic YWRtaW46cHc=');
});
