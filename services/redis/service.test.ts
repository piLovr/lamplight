import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context } from '../../apps/server/src/connections.ts';
import type { Socket } from '../../packages/schema/src/connector.ts';
import { connector } from './service.ts';

test('redis: memory, keys and connections from INFO', async () => {
  const info = 'used_memory_human:1.2M\r\nconnected_clients:3\r\nuptime_in_days:5\r\ndb0:keys=7,expires=0\r\n';
  let data = Buffer.from(`$${info.length}\r\n${info}\r\n`);
  const socket: Socket = {
    write: () => {},
    read: async (n) => { const out = data.subarray(0, n); data = data.subarray(n); return out; },
    line: async () => { const at = data.indexOf('\r\n'); const out = data.subarray(0, at).toString(); data = data.subarray(at + 2); return out; },
    close: () => {},
  };
  const ctx = context('test', { host: 'cache' }, {}, undefined, 0, undefined, async (host, port) => { assert.deepEqual([host, port], ['cache', 6379]); return socket; });
  const body = (await connector.poll(ctx)).views[0]!.body;
  assert.ok(body.type === 'list' && body.number === '1.2M' && body.rows[0]!.value === '7');
});
