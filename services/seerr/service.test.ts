import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('seerr: open requests can be answered', async () => {
  const { data, act, asked } = await poll(import.meta.url, { url: 'http://service', apiKey: 'key' });
  assert.equal(data.waiting, 1);
  assert.equal(data.alerts![0]!.title, 'The Last Ferry');
  const details = data.alerts![0]!.details!;
  assert.equal(details.image, 'ferry.jpg');
  assert.deepEqual(details.facts.slice(1).map((f) => f.value), ['Radarr, /media/films', '5.8 TB']);
  assert.deepEqual(details.actions!.map((a) => a.id), ['approve.7', 'decline.7', 'open']);
  await act('approve.7');
  assert.deepEqual([asked.at(-1)!.method, asked.at(-1)!.path], ['POST', '/api/v1/request/7/approve']);
  await assert.rejects(act('approve.7/../../settings'));
});
