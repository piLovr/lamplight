import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { Container } from '@lamplight/schema';
import { Apps, look, portsOf } from '../src/apps.ts';
import { Store } from '../src/store.ts';

const box = (name: string, tcp: [number, number][], more = {}) => ({ id: name, key: name, name, state: 'running', ports: tcp.map(([, p]) => p), tcp: tcp.map(([a, b]) => ({ private: a, public: b })), ...more }) as unknown as Container;
const usual = (s?: string) => ({ proxy: 81, loader: 8080 })[s ?? ''];

test('the usual port comes first, and what goes through a VPN gets its own port', () => {
  const list = [box('p', [[80, 80], [81, 8181]], { known: 'proxy' }), box('vpn', [[8080, 8085], [8888, 8888]]), box('l', [], { known: 'loader', via: 'vpn' })];
  const ports = portsOf(list, usual);
  assert.deepEqual(list.map((c) => ports.get(c)!.map((p) => p.port)), [[8181, 80], [8888], [8085]]);
});

test('a port nobody published is only guessed where no other container can be meant', () => {
  const proxy = { known: 'proxy' };
  const ports = (list: Container[]) => [...portsOf(list, usual).values()].map((p) => p.length);
  assert.deepEqual(ports([box('a', [], proxy)]), [1]);
  assert.deepEqual(ports([box('a', [], proxy), box('b', [[3000, 81]])]), [0, 1]);
  assert.deepEqual(ports([box('a', [], proxy), box('b', [], proxy)]), [0, 0]);
});

test('a port is tried once and remembered', async () => {
  const asked: number[] = [];
  const store = new Store(':memory:');
  const apps = new Apps(store, async (_, port) => { asked.push(port); return port === 5432 ? undefined : { scheme: 'https', page: true }; });
  const spots = [{ machine: '', host: 'h', containers: [box('a', [[1, 9000]]), box('db', [[5432, 5432]])] }, { machine: 'm', containers: [box('far', [[1, 7000]])] }];
  assert.equal(apps.list(spots, usual).checking, true);
  await new Promise((r) => setTimeout(r, 20));
  const after = apps.list(spots, usual);
  assert.equal(after.checking, false);
  assert.deepEqual(after.apps.map((a) => a.ports[0]), [{ port: 9000, inner: 1, scheme: 'https', page: true }, { port: 5432, inner: 5432 }, { port: 7000, inner: 1 }]);
  new Apps(store, async (_, port) => void asked.push(port)).list(spots, usual);
  assert.deepEqual(asked, [9000, 5432]);
});

test('a page is told from an interface for programs', async () => {
  const server = createServer((req, res) => void res.writeHead(200, { 'content-type': server.html ? 'text/html' : 'application/json' }).end('x')) as ReturnType<typeof createServer> & { html?: boolean };
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  assert.deepEqual(await look('127.0.0.1', port), { scheme: 'http', page: false });
  server.html = true;
  assert.deepEqual(await look('127.0.0.1', port), { scheme: 'http', page: true });
  await new Promise((r) => server.close(r));
  assert.equal(await look('127.0.0.1', port), undefined);
});
