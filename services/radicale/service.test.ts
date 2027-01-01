import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('radicale: events, contacts and only reading requests', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service', user: 'sam', password: 'secret' });
  const agenda = data.views[0]!.body;
  const collections = data.views[3]!.body;
  assert.ok(agenda.type === 'calendar' && agenda.events[0]!.title === 'Party');
  assert.ok(collections.type === 'list' && collections.rows[0]!.value === 2);
  assert.deepEqual(collections.number, { at: Date.parse('2026-12-30T11:43:00Z'), clock: true });
  assert.deepEqual(collections.rows.slice(1).map((r) => r.title), ['Home & garden', 'People']);
  assert.deepEqual(asked.map((a) => a.method), ['PROPFIND', 'GET', 'GET']);
});
