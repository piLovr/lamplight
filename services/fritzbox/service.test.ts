import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';
import { answer, newestFirst } from './service.ts';

test('fritzbox: both directions from the UPnP answer', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'lines');
  assert.deepEqual(body.figures.map((f) => f.value), ['40', '1.0']);
  assert.deepEqual(body.lines, [[40], [1]]);
  assert.equal(data.alerts!.length, 0);
});

const user = { url: 'http://service:49000', user: 'dash', password: '1example!' };

test('fritzbox: bars per device for a signed-in user, in both directions', async () => {
  const { data, asked } = await poll(import.meta.url, user);
  const body = data.views[1]!.body;
  assert.ok(body.type === 'options');
  const [down, up] = body.options.map((o) => o.body);
  assert.ok(down?.type === 'stacked' && up?.type === 'stacked');
  assert.deepEqual(down.series.map((s) => [s.name, s.now]), [['laptop', '2.0'], ['television', '0.0'], [{ t: 'svc.test.rest' }, '0.0'], ['printer', '0.0']]);
  assert.deepEqual(down.series.map((s) => !!s.rest), [false, false, true, false]);
  assert.deepEqual(down.points, [[2, 1], [2, 0]]);
  assert.deepEqual(up.points, [[1, 0], [1, 0]]);
  assert.ok(asked.filter((a) => a.path.startsWith('/api/')).every((a) => a.port === '' && a.headers.Authorization === 'AVM-SID 1234567890abcdef'));
});

test('fritzbox: what each device moved, over the periods the box keeps', async () => {
  const { data, asked, connector, context } = await poll(import.meta.url, user);
  const body = data.views[2]!.body;
  assert.ok(body.type === 'options' && body.options.length === 2);
  const [hour, day] = body.options.map((o) => o.body);
  assert.ok(hour?.type === 'list' && day?.type === 'list');
  // 1 MB/s for an hour and 0.5 MB/s for an hour.
  assert.deepEqual([hour.number, hour.unit], ['5.4', 'GB']);
  assert.deepEqual(hour.rows.map((r) => [r.title, r.value]), [['laptop', '3.6 GB'], ['television', '1.8 GB']]);
  assert.deepEqual(day.rows.map((r) => r.title), ['television', 'laptop']);
  assert.equal(hour.rows[0]!.dot, day.rows[1]!.dot);
  // The long lists are not asked for again at once.
  const before = asked.length;
  await connector.poll(context);
  assert.ok(!asked.slice(before).some((a) => /online\/[13]|subsets/.test(a.path)));
});

test('fritzbox: two answers tell which end is the newest', () => {
  assert.equal(newestFirst([1, 5, 2, 7], [5, 2, 7, 3], 1), false);
  assert.equal(newestFirst([7, 2, 5, 1], [3, 7, 2, 5], 1), true);
  assert.equal(newestFirst([0, 0, 0], [0, 0, 0], 1), undefined);
  assert.equal(newestFirst([1, 2, 3], [1, 2, 3], 0), undefined);
});

test("fritzbox: the answer to AVM's own example challenge", async () => {
  assert.equal(await answer('2$10000$5A1711$2000$5A1722', '1example!'), '5A1722$1798a1672bca7c6463d6b245f82b53703b0f50813401b03e4045a5861e689adb');
});

test('fritzbox: without a user, nothing signs in', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service' });
  assert.equal(data.views.length, 2);
  assert.ok(asked.every((a) => a.path.startsWith('/igdupnp/') && a.port === '49000'));
});
