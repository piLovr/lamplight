import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Container, Widget } from '@lamplight/schema';
import { launchers } from '../src/launch.ts';
import { addresses, boxes } from '../src/proxy.ts';
import { setNames } from '../src/target.ts';

const box = (name: string, port: number, state = 'running') => ({ key: name, name, title: name, stack: '', state, ports: [port], tcp: [{ private: port, public: port }] }) as unknown as Container;
const widget = (id: string, open: string) => ({ id, service: id, title: id, open }) as unknown as Widget;

test('every page gets one button, whatever it is known from', () => {
  const all = boxes([box('dns', 8053), box('media', 8096), box('db', 5432), box('safe', 9443, 'exited')], [], 'Host');
  const sites = [{ name: 'media.example.net', host: '192.0.2.10', port: 8096, secure: true }, { name: 'dns.example.net', host: '192.0.2.10', port: 8053, secure: false }, { name: 'printer.example.net', host: '192.0.2.77', port: 80, secure: true }];
  const known = addresses(sites, all);
  setNames({ sites, known });
  const port = (p: number, page: boolean, scheme: 'http' | 'https' = 'http') => [{ port: p, inner: p, scheme, page }];
  const list = { checking: false, apps: [['dns', port(8053, true)], ['media', port(8096, true)], ['db', [{ port: 5432, inner: 5432 }]], ['safe', port(9443, true, 'https')]].map(([key, ports]) => ({ machine: '', key, ports })) } as never;
  const widgets = [widget('dns', 'http://host.docker.internal:8053/admin'), widget('router', 'http://192.0.2.1')];
  const [host, other] = launchers({ widgets, sites }, list, all, known, 'nas', String);
  assert.deepEqual(host!.items.map((x) => [x.title, x.href, x.usual, x.running]), [
    ['db', 'http://nas:5432/', false, true],
    ['dns', 'http://dns.example.net/admin', true, true],
    ['media', 'https://media.example.net/', true, true],
    ['safe', 'https://nas:9443/', true, false],
  ]);
  assert.deepEqual(other!.items.map((x) => [x.title, x.href]), [['Printer', 'https://printer.example.net'], ['router', 'http://192.0.2.1/']]);
  setNames();
});
