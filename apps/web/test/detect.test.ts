import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Container, ServiceList } from '@lamplight/schema';
import { detect } from '../src/detect.ts';

const list = { connected: [], available: [{ id: 'jellyfin', name: 'Jellyfin', port: 8096, fields: [], strings: {} }] } as ServiceList;
const box = { known: 'jellyfin', title: 'Media', ports: [9000] } as Container;

test('a port is matched with the container that has it, then with the usual port', () => {
  const places = [{ name: '', address: 'host.docker.internal', containers: [box] }];
  assert.deepEqual(detect('9000', places, list), { address: 'http://host.docker.internal:9000', service: 'jellyfin', name: 'Media' });
  assert.equal(detect('192.0.2.5:8096', places, list).service, 'jellyfin');
  assert.deepEqual(detect('https://example.net/api', places, list), { address: 'https://example.net/api' });
});
