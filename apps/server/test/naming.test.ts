import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { RawContainer } from '@lamplight/schema';
import { loadCatalog } from '../src/catalog.ts';
import { Hub } from '../src/hub.ts';
import { resolve } from '../src/naming.ts';
import { Store } from '../src/store.ts';

const catalog = loadCatalog(fileURLToPath(new URL('../../../services', import.meta.url)));

const container = (name: string, image: string, project = '', more: Partial<RawContainer> = {}): RawContainer => ({
  id: name, name, image, project, service: project ? name : '', labels: {}, state: 'running', unhealthy: false, ports: [],
  cpu: 0, ram: 0, disk: 0, net: 0, ...more,
});

test('every service folder is complete', () => {
  for (const s of catalog) assert.ok(s.name && s.kind && /^#[0-9a-f]{6}$/.test(s.color) && Array.isArray(s.images), s.id);
});

test('name, group and logo follow from image and stack', () => {
  const [media, cache, other, script] = resolve(
    [
      container('tv', 'jellyfin/jellyfin:latest', 'living-room'),
      container('cache', 'docker.io/library/redis:8', 'living-room'),
      container('thing', 'ghcr.io/example/photo-frame@sha256:abc'),
      container('nightly-upload', 'python:3.13-slim'),
    ],
    catalog, {},
  );
  assert.deepEqual([media!.title, media!.group, media!.logo, media!.kind], ['Jellyfin', 'Living room', '/logos/jellyfin', 'media']);
  assert.equal(cache!.title, 'Redis');
  assert.deepEqual([other!.title, other!.group, other!.logo, other!.nameFrom], ['Photo frame', '', undefined, 'image']);
  assert.deepEqual([script!.title, script!.nameFrom], ['Nightly upload', 'container']);
});

test('twins are told apart and labels beat the catalog', () => {
  const image = 'thijsvanloef/palworld-server-docker';
  const [a, b, labelled] = resolve(
    [
      container('palworld-meadow', image, 'palworld'),
      container('palworld-quarry', image, 'palworld'),
      container('x', 'redis', 'other', { labels: { 'lamplight.name': 'Queue', 'lamplight.group': 'Core' } }),
    ],
    catalog, {},
  );
  assert.deepEqual([a!.title, b!.title], ['Palworld server meadow', 'Palworld server quarry']);
  assert.deepEqual([labelled!.title, labelled!.group], ['Queue', 'Core']);
});

test('own names survive a rebuilt container', () => {
  const hub = new Hub(new Store(':memory:'), catalog);
  const report = (id: string, image: string) => ({ cpus: 1, memory: 1, containers: [container('app-web-1', image, 'app', { id, service: 'web' })] });
  hub.report(report('old', 'ghcr.io/example/app:1'));
  hub.change({ 'local/app/web': { name: 'My app', group: '', icon: 'sabnzbd' } });
  hub.report(report('new', 'ghcr.io/example/app:2'));
  const c = hub.tasks()!.containers[0]!;
  assert.deepEqual([c.title, c.group, c.logo, c.nameFrom], ['My app', '', '/logos/sabnzbd', 'you']);
  hub.change({ 'local/app/web': { name: null, group: null, icon: null } });
  assert.equal(hub.tasks()!.containers[0]!.title, 'App');
});

test('only reported containers can be commanded', async () => {
  const hub = new Hub(new Store(':memory:'), catalog);
  hub.report({ cpus: 1, memory: 1, containers: [container('a', 'redis')] });
  assert.equal(hub.command('b', 'stop'), false);
  assert.equal(hub.command('a', 'stop'), true);
  assert.deepEqual((await hub.poll(false, 10)).commands, [{ id: 'a', action: 'stop' }]);
});
