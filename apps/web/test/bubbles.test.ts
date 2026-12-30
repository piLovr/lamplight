import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bubbles } from '../src/bubbles.ts';

test('bubbles stay inside the area and do not overlap', () => {
  const circles = bubbles([8e9, 2e9, 1e9, 3e8, 1e8], { x: 0, y: 0, w: 600, h: 300 });
  for (const [i, a] of circles.entries()) {
    assert.ok(a.x >= -0.01 && a.y >= -0.01 && a.x + a.w <= 600.01 && a.y + a.h <= 300.01);
    for (const b of circles.slice(i + 1)) assert.ok(Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) >= (a.w + b.w) / 2);
  }
});
