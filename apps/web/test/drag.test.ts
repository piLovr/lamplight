import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragged } from '../src/grid.ts';

test('a short drag of the corner is enough, in any direction', () => {
  const to = (dx: number, dy: number) => dragged('w', ['s', 'w', 'l', 'x'], 4, dx, dy, 260, 190);
  assert.equal(to(10, 10), 'w');
  assert.equal(to(80, 0), 'x');
  assert.equal(to(-80, 0), 's');
  assert.equal(to(0, 80), 'l');
});
