import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { StorageReport } from '@lamplight/schema';
import { demoStorage, demoUptime } from '../src/demo-history.ts';
import { StorageHistory, warnings } from '../src/storage.ts';
import { Store } from '../src/store.ts';
import { checkAddress, UptimeChecks, validTarget } from '../src/uptime.ts';

const empty: StorageReport = { volumes: [], raid: [], activity: [], wakes: [], minutes: [] };

test('activity joins into stretches, a mirror wakes once, silence is a gap', () => {
  const history = new StorageHistory(new Store(':memory:'));
  const wake = (disk: string) => ({ disk, at: 6000, idle: 900, who: 'kernel (flush)', causes: [{ kind: 'open', who: 'tv', path: '/v/a' }] });
  history.report(
    { ...empty, activity: [6000, 6060, 7200].map((minute) => ({ disk: 'sda', minute, who: 'tv', bytes: 1, requests: 1 })), wakes: [wake('sda'), wake('sdb')], minutes: [6000] },
    6000,
  );
  history.report({ ...empty, minutes: [6060] }, 6060);
  history.report({ ...empty, minutes: [7200] }, 7200);
  const read = history.read(3600, 7260);
  assert.deepEqual(read.disks.find((d) => d.name === 'sda')!.busy.map((b) => [b.from, b.to]), [[6000, 6120], [7200, 7260]]);
  assert.deepEqual(read.wakers, [{ who: 'tv', count: 1 }]);
  assert.deepEqual(read.gaps, [{ from: 6060, to: 7200 }]);
});

test('a full volume and a broken mirror are reported', () => {
  const history = new StorageHistory(new Store(':memory:'));
  history.report({
    ...empty,
    volumes: [{ name: 'v', type: 'ext4', total: 100, used: 98, disks: [{ name: 'sda', rotational: true }, { name: 'sdb', rotational: true }] }],
    raid: [{ name: 'md1', level: 'raid1', members: ['sda', 'sdb'], total: 2, active: 1 }],
  });
  assert.deepEqual(history.attention().map((a) => a.level), ['error', 'error']);
  assert.deepEqual(warnings([]), []);
});

test('one failed check is a hiccup, two are an outage, and old values are thinned', async () => {
  let up = true;
  const checks = new UptimeChecks(new Store(':memory:'), async () => (up ? { up: true, ms: 20 } : { up: false, reason: 'no answer' }));
  const m = checks.add({ name: 'x', kind: 'tcp', target: 'host:80', group: 'services' })!;
  const start = 1_000_000 - (1_000_000 % 3600);
  await checks.round(start);
  up = false;
  await checks.round(start + 30);
  assert.equal(checks.read('24h', start + 40).outages.length, 0);
  await checks.round(start + 60);
  assert.equal(checks.attention().length, 1);
  up = true;
  await checks.round(start + 90);
  assert.deepEqual(checks.read('24h', start + 100).outages.map((o) => [o.from, o.to]), [[start + 30, start + 90]]);
  // Two days later the fine values are gone, the share of good checks is not.
  await checks.round(start + 2 * 86_400);
  assert.equal(Math.round(checks.read('30d', start + 2 * 86_400).monitors[0]!.percent!), 60);
  checks.remove(m.id);
  assert.equal(checks.read('30d').monitors.length, 0);
});

test('targets are checked for their form, and a real address answers', async () => {
  assert.ok(validTarget('http', 'http://a') && validTarget('tcp', 'a:1'));
  assert.ok(!validTarget('http', 'file:///x') && !validTarget('tcp', 'a') && !validTarget('tcp', 'a:99999'));
  const server = createServer((_req, res) => { res.statusCode = 401; res.end(); }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address() as { port: number };
  const base = { id: '', name: '', group: 'services' as const };
  assert.equal((await checkAddress({ ...base, kind: 'http', target: `http://127.0.0.1:${port}` })).up, true);
  assert.equal((await checkAddress({ ...base, kind: 'tcp', target: `127.0.0.1:${port}` })).up, true);
  server.close();
});

test('the demo has something to show', () => {
  assert.ok(demoStorage()(86_400).wakers.length > 1);
  assert.ok(demoUptime().read('30d').outages.length > 0);
});
