import assert from 'node:assert/strict';
import { test } from 'node:test';
import { poll } from '../../apps/server/test/harness.ts';

test('portainer: stacks and the page of a container', async () => {
  const { data } = await poll(import.meta.url, { url: 'http://service', token: 'k' });
  const body = data.views[0]!.body;
  assert.ok(body.type === 'list');
  assert.equal(body.number, '1');
  assert.ok(body.rows[0]!.href!.includes('/3/docker/stacks/media'));
  assert.equal(data.containerPage, '/#!/3/docker/containers/{id}');
});
