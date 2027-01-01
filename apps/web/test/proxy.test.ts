import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Container } from '@lamplight/schema';
import { addresses, boxes, certificateFor, likelyDomain, propose, slug, usualHost, validName } from '../src/proxy.ts';
import { address, setNames } from '../src/target.ts';

const box = (name: string, port: number) => ({ name, ports: [port], tcp: [{ private: port, public: port }] }) as unknown as Container;
const all = boxes([box('media', 8096), box('series', 8989)], [{ id: 'm', name: 'Box', kind: 'server', online: true, address: '192.0.2.9', tasks: { containers: [box('media', 8096)] } } as never], 'Host');
const site = (name: string, host: string, port: number) => ({ name: `${name}.example.net`, host, port, secure: true });
const sites = [site('media', '192.0.2.10', 8096), site('series', '192.0.2.10', 8989), site('other', '192.0.2.9', 8096), site('lamp', '198.51.100.1', 8096)];

test('an address is known by the ports behind it, never by a single one', () => {
  const known = addresses(sites, all, {}, 'media.example.net');
  assert.equal(known.get('192.0.2.10'), '');
  assert.equal(known.get('192.0.2.9'), 'm');
  assert.equal(known.has('198.51.100.1'), false);
  assert.equal(known.has('media.example.net'), false, 'the name Lamplight was opened with is no machine');
  assert.equal(usualHost('', sites, known), '192.0.2.10');
  assert.equal(addresses(sites, all, { '': '198.51.100.1' }).get('198.51.100.1'), '');
});

test('links lead to the public name of the right machine', () => {
  setNames({ sites, known: addresses(sites, all) });
  assert.equal(address('http://host.docker.internal:8096/web/#x', 'nas'), 'https://media.example.net/web/#x');
  assert.equal(address('http://192.0.2.9:8096', 'nas'), 'https://other.example.net/');
  assert.equal(address('http://host.docker.internal:5055', 'nas'), 'http://nas:5055/');
  assert.equal(address('http://host.docker.internal:8096', 'nas', ''), 'http://nas:8096/');
  setNames();
  assert.equal(address('http://host.docker.internal:8096', 'nas'), 'http://nas:8096/');
});

test('names are lower case, valid and all different', () => {
  assert.equal(slug('Größe & Maß (2)'), 'groesse-mass-2');
  const wish = (key: string, title: string, stack: string) => ({ key, title, stack, box: `${stack}-1`, machine: 'Host', port: 80 });
  const names = propose([wish('a', 'Notes App', 'one'), wish('b', 'Wiki', 'one'), wish('c', 'Wiki', 'two'), wish('d', 'Media', 'x')], { pattern: '{name}.{domain}', domain: 'example.net' }, new Set(['media.example.net']));
  assert.deepEqual([...names.values()].sort(), ['media-x.example.net', 'notes-app.example.net', 'wiki-one.example.net', 'wiki-two.example.net']);
  assert.ok([...names.values()].every(validName));
  assert.equal(propose([wish('a', 'Wiki', '')], { pattern: '{stack}-{name}.{domain}', domain: 'example.net' }).get('a'), 'wiki.example.net');
  assert.equal(validName('a b.example.net'), false);
});

test('a certificate with a star is for one level only', () => {
  const list = [{ id: '1', name: 'x', names: ['*.example.net'] }];
  assert.equal(certificateFor('a.example.net', 'auto', list), '1');
  assert.equal(certificateFor('a.b.example.net', 'auto', list), '');
  assert.equal(certificateFor('a.example.net', 'gone', list), '');
  assert.equal(likelyDomain({ routes: [], certificates: list }), 'example.net');
});
