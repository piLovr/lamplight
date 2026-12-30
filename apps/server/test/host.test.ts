import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostWidget, uptimeWidget } from '../src/host.ts';

const drives = { from: 0, to: 7200, volumes: [], disks: [{ name: 'sda', busy: [], wakes: [{ at: 0, idle: 700, who: 'backup', causes: [] }] }], wakers: [{ who: 'backup', count: 1 }], gaps: [] };
const tasks = { cpus: 4, memory: 16e9, containers: [], programs: [{ name: 'shared', count: 1, cpu: 3, ram: 2e9 }], library: [] };

test('the host widget shows bays and drive views only where there are volumes', () => {
  const volume = { name: 'volume1', type: 'btrfs', total: 4e12, used: 1e12, disks: [{ name: 'sda', rotational: true }] };
  const full = hostWidget('Cellar', tasks, [volume], drives);
  assert.deepEqual(full.views.map((v) => v.id), ['system', 'top', 'drives', 'space']);
  assert.ok(full.views[0]!.body.type === 'system' && full.views[0]!.body.bays[0]!.fill === 0.25);
  assert.deepEqual(hostWidget(undefined, tasks, [], drives).views.map((v) => v.id), ['system', 'top']);
});

test('no monitors, no uptime widget', () => {
  assert.equal(uptimeWidget({ from: 0, to: 1, monitors: [], outages: [] }), undefined);
});
