import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceWidgets } from '../src/devices.ts';

test('every machine offers its widgets, also while it is off', () => {
  const off = deviceWidgets({ id: 'machine.1', name: 'Box', containers: true });
  assert.deepEqual(off.map((w) => w.id), ['machine.1.load', 'machine.1.disks', 'machine.1.top', 'machine.1.containers']);
  assert.ok(off.every((w) => w.optional && w.views[0]!.body.type === 'list'));
  const on = deviceWidgets({ id: 'host', name: 'Cellar', load: { cpu: 10, ram: 1e9, memory: 4e9, net: 0 }, disks: [{ name: '/', used: 1, total: 2 }] });
  assert.deepEqual(on.map((w) => w.views[0]!.body.type), ['system', 'list', 'list']);
});
