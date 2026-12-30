import assert from 'node:assert/strict';
import { test } from 'node:test';
import { treemap } from '../src/treemap.ts';

test('areas follow the values and fill the space', () => {
  const boxes = treemap([6, 3, 2, 1], { x: 0, y: 0, w: 120, h: 100 });
  assert.deepEqual(boxes.map((b) => Math.round(b.w * b.h)), [6000, 3000, 2000, 1000]);
  for (const b of boxes) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 120.001 && b.y + b.h <= 100.001);
});
