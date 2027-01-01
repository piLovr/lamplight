import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('sabnzbd: speed, queue and pause', async () => {
  const { data, act, asked } = await poll(import.meta.url, { url: 'http://service', apiKey: 'a b' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '40.2' && body.rows[0]!.progress === 0.4 && body.action!.id === 'pause');
  assert.deepEqual(body.sub, { t: 'svc.test.leftLimit', count: 1, limit: 60 });
  assert.equal(body.rows[0]!.value, '40%');
  const done = data.views[1]!.body;
  assert.ok(done.type === 'list' && done.number === '6.2');
  await act('pause');
  assert.match(asked.at(-1)!.path, /mode=pause&output=json&apikey=a%20b/);
  await assert.rejects(act('shutdown'));
});
