import { test } from 'node:test';
import assert from 'node:assert/strict';
import { address } from '../src/target.ts';

test('the host name of the container is replaced by the one in the browser', () => {
  assert.equal(address('http://host.docker.internal:8096', 'nas'), 'http://nas:8096/');
  assert.equal(address('https://media.example.net', 'nas'), 'https://media.example.net/');
  assert.equal(address(undefined, 'nas'), undefined);
});
