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

test('home assistant: rooms, scenes and a garage that is only shown', async () => {
  const { context, connector, asked } = await poll(import.meta.url, { url: 'http://service', token: 'token' });
  const home = await connector.home!(context);
  assert.deepEqual(home.scenes, [{ id: 'scene.film', name: 'Film' }]);
  const kitchen = home.rooms[0]!;
  assert.equal(kitchen.value, '20.1 °C');
  assert.deepEqual(kitchen.items.map((i) => [i.id, i.on]), [['light.kitchen', false], ['lock.door', undefined], ['cover.garage', undefined]]);
  assert.equal(home.rooms[1]!.name, '');
  await connector.control!(context, 'scene.film');
  await assert.rejects(connector.control!(context, 'lock.door'));
  assert.equal(asked.some((a) => a.path === '/api/services/scene/turn_on'), true);
});
