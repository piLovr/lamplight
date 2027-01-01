import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('syncthing: folder progress and connected devices', async () => {
  const { data, act, asked } = await poll(import.meta.url, { url: 'http://service', apiKey: 'k' });
  assert.equal(data.active, true);
  const [folders, devices] = data.views.map((v) => v.body);
  assert.ok(folders!.type === 'list' && folders.rows[0]!.progress === 0.75);
  assert.deepEqual(folders.number, { at: Date.parse('2026-12-30T11:02:00Z'), clock: true });
  await act('rescan');
  assert.equal(asked.at(-1)!.path, '/rest/db/scan');
  assert.ok(devices!.type === 'list' && devices.number === '1' && devices.rows.length === 1);
});
