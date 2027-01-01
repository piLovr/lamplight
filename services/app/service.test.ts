import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('own app: views, alerts, and actions only with a token', async () => {
  const open = await poll(import.meta.url, { url: 'http://service' });
  const body = open.data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '3' && body.rows.length === 1);
  assert.equal(open.data.alerts![0]!.level, 'warning');
  await assert.rejects(open.act('clear-cache'));
  const withToken = await poll(import.meta.url, { url: 'http://service', token: 't' });
  await withToken.act('clear-cache');
  assert.equal(withToken.asked.at(-1)!.method, 'POST');
});

test('own app: its logo is a path on the app, nothing elsewhere', async () => {
  const { data, context, connector, asked } = await poll(import.meta.url, { url: 'http://service', token: 't' });
  assert.equal(data.icon, '/icon.svg');
  await connector.image!(context, data.icon!);
  assert.equal(asked.at(-1)!.path, '/icon.svg');
});

test('own app: bars instead of a list, with the actions beside them', async () => {
  const { context, connector } = await poll(import.meta.url, { url: 'http://service', token: 't' });
  const answer = {
    lamplight: 1, name: 'Chat bot', actions: [{ id: 'restart', name: 'Restart' }, { id: 'clear', name: 'Clear' }],
    views: [{ name: '10 min', number: { value: 42, label: 'commands' }, bars: { values: [3, 0, -1, 'x', 5], from: '10 min ago' } }],
  };
  const { views } = await connector.poll({ ...context, json: async () => answer as any });
  const body = views[0]!.body;
  assert.ok(body.type === 'spark' && body.number === '42' && body.from === '10 min ago' && body.action?.id === 'restart');
  assert.deepEqual(body.points, [3, 0, 0, 0, 5]);
  assert.equal(views[1]!.id, 'actions');
});
