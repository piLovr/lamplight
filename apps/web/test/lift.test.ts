import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrange, lift, solve } from '../src/grid.ts';
import type { Sizes } from '../src/grid.ts';

const sizes: Sizes = { a: 'w', b: 's', c: 's', d: 'w' };
const at = (keep: boolean, wanted: string[]) => {
  const saved = arrange(['a', 'b', 'c', 'd'], sizes, 4, keep);
  const { pos } = solve(lift(saved, sizes, 4, keep, new Set(wanted)), sizes, 4);
  return Object.fromEntries(Object.entries(pos).map(([id, p]) => [id, `${p.x},${p.y}`]));
};

test('filling up: wanted widgets go first and the others close ranks', () => {
  assert.deepEqual(at(false, ['d', 'c']), { c: '0,0', d: '1,0', a: '0,1', b: '3,0' });
});

test('leaving free: the others keep their places below, holes and all', () => {
  assert.deepEqual(at(true, ['c']), { c: '0,0', a: '0,1', b: '2,1', d: '0,2' });
});

test('nothing wanted: nothing moves', () => {
  assert.deepEqual(at(false, []), { a: '0,0', b: '2,0', c: '3,0', d: '0,1' });
});
