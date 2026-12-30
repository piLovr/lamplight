import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('home assistant: lights and switches only', async () => {
  const { data, act, asked } = await poll(import.meta.url, { url: 'http://service', token: 'token' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '1');
  assert.deepEqual(body.rows.map((r) => r.title), ['switch.fan', 'Kitchen']);
  await act('light.kitchen');
  assert.deepEqual(asked.at(-1)!.body, { entity_id: 'light.kitchen' });
  await assert.rejects(act('lock.door'));
});
