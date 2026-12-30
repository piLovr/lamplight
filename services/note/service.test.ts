import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('note: shows what was typed', async () => {
  const { data } = await poll(import.meta.url, { text: 'Swap a drive' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.note === 'Swap a drive');
});
