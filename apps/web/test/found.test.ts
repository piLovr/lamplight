import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Container, ServiceList } from '@lamplight/schema';
import { found, likelyPort, match, places } from '../src/found.ts';

const box = (key: string, known: string, ports: number[]) => ({ key, known, ports, title: key, state: 'running' }) as Container;
const list: ServiceList = {
  available: [{ id: 'a', name: 'A', port: 8096, fields: [{ id: 'url' }], strings: {} }],
  connected: [],
};

test('what was recognised comes with its address', () => {
  const containers = [box('one', 'a', [8097]), box('two', 'a', [1, 8096]), box('host', 'a', []), box('other', 'b', [1])];
  const here = places(containers, []);
  assert.deepEqual(found(here, list).map((f) => f.address), [8097, 8096, 8096].map((port) => `http://host.docker.internal:${port}`));
  assert.equal(found(here, { ...list, connected: [{ id: '1', service: 'a', name: 'A', refresh: 10_000 }] }).length, 2);
});

test('the port follows the TCP mapping, not a UDP port with the same number', () => {
  assert.equal(likelyPort({ ports: [8212, 8213, 27016], tcp: [{ private: 8212, public: 8213 }] }, 8212), 8213);
  assert.equal(likelyPort({ ports: [27016], tcp: [] }, 8212), 8212);
});

test('a database is offered with its published port, or by its container name', () => {
  const box = (tcp: { private: number; public: number }[]) => ({ key: 'db', id: 'db', name: 'db-1', title: 'db', state: 'running', known: 'postgres', ports: [], tcp }) as never;
  const list = { connected: [], available: [{ id: 'postgres', name: 'PostgreSQL', port: 5432, fields: [{ id: 'host' }], strings: {} }] };
  assert.equal(found(places([box([{ private: 5432, public: 15432 }])], []), list)[0]!.address, 'host.docker.internal:15432');
  assert.equal(found(places([box([])], []), list)[0]!.address, 'db-1');
});

test('several of one kind are told apart by their stack, and the connected one is left out', () => {
  const db = (stack: string, port: number) => ({ key: stack, id: stack, name: `${stack}-db-1`, title: 'PostgreSQL', stack, state: 'running', known: 'postgres', ports: [], tcp: [{ private: 5432, public: port }] }) as never;
  const list = (connected: object[]) => ({ connected, available: [{ id: 'postgres', name: 'PostgreSQL', port: 5432, fields: [{ id: 'host' }], strings: {} }] }) as never;
  const here = places([db('photos', 5432), db('wiki', 15432)], []);
  assert.deepEqual(found(here, list([])).map((f) => [f.name, f.as, f.stack]), [['PostgreSQL', 'PostgreSQL (photos)', 'photos'], ['PostgreSQL', 'PostgreSQL (wiki)', 'wiki']]);
  // By the same address, or by the port if the host was written differently.
  for (const host of ['host.docker.internal:15432', '192.0.2.5:15432']) {
    const connected = list([{ id: '1', service: 'postgres', name: 'x', host, refresh: 10_000 }]);
    assert.deepEqual(found(here, connected).map((f) => f.stack), ['photos']);
    assert.equal(match(here, connected).sure.get('1')!.stack, 'wiki');
  }
});
