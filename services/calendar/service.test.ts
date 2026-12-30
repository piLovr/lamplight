import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('calendar: repeats and single events near today', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service/cal.ics' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'calendar');
  assert.deepEqual(body.events.map((e) => e.at), ['2026-12-29', '2026-12-31T18:00Z', '2027-01-05']);
  assert.equal(body.events[0]!.title, 'Bins, paper');
});
