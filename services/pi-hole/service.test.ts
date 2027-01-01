import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('pi-hole: signs in once, shows the share, pauses for five minutes', async () => {
  const { data, asked, act } = await poll(import.meta.url, { url: 'http://service', password: 'p' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '25.0' && body.unit === '%' && body.action!.id === 'pause');
  await act('pause');
  assert.deepEqual(asked.at(-1)!.body, { blocking: false, timer: 300 });
  assert.equal(asked.filter((a) => a.path === '/api/auth').length, 1);
});
