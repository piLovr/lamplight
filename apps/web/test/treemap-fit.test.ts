import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitted } from '../src/treemap.ts';

test('tiny values share a tile, and every tile stays readable', () => {
  const values = [500, 300, ...Array.from({ length: 80 }, () => 1)];
  const { boxes, rest } = fitted(values, { x: 0, y: 0, w: 600, h: 300 });
  assert.ok(boxes.length >= 2 && boxes.length < values.length && rest);
  assert.ok([...boxes, rest].every((b) => b.w >= 52 && b.h >= 32));
});

test('nothing is merged where everything fits', () => {
  const { boxes, rest } = fitted([2, 1], { x: 0, y: 0, w: 600, h: 300 });
  assert.equal(boxes.length, 2);
  assert.equal(rest, undefined);
});
