import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from '../src/naming.ts';

test('an image known only by its digest does not name the container', () => {
  const [c] = resolve([{
    id: '1', name: 'stack-worker-1', image: `sha256:${'a'.repeat(64)}`, project: 'stack', service: 'worker', labels: {},
    state: 'running', unhealthy: false, ports: [], cpu: 0, ram: 0, disk: 0, net: 0,
  }], [], {});
  assert.equal(c!.title, 'Worker');
});
