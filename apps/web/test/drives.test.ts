import assert from 'node:assert/strict';
import { test } from 'node:test';
import { driveEvents, driveNames, habit } from '../src/drives.ts';

const wake = (at: number, path = '/mnt/a/inbox') => ({ at, idle: 3600, who: 'uploader', causes: [{ kind: 'open', who: 'uploader', path }] });

test('what mirrored drives do together is one event, with its wake-up', () => {
  const disks = ['sda', 'sdb'].map((name) => ({ name, busy: [{ from: 1000, to: 1600, who: 'uploader' }, { from: 9000, to: 9060, who: 'films' }], wakes: [wake(990)] }));
  const events = driveEvents(disks);
  assert.equal(events.length, 2);
  assert.deepEqual([events[0]!.disks, events[0]!.woke, events[0]!.from, events[0]!.to, events[0]!.path], [['sda', 'sdb'], true, 990, 1600, '/mnt/a/inbox']);
  assert.equal(events[1]!.woke, false);
});

test('two stretches of one drive stay two events', () => {
  const events = driveEvents([{ name: 'sda', busy: [{ from: 0, to: 60, who: 'a' }, { from: 7200, to: 7260, who: 'a' }], wakes: [] }]);
  assert.equal(events.length, 2);
});

test('a habit is the folder opened again and again', () => {
  const events = driveEvents([{ name: 'sda', busy: [], wakes: [wake(0), wake(7200), wake(14400), wake(20000, '/mnt/a/other')] }]);
  assert.deepEqual(habit(events, 'uploader'), { path: '/mnt/a/inbox', every: 7200 });
  assert.equal(habit(events, 'films'), undefined);
});

test('drives are counted by kind', () => {
  const names = driveNames([{ name: 'v', type: 'btrfs', total: 1, used: 0, disks: [{ name: 'sda', rotational: true }, { name: 'nvme0n1', rotational: false }, { name: 'sdb', rotational: true }] }], [{ name: 'sdz', busy: [], wakes: [] }]);
  assert.deepEqual([...names.values()], ['HDD 1', 'SSD 1', 'HDD 2', 'sdz']);
});
