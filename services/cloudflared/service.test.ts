import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('cloudflared: up while it has a connection', async () => {
  const { data, asked } = await poll(import.meta.url, { url: 'http://service' });
  assert.equal(data.alerts!.length, 0);
  const sites = data.views[0]!.body;
  assert.ok(sites.type === 'list' && sites.number === '1 / 1' && sites.rows[0]!.title === 'media.example.net');
  assert.deepEqual(asked.at(-1)!.headers, {});
});
