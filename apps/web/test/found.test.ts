import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Container, ServiceList } from '@lamplight/schema';
import { found } from '../src/found.ts';

const box = (key: string, known: string, ports: number[]) => ({ key, known, ports, title: key, state: 'running' }) as Container;
const list: ServiceList = {
  available: [{ id: 'a', name: 'A', port: 8096, fields: [{ id: 'url' }], strings: {} }],
  connected: [],
};

test('what was recognised comes with its address', () => {
  const containers = [box('one', 'a', [8097]), box('two', 'a', [1, 8096]), box('host', 'a', []), box('other', 'b', [1])];
  assert.deepEqual(found(containers, list).map((f) => f.address), [8097, 8096, 8096].map((port) => `http://host.docker.internal:${port}`));
  assert.equal(found(containers, { ...list, connected: [{ id: '1', service: 'a', name: 'A' }] }).length, 2);
});
