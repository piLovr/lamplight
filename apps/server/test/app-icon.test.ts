import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../src/catalog.ts';
import { Connections, loadConnectors, secretKey } from '../src/connections.ts';
import type { Fetch } from '../src/connections.ts';
import { Store } from '../src/store.ts';

const dir = fileURLToPath(new URL('../../../services', import.meta.url));

test("an app's own logo is served through Lamplight, never a page or a script", async () => {
  let type = 'image/svg+xml; charset=utf-8';
  const answer: Fetch = async (url) => (url.endsWith('/icon.svg')
    ? new Response('<svg/>', { headers: { 'content-type': type } })
    : new Response(JSON.stringify({ lamplight: 1, icon: '/icon.svg', views: [{ name: 'Now' }] })));
  const connections = new Connections(new Store(':memory:'), await loadConnectors(dir, loadCatalog(dir)), secretKey(), answer);
  const { id } = (await connections.add('app', 'Mine', { url: 'http://service' }))!;
  assert.equal(connections.state(Date.now()).widgets[0]!.logo, `/api/image/${id}/app-icon`);
  assert.equal((await connections.image(id, 'app-icon'))!.type, 'image/svg+xml');
  assert.equal(await connections.image(id, '/icon.svg'), undefined);
  type = 'text/html';
  assert.equal(await connections.image(id, 'app-icon'), undefined);
});
