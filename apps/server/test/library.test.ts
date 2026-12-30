import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { RawContainer } from '@lamplight/schema';
import { Library, mdiFolder, pictureType } from '../src/library.ts';
import { resolve } from '../src/naming.ts';

const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>';
const brand = mkdtempSync(join(tmpdir(), 'brand-'));
for (const name of ['gitea', 'gitea-light', 'forgejo', 'node']) writeFileSync(join(brand, `${name}.svg`), svg);
const library = new Library({ brand, mdi: mdiFolder(), own: join(brand, 'own') });

const container = (name: string, image: string): RawContainer => ({
  id: name, name, image, project: '', service: '', labels: {}, state: 'running', unhealthy: false, ports: [], cpu: 0, ram: 0, disk: 0, net: 0,
});

test('search finds the exact name first, and only listed files are served', () => {
  assert.deepEqual(library.search('gitea', 'brand').icons.map((i) => i.name), ['gitea', 'gitea-light']);
  assert.ok(library.search('home', 'mdi').total > 5);
  assert.equal(library.file('brand', '../package.json'), undefined);
  assert.equal(library.file('other', 'gitea'), undefined);
});

test('an unknown image gets the brand logo of its name, a chosen icon wins', () => {
  const list = [container('a', 'gitea/gitea:1'), container('b', 'node:22')];
  assert.deepEqual(resolve(list, [], {}, new Map(), library).map((c) => c.logo), ['/icons/brand/gitea', undefined]);
  const chosen = resolve(list, [], { 'local//a': { icon: 'mdi:home' }, 'local//b': { icon: 'letter' } }, new Map(), library);
  assert.deepEqual(chosen.map((c) => c.logo), ['/icons/mdi/home', undefined]);
});

test('added pictures are checked by content', () => {
  const id = library.add(Buffer.from(svg), 'My Logo.svg')!;
  assert.match(id, /^own:my-logo-[0-9a-f]{10}\.svg$/);
  assert.ok(library.url(id));
  for (const bad of ['<svg onload="x()"/>', '<svg><script/></svg>', '<svg><image href="http://elsewhere/x.png"/></svg>', '<html></html>']) {
    assert.equal(pictureType(Buffer.from(bad)), undefined, bad);
  }
});
