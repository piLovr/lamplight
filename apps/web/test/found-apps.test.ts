import { test } from 'node:test';
import assert from 'node:assert/strict';
import { found, places } from '../src/found.ts';

const box = (name: string, extra: object) => ({ key: name, name, title: name, state: 'running', known: 'app', appPort: 8000, ports: [], ...extra });
const list = { available: [{ id: 'app', name: 'Own app', fields: [{ id: 'url' }], strings: {} }], connected: [] as { id: string; service: string; name: string; address?: string; refresh: number }[] };

test('an app with the label is offered, by port or by container name, until it is connected', () => {
  const at = places([box('hub', { tcp: [{ private: 8000, public: 9000 }] }), box('builder', {})] as never, []);
  assert.deepEqual(found(at, list).map((f) => f.address), ['http://host.docker.internal:9000', 'http://builder:8000']);
  list.connected.push({ id: '1', service: 'app', name: 'hub', address: 'http://host.docker.internal:9000', refresh: 1 });
  assert.deepEqual(found(at, list).map((f) => f.name), ['builder']);
});
