import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentReport } from '@lamplight/schema';
import { limitsWidget, Machines, reachable } from '../src/machines.ts';
import { Store } from '../src/store.ts';

const report: AgentReport = {
  cpus: 4, memory: 100, containers: [],
  system: { cpus: 4, cpu: 60, memory: 100, used: 50, net: 0, uptime: 1, disks: [{ path: '/', total: 10, used: 5 }] },
  limits: [{ tool: 'Codex', window: 10_080, percent: 95, resets: 0, at: 1000 }],
};

test('a code pairs once and only in time; the token is not kept', () => {
  const store = new Store(':memory:');
  const machines = new Machines(store, []);
  const code = machines.code(0);
  assert.equal(machines.pair('nope', 'x', 'pc', 0), undefined);
  assert.equal(machines.pair(code, 'late', 'pc', 11 * 60_000), undefined);
  const token = machines.pair(code.toLowerCase(), 'desk', 'pc', 1000)!;
  assert.ok(machines.find(token));
  assert.equal(machines.pair(code, 'again', 'pc', 1000), undefined);
  assert.ok(!JSON.stringify(store.get('machines')).includes(token));
  machines.remove(machines.find(token)!);
  assert.equal(machines.find(token), undefined);
});

test('guessing ends the open codes', () => {
  const machines = new Machines(new Store(':memory:'), []);
  const code = machines.code(0);
  for (let i = 0; i < 20; i++) machines.pair('wrong', 'x', 'pc', 0);
  assert.equal(machines.pair(code, 'x', 'pc', 0), undefined);
});

test('a silent server is an alert, a silent PC is not, and limits carry their age', () => {
  const machines = new Machines(new Store(':memory:'), []);
  for (const kind of ['server', 'pc'] as const) machines.report(machines.find(machines.pair(machines.code(0), kind, kind, 0)!)!, report, 1000);
  assert.equal(machines.attention(2000).length, 0);
  assert.deepEqual(machines.attention(400_000).map((a) => a.id.startsWith('machine.')), [true]);
  assert.equal(machines.widgets(2000).length, 3);
  const widget = limitsWidget(machines.limits(), 8_000_000);
  assert.equal(widget.level, 'warning');
  assert.match(JSON.stringify(widget), /limit\.old/);
});

test('only an address that leads to the machine is kept', () => {
  assert.equal(reachable('::ffff:100.64.0.7'), '100.64.0.7');
  assert.equal(reachable('172.18.0.1'), undefined);
  assert.equal(reachable('127.0.0.1'), undefined);
  assert.equal(reachable('fd7a::1'), '[fd7a::1]');
});
