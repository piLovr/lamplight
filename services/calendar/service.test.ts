import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('calendar: repeats and single events near today, with its own name and color', async () => {
  const { data, connector } = await poll(import.meta.url, { url: 'http://service/cal.ics' });
  assert.equal(connector.feeds, true);
  assert.deepEqual(data.events!.map((e) => e.at), ['2026-12-29', '2026-12-31T18:00Z', '2027-01-05']);
  assert.deepEqual([data.name, data.events![0]!.title, data.events![0]!.color], ['Town, north', 'Bins, paper', '#34aadc']);
});
