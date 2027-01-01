import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context } from '../../apps/server/src/connections.ts';
import { poll } from '../../apps/server/test/harness.ts';

test('palworld: who is on the server', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', password: 'pw' });
  assert.equal(data.active, true);
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === 1 && body.rows[0]!.value === '1 / 32' && body.rows[0]!.container === 'http://service');
  assert.equal(asked[0]!.headers.Authorization, 'Basic YWRtaW46cHc=');
});

test('palworld: visits add up, and a break ends a session', async () => {
  const { connector } = await poll(import.meta.url, { url: 'http://service', password: 'pw' });
  const kept = {};
  const start = Date.parse('2026-12-30T12:00:00Z');
  let here = true;
  const answer = async (url: string) => Response.json(url.endsWith('players') ? { players: here ? [{ name: 'Alex', level: 3 }] : [] } : { currentplayernum: here ? 1 : 0, maxplayernum: 32 });
  let data;
  for (let minute = 0; minute <= 30; minute++) {
    here = minute <= 10 || minute >= 25;
    data = await connector.poll(context('test', { url: 'http://service', password: 'pw' }, {}, answer, start + minute * 60_000, undefined, undefined, { kept }));
  }
  const body = data!.views[1]!.body;
  assert.ok(body.type === 'options');
  const [session, day] = body.options.map((o) => o.body);
  assert.ok(session!.type === 'list' && day!.type === 'list');
  assert.deepEqual([session.rows[0]!.value, day.rows[0]!.value], [{ t: 'svc.test.minutes', count: 5 }, { t: 'svc.test.minutes', count: 15 }]);
});

test('palworld: two servers share a widget, also while one is silent', async () => {
  const { connector, data, context: { t } } = await poll(import.meta.url, { url: 'http://service', password: 'pw' });
  const both = connector.together!([{ name: 'Meadow', url: 'http://a', data }, { name: 'Quarry', url: 'http://b' }], t);
  const body = both.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === 1);
  assert.deepEqual(body.rows.map((r) => [r.title, r.container]), [['Meadow', 'http://service'], ['Quarry', 'http://b']]);
});
