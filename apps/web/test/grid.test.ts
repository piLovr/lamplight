import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Size } from '@lamplight/schema';
import { arrange, columns, layoutFor, move, resize, solve } from '../src/grid.ts';
import type { Box, Cols, Sizes } from '../src/grid.ts';

const sizes: Sizes = { a: 'l', b: 'l', c: 'w', d: 'w', e: 'x', f: 's', g: 's', h: 'w' };
const ids = Object.keys(sizes);

function assertSound(pos: Record<string, Box>, cols: Cols, expected: string[]) {
  assert.deepEqual(Object.keys(pos).sort(), [...expected].sort());
  const cells = new Set<string>();
  for (const [id, p] of Object.entries(pos)) {
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= cols, `${id} leaves the grid`);
    for (let i = 0; i < p.w; i++) {
      for (let j = 0; j < p.h; j++) {
        const cell = `${p.x + i},${p.y + j}`;
        assert.ok(!cells.has(cell), `${id} overlaps at ${cell}`);
        cells.add(cell);
      }
    }
  }
}

test('the number of columns follows the width', () => {
  assert.deepEqual([columns(1400), columns(900), columns(358)], [6, 4, 2]);
});

for (const cols of [2, 4, 6] as const) {
  test(`no widgets overlap with ${cols} columns, whatever moves`, () => {
    let layout = arrange(ids, sizes, cols);
    let current = sizes;
    assertSound(solve(layout, current, cols).pos, cols, ids);
    for (let step = 0; step < 300; step++) {
      const id = ids[(step * 5) % ids.length]!;
      if (step % 3 === 0) {
        const size = (['s', 'w', 'l'] as Size[])[step % 9 === 0 ? 0 : (step / 3) % 3]!;
        ({ layout, sizes: current } = resize(layout, current, id, size, cols, false));
      } else {
        layout = move(layout, current, id, (step * 7) % cols, (step * 11) % 6, cols);
      }
      assertSound(solve(layout, current, cols).pos, cols, ids);
    }
  });
}

test('a saved layout survives widgets coming and going', () => {
  const saved = { '6': arrange(['a', 'b', 'gone', 'f'], sizes, 6) };
  for (const cols of [2, 4, 6] as const) {
    const layout = layoutFor(saved, ids, sizes, cols, false);
    assertSound(solve(layout, sizes, cols).pos, cols, ids);
  }
});
