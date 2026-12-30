import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('seerr: open requests can be answered', async () => {
  const { data, act, asked } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  assert.equal(data.waiting, 1);
  assert.equal(data.alerts![0]!.title, 'The Last Ferry');
  await act('approve.7');
  assert.deepEqual([asked.at(-1)!.method, asked.at(-1)!.path], ['POST', '/api/v1/request/7/approve']);
  await assert.rejects(act('approve.7/../../settings'));
});
