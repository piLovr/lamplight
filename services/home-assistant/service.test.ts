import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('home assistant: lights and switches only', async () => {
  const { data, act, asked } = await poll(import.meta.url, { url: 'http://service', token: 'token' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '19.5');
  assert.deepEqual(body.sub, { t: 'svc.test.humidity', name: 'Hall', percent: 48 });
  assert.deepEqual(body.rows.map((r) => r.on), [true, false]);
  assert.deepEqual(body.rows.map((r) => r.title), ['switch.fan', 'Kitchen']);
  await act('light.kitchen');
  assert.deepEqual(asked.at(-1)!.body, { entity_id: 'light.kitchen' });
  await assert.rejects(act('lock.door'));
});

test('home assistant: rooms, scenes and a garage that is only shown', async () => {
  const { context, connector, asked } = await poll(import.meta.url, { url: 'http://service', token: 'token' });
  const home = await connector.home!(context);
  assert.deepEqual(home.scenes, [{ id: 'scene.film', name: 'Film', on: true }]);
  const kitchen = home.rooms[0]!;
  assert.equal(kitchen.value, '20.1 °C');
  assert.deepEqual(kitchen.items.map((i) => [i.id, i.on]), [['sensor.router_cpu', undefined], ['light.kitchen', false], ['lock.door', undefined], ['cover.garage', undefined]]);
  assert.equal(home.rooms[1]!.name, '');
  // The plugs are one card, the largest reading at its top.
  const energy = home.rooms.at(-1)!;
  assert.deepEqual([energy.energy, energy.value], [true, '412 W']);
  assert.deepEqual(energy.items.map((i) => [i.name, i.value, i.level]), [['Server', '103 W', 0.25], ['Today', '6.8 kWh', undefined]]);
  await connector.control!(context, 'scene.film');
  await assert.rejects(connector.control!(context, 'lock.door'));
  assert.equal(asked.some((a) => a.path === '/api/services/scene/turn_on'), true);
});

test('home assistant: what the Home page hides is not in the widget either', async () => {
  const { context, connector } = await poll(import.meta.url, { url: 'http://service', token: 'token' });
  const list = async (hidden: string[]) => {
    const body = (await connector.poll({ ...context, hidden })).views[0]!.body;
    assert.ok(body.type === 'list');
    return body;
  };
  assert.deepEqual((await list(['switch.fan'])).rows.map((r) => r.title), ['Kitchen']);
  // Even if it was asked for by name.
  const named = { ...context, fields: { ...context.fields, entities: 'switch.fan, light.kitchen' }, hidden: ['switch.fan'] };
  const body = (await connector.poll(named)).views[0]!.body;
  assert.deepEqual(body.type === 'list' && body.rows.map((r) => r.title), ['Kitchen']);
  assert.deepEqual((await list(['switch.fan', 'light.kitchen'])).rows, []);
});
